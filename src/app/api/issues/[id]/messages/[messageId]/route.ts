import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { loadIssueContext } from "@/lib/server/issue-context";

/** 撤回：只能撤回自己发出的非系统消息 */
export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string; messageId: string }> }
) {
  const { id, messageId } = await params;
  const context = await loadIssueContext(id);
  if (!context) return NextResponse.json({ error: "UNAUTHORIZED_OR_NOT_FOUND" }, { status: 401 });

  const admin = createAdminClient();
  const { data: message } = await admin
    .from("room_messages")
    .select("id, issue_id, sender_id, message_type")
    .eq("id", messageId)
    .maybeSingle();
  if (!message || message.issue_id !== id) {
    return NextResponse.json({ error: "MESSAGE_NOT_FOUND" }, { status: 404 });
  }
  if (message.message_type === "system") {
    return NextResponse.json({ error: "CANNOT_WITHDRAW_SYSTEM" }, { status: 400 });
  }
  if (message.sender_id !== context.userId) {
    return NextResponse.json({ error: "FORBIDDEN", message: "只能撤回自己发出的消息" }, { status: 403 });
  }

  const { error } = await admin.from("room_messages").delete().eq("id", messageId);
  if (error) return NextResponse.json({ error: "WITHDRAW_FAILED", message: error.message }, { status: 400 });

  await admin.from("audit_logs").insert({
    actor_id: context.userId,
    action: "message_withdrawn",
    target_type: "issue",
    target_id: id,
    metadata: { message_id: messageId },
  });

  return NextResponse.json({ ok: true });
}
