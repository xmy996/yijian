import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { loadIssueContext } from "@/lib/server/issue-context";
import { insertHostMessage } from "@/lib/server/host-messages";

const NUDGE_THROTTLE_MS = 6 * 60 * 60 * 1000;

/**
 * 居委会一键催办“死群”议题：
 * 以“小议”身份发一条温和提醒，参与者的通知中心会自动出现未读消息。
 */
export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const context = await loadIssueContext(id);
  if (!context) {
    return NextResponse.json({ error: "UNAUTHORIZED_OR_NOT_FOUND" }, { status: 401 });
  }
  const canManage = context.isHost || context.role === "facilitator" || context.role === "admin";
  if (!canManage) {
    return NextResponse.json(
      { error: "FORBIDDEN", message: "只有主持人或居委会可以催办议题" },
      { status: 403 }
    );
  }

  const admin = createAdminClient();
  const since = new Date(Date.now() - NUDGE_THROTTLE_MS).toISOString();
  const { data: recent } = await admin
    .from("audit_logs")
    .select("id, created_at")
    .eq("action", "issue_nudged")
    .eq("target_type", "issue")
    .eq("target_id", id)
    .gte("created_at", since)
    .limit(1);
  if ((recent ?? []).length > 0) {
    return NextResponse.json(
      { error: "NUDGE_THROTTLED", message: "刚刚已经催办过，请 6 小时后再试" },
      { status: 429 }
    );
  }

  const { data: last } = await admin
    .from("room_messages")
    .select("created_at")
    .eq("issue_id", id)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  const hours = last?.created_at
    ? Math.max(0, Math.round((Date.now() - new Date(last.created_at as string).getTime()) / 3600000))
    : null;

  const hostId = (context.issue.created_by as string | null) ?? context.userId;
  const body =
    hours === null
      ? "居委会提醒：这个议题还没有人开口。如果你关心这件事，回来说一句“我在关注”或写下你的第一个顾虑，讨论就能开始。"
      : `居委会提醒：本议题已经安静了约 ${hours} 小时。如果你还有新的想法或顾虑，回来说一句就好；暂时没有新情况，也可以点个“仍在关注”，让邻居知道你在。`;

  const message = await insertHostMessage(admin, id, hostId, body, "nudge", {
    manual: true,
    by: context.userId,
    silent_hours: hours,
  });
  if (!message) {
    return NextResponse.json({ error: "NUDGE_FAILED", message: "催办消息发送失败，请稍后重试" }, { status: 400 });
  }

  await admin.from("audit_logs").insert({
    actor_id: context.userId,
    action: "issue_nudged",
    target_type: "issue",
    target_id: id,
    metadata: { message_id: message.id, silent_hours: hours },
  });

  return NextResponse.json({ message, silent_hours: hours, nudged_at: new Date().toISOString() });
}
