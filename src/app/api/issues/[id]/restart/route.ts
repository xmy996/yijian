import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { loadIssueContext } from "@/lib/server/issue-context";
import { buildRestartNote } from "@/lib/issue-lifecycle";

export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const context = await loadIssueContext(id);
  if (!context) return NextResponse.json({ error: "UNAUTHORIZED_OR_NOT_FOUND" }, { status: 401 });
  if (!context.isHost && !context.isMember) {
    return NextResponse.json({ error: "NOT_ISSUE_MEMBER" }, { status: 403 });
  }
  if (context.issue.current_stage === "CLOSED") {
    return NextResponse.json({ error: "CLOSED_CANNOT_RESTART" }, { status: 400 });
  }
  const admin = createAdminClient();
  const { data: issueRow } = await admin
    .from("issues")
    .select("title")
    .eq("id", id)
    .maybeSingle();
  const issueTitle = (issueRow?.title as string) ?? "议题";
  await admin.from("room_messages").insert({
    issue_id: id,
    sender_id: null,
    message_type: "system",
    body: buildRestartNote(issueTitle),
    payload: {
      kind: "issue_restarted",
      host_ai: false,
      author_name: "小议",
    },
  });
  await admin.from("audit_logs").insert({
    actor_id: context.userId,
    action: "issue_restarted",
    target_type: "issue",
    target_id: id,
    metadata: { community_id: context.communityId, previous_stage: context.issue.current_stage },
  });
  return NextResponse.json({ ok: true, restarted_at: new Date().toISOString() });
}
