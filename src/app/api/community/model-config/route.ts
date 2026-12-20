import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getUserCommunity } from "@/lib/server/community-store";
import {
  clearModelConfig,
  getMaskedModelConfig,
  upsertModelConfig,
  type ModelConfigInput,
} from "@/lib/server/model-config";

/** 只有主持人 / 管理员 / 居委会成员可以读写本社区的模型配置 */
const ALLOWED_ROLES = ["facilitator", "admin", "committee"];

async function resolveActor(): Promise<
  | { ok: true; user: { id: string }; admin: ReturnType<typeof createAdminClient>; communityId: string }
  | { ok: false; response: NextResponse }
> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, response: NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 }) };

  const admin = createAdminClient();
  const { data: profile } = await admin.from("profiles").select("role").eq("id", user.id).maybeSingle();
  if (!profile || !ALLOWED_ROLES.includes(profile.role as string)) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "FORBIDDEN", message: "只有主持人、管理员或居委会成员可以配置 AI 模型" },
        { status: 403 }
      ),
    };
  }
  const communityId = await getUserCommunity(admin, user.id);
  return { ok: true, user, admin, communityId };
}

function normalizeString(value: unknown, maxLen = 256): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  if (trimmed.length > maxLen) return trimmed.slice(0, maxLen);
  return trimmed;
}

/** GET：只返回掩码配置，绝不明文下发 API Key */
export async function GET() {
  const actor = await resolveActor();
  if (!actor.ok) return actor.response;

  const masked = await getMaskedModelConfig(actor.communityId);
  return NextResponse.json(masked);
}

/** DELETE：清空本社区 BYOK，切回平台默认模型（清理失效配置 / 测试数据） */
export async function DELETE() {
  const actor = await resolveActor();
  if (!actor.ok) return actor.response;
  try {
    await clearModelConfig(actor.admin, actor.communityId, actor.user.id);
    const masked = await getMaskedModelConfig(actor.communityId);
    return NextResponse.json({ ok: true, cleared: true, community_id: actor.communityId, config: masked });
  } catch (error) {
    return NextResponse.json(
      { error: "CLEAR_FAILED", message: error instanceof Error ? error.message : String(error) },
      { status: 500 }
    );
  }
}

/** PUT：保存（部分更新）。空字段不覆盖旧值；掩码形态不会被当作真实 key 写入。 */
export async function PUT(request: Request) {
  const actor = await resolveActor();
  if (!actor.ok) return actor.response;

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "INVALID_JSON" }, { status: 400 });
  }

  const input: ModelConfigInput = {
    llm_base_url: normalizeString(body.llm_base_url),
    llm_api_key: normalizeString(body.llm_api_key, 512),
    llm_model: normalizeString(body.llm_model),
    embedding_base_url: normalizeString(body.embedding_base_url),
    embedding_api_key: normalizeString(body.embedding_api_key, 512),
    embedding_model: normalizeString(body.embedding_model),
  };

  // 基础校验：给了 base_url 就必须是 http(s)
  for (const urlField of ["llm_base_url", "embedding_base_url"] as const) {
    const value = input[urlField];
    if (value && !/^https?:\/\//i.test(value)) {
      return NextResponse.json(
        { error: "INVALID_BASE_URL", message: `${urlField} 必须以 http:// 或 https:// 开头` },
        { status: 400 }
      );
    }
  }

  try {
    const result = await upsertModelConfig(actor.admin, actor.communityId, actor.user.id, input);
    const masked = await getMaskedModelConfig(actor.communityId);
    return NextResponse.json({
      ok: true,
      community_id: actor.communityId,
      changed_fields: result.changed_fields,
      has_new_llm_key: result.has_new_llm_key,
      has_new_embedding_key: result.has_new_embedding_key,
      config: masked,
    });
  } catch (error) {
    return NextResponse.json(
      { error: "SAVE_FAILED", message: error instanceof Error ? error.message : String(error) },
      { status: 500 }
    );
  }
}
