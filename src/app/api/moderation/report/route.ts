import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getUserCommunityAccess } from "@/lib/server/community-store";
import { classifyContent } from "@/lib/content-safety";
import { REPORT_ACTION } from "@/lib/server/content-safety-server";

/** 用户举报：AI 先分级，管理员最终裁决；不新增表，复用 audit_logs。 */
export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  let body: { target_type?: unknown; target_id?: unknown; content?: unknown; reason?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "INVALID_JSON" }, { status: 400 });
  }
  const content = typeof body.content === "string" ? body.content.trim().slice(0, 500) : "";
  const reason = typeof body.reason === "string" ? body.reason.trim().slice(0, 120) : "";
  if (!content && !reason) return NextResponse.json({ error: "EMPTY_REPORT" }, { status: 400 });
  const admin = createAdminClient();
  const access = await getUserCommunityAccess(admin, user.id);
  const safety = classifyContent(`${content} ${reason}`.trim());
  const { data } = await admin
    .from("audit_logs")
    .insert({
      actor_id: user.id,
      action: REPORT_ACTION,
      target_type: "content",
      target_id: null,
      metadata: {
        community_id: access.communityId,
        reporter_id: user.id,
        target_type: typeof body.target_type === "string" ? body.target_type : "message",
        target_id: typeof body.target_id === "string" ? body.target_id : null,
        content,
        reason,
        ai_level: safety.level,
        ai_category: safety.category,
        ai_category_label: safety.categoryLabel,
      },
    })
    .select("id")
    .single();
  return NextResponse.json({
    ok: true,
    report_id: data?.id ?? null,
    ai_level: safety.level,
    ai_category_label: safety.categoryLabel,
    message: "举报已提交，管理员会结合 AI 分级做最终裁决。",
  });
}
