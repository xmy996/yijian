import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { loadIssueContext } from "@/lib/server/issue-context";
import { getMutedUserIds, setUserMuted } from "@/lib/server/moderation-store";

const ACTIONS = ["warn", "mute", "unmute"] as const;
type ModerationAction = (typeof ACTIONS)[number];

function isAction(value: unknown): value is ModerationAction {
  return typeof value === "string" && ACTIONS.includes(value as ModerationAction);
}

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const context = await loadIssueContext(id);
  if (!context) return NextResponse.json({ error: "UNAUTHORIZED_OR_NOT_FOUND" }, { status: 401 });
  if (!context.isMember && !context.isHost) {
    return NextResponse.json({ error: "NOT_ISSUE_MEMBER" }, { status: 403 });
  }
  const admin = createAdminClient();
  return NextResponse.json({
    muted_user_ids: await getMutedUserIds(admin, id),
    can_manage: context.isHost || context.role === "facilitator" || context.role === "admin",
    my_user_id: context.userId,
  });
}

/** 主持人秩序管理：警告 / 禁言（只读）/ 解除禁言 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const context = await loadIssueContext(id);
  if (!context) return NextResponse.json({ error: "UNAUTHORIZED_OR_NOT_FOUND" }, { status: 401 });

  const canManage = context.isHost || context.role === "facilitator" || context.role === "admin";
  if (!canManage) {
    return NextResponse.json(
      { error: "FORBIDDEN", message: "只有主持人或管理员可以进行秩序管理" },
      { status: 403 }
    );
  }

  let body: { action?: unknown; user_id?: unknown; reason?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "INVALID_JSON" }, { status: 400 });
  }
  const action = body.action;
  const targetId = typeof body.user_id === "string" ? body.user_id : "";
  const reason = typeof body.reason === "string" ? body.reason.trim().slice(0, 120) : "";
  if (!isAction(action) || !targetId) {
    return NextResponse.json({ error: "INVALID_MODERATION" }, { status: 400 });
  }
  if (targetId === context.userId) {
    return NextResponse.json({ error: "CANNOT_MODERATE_SELF", message: "不能对自己执行该操作" }, { status: 400 });
  }

  const admin = createAdminClient();
  const [{ data: membership }, { data: profile }] = await Promise.all([
    admin.from("issue_members").select("user_id").eq("issue_id", id).eq("user_id", targetId).maybeSingle(),
    admin.from("profiles").select("display_name").eq("id", targetId).maybeSingle(),
  ]);
  if (!membership) {
    return NextResponse.json(
      { error: "TARGET_NOT_MEMBER", message: "只能管理本议题的参与人" },
      { status: 400 }
    );
  }
  const targetName = (profile?.display_name as string | undefined) ?? "这位邻居";

  let text = "";
  if (action === "warn") {
    text = `主持人提醒：@${targetName} 的发言已越界${reason ? `（${reason}）` : ""}。请就事论事，继续围绕议题表达。`;
  } else if (action === "mute") {
    text = `主持人已将 @${targetName} 设为只读：仍可查看全部消息，但在解除前不能发言。`;
  } else {
    text = `主持人已解除 @${targetName} 的只读限制，可以继续发言。`;
  }

  if (action !== "warn") {
    await setUserMuted(admin, id, context.userId, targetId, action === "mute");
  }

  const { data: message, error } = await admin
    .from("room_messages")
    .insert({
      issue_id: id,
      sender_id: context.userId,
      message_type: "system",
      body: text,
      payload: {
        kind: action === "warn" ? "moderation_warning" : "moderation_mute",
        moderation_action: action,
        target_user_id: targetId,
        author_name: "小议",
        host_ai: true,
      },
    })
    .select()
    .single();
  if (error) return NextResponse.json({ error: "MODERATION_MESSAGE_FAILED", message: error.message }, { status: 400 });

  await admin.from("audit_logs").insert({
    actor_id: context.userId,
    action: `moderation_${action}`,
    target_type: "issue",
    target_id: id,
    metadata: { user_id: targetId, reason: reason || null, message_id: message.id },
  });

  return NextResponse.json({
    message,
    muted_user_ids: await getMutedUserIds(admin, id),
  });
}
