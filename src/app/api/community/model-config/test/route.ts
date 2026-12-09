import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getUserCommunity } from "@/lib/server/community-store";
import { getDecryptedModelConfig, testModelConnection } from "@/lib/server/model-config";

/**
 * POST 测试连通性。
 * - 若请求体带了 api_key（用户刚输入、尚未保存），直接用这些原始值测。
 * - 若没带 api_key，则加载本社区已保存（解密后）的配置来测，验证“保存的配置是否仍然有效”。
 * 绝不把明文 key 回传给前端。
 */
export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });

  const admin = createAdminClient();
  const { data: profile } = await admin.from("profiles").select("role").eq("id", user.id).maybeSingle();
  if (!profile || !["facilitator", "admin", "committee"].includes(profile.role as string)) {
    return NextResponse.json(
      { error: "FORBIDDEN", message: "只有主持人、管理员或居委会成员可以测试 AI 模型" },
      { status: 403 }
    );
  }
  const communityId = await getUserCommunity(admin, user.id);

  let body: Record<string, unknown> = {};
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    body = {};
  }

  const rawKey = typeof body.llm_api_key === "string" ? body.llm_api_key.trim() : "";
  const rawBase = typeof body.llm_base_url === "string" ? body.llm_base_url.trim() : "";
  const rawModel = typeof body.llm_model === "string" ? body.llm_model.trim() : "";

  let base_url = rawBase;
  let api_key = rawKey;
  let model = rawModel;

  // 未显式输入 key → 用已保存的配置测
  if (!api_key) {
    const saved = await getDecryptedModelConfig(communityId);
    if (!saved) {
      return NextResponse.json({
        ok: false,
        status: null,
        error: "本社区尚未保存模型配置，请先填写 Base URL、API Key 和 Model 后再测试",
        model: null,
        latency_ms: null,
      });
    }
    base_url = base_url || saved.llm_base_url || "";
    api_key = saved.llm_api_key || "";
    model = model || saved.llm_model || "";
  }

  const result = await testModelConnection({ base_url, api_key, model });
  // 响应里只回状态与错误说明，绝不回显 key
  return NextResponse.json(result);
}
