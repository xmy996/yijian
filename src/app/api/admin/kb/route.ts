import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getUserCommunity } from "@/lib/server/community-store";
import { embedQuery } from "@/lib/embeddings";
import { guardAiRequest } from "@/lib/server/ai-quota";
import type { KbLayer } from "@/lib/kb";

const LAYERS: KbLayer[] = ["normative", "case", "procedural"];

/**
 * 居委会上传本社区专属知识：
 * 写入 kb_entries 时带上 community_id，检索时会被优先展示；
 * 由社区管理员本人提交，视为已审核，直接进入智库。
 */
export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });

  const admin = createAdminClient();
  const { data: profile } = await admin.from("profiles").select("role").eq("id", user.id).maybeSingle();
  if (!profile || !["facilitator", "admin"].includes(profile.role)) {
    return NextResponse.json(
      { error: "FORBIDDEN", message: "只有居委会主持人或管理员可以上传社区专属知识" },
      { status: 403 }
    );
  }
  const limited = await guardAiRequest(user.id);
  if (limited) return limited;

  let body: { layer?: unknown; title?: unknown; content?: unknown; source_ref?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "INVALID_JSON" }, { status: 400 });
  }

  const layer = LAYERS.includes(body.layer as KbLayer) ? (body.layer as KbLayer) : null;
  const title = typeof body.title === "string" ? body.title.trim() : "";
  const content = typeof body.content === "string" ? body.content.trim() : "";
  const sourceRef = typeof body.source_ref === "string" ? body.source_ref.trim() : "";

  if (!layer) {
    return NextResponse.json({ error: "INVALID_LAYER", message: "请选择知识层级" }, { status: 400 });
  }
  if (!title || title.length > 120) {
    return NextResponse.json({ error: "INVALID_TITLE", message: "标题不能为空且不超过 120 字" }, { status: 400 });
  }
  if (!content || content.length > 5000) {
    return NextResponse.json({ error: "INVALID_CONTENT", message: "正文不能为空且不超过 5000 字" }, { status: 400 });
  }
  if (!sourceRef) {
    return NextResponse.json(
      { error: "SOURCE_REQUIRED", message: "必须填写可溯源的来源（如：本小区业主大会 2026 年 3 月通过）" },
      { status: 400 }
    );
  }

  const communityId = await getUserCommunity(admin, user.id);
  const embedding = await embedQuery(`${title} ${content}`.slice(0, 2000), communityId);

  const { data: entry, error } = await admin
    .from("kb_entries")
    .insert({
      layer,
      title,
      content,
      source_ref: sourceRef,
      community_id: communityId,
      approved: true,
      review_status: "approved",
      ...(embedding ? { embedding: `[${embedding.join(",")}]` } : {}),
    })
    .select("id, layer, title, source_ref, community_id, created_at")
    .single();

  if (error) return NextResponse.json({ error: "KB_INSERT_FAILED", message: error.message }, { status: 400 });

  await admin.from("audit_logs").insert({
    actor_id: user.id,
    action: "kb_entry_created",
    target_type: "kb_entry",
    target_id: entry.id,
    metadata: { community_id: communityId, layer, source: "community_admin" },
  });

  return NextResponse.json({ entry }, { status: 201 });
}
