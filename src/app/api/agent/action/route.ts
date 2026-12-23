import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getUserCommunityAccess } from "@/lib/server/community-store";
import { handleProactiveAction } from "@/lib/server/companion-proactive";
import { executeConfirmNudge, executeCreateIssue } from "@/lib/server/agent-actions";

function asText(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

/**
 * 统一行动卡确认入口：所有“对外写入 / 处置”动作必须经人类在确认卡上点确认后才执行。
 * 目前支持：
 * - confirm_nudge：主任确认后，以“小议”身份把催办/台阶话术发进议题
 * - create_issue_from_wechat：社区大群 @小议 确认卡确认后，自动创建议题会话（不跳旧议题广场）
 * - acknowledge：仅记录“我已确认”，不做任何自动处置（居民端模板等）
 */
export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });

  let body: { action?: unknown; payload?: Record<string, unknown> };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "INVALID_JSON" }, { status: 400 });
  }
  const action = asText(body.action);
  const payload = body.payload ?? {};
  const admin = createAdminClient();

  if (action === "acknowledge" || action === "dismiss" || action === "relay_acknowledge" || action === "relay_dismiss") {
    const reminderKey = asText(payload.reminder_key);
    if (reminderKey) {
      const access = await getUserCommunityAccess(admin, user.id);
      const kind = asText(payload.kind);
      const resolvedAction =
        action === "relay_acknowledge" || action === "relay_dismiss"
          ? action
          : action === "dismiss"
            ? "dismiss"
            : kind === "relay"
              ? "relay_acknowledge"
              : "acknowledge";
      await handleProactiveAction(admin, {
        userId: user.id,
        communityId: access.communityId ?? null,
        key: reminderKey,
        action: resolvedAction,
        issueId: asText(payload.issue_id) || null,
        kind: kind || undefined,
      });
      return NextResponse.json({ ok: true, reminder_action: resolvedAction === "dismiss" || resolvedAction === "relay_dismiss" ? "dismissed" : "acknowledged" });
    }
    await admin.from("audit_logs").insert({
      actor_id: user.id,
      action: "agent_card_acknowledged",
      target_type: "agent_card",
      target_id: null,
      metadata: {
        card_id: asText(payload.card_id),
        agent: asText(payload.agent),
        kind: asText(payload.kind),
        human_confirmed: true,
        adopted: false,
      },
    });
    return NextResponse.json({ ok: true });
  }

  // 社区大群内联确认卡 / 任意入口自然语言发起议题确认卡：确认后创建议题会话
  if (action === "create_issue_from_wechat" || action === "create_issue") {
    const result = await executeCreateIssue(admin, user.id, payload, action);
    if (!result.ok) {
      return NextResponse.json(
        { error: result.error, ...(result.message ? { message: result.message } : {}) },
        { status: result.status }
      );
    }
    return NextResponse.json({ ok: true, issue: result.issue });
  }

  if (action === "confirm_nudge") {
    const result = await executeConfirmNudge(admin, user.id, payload);
    if (!result.ok) {
      return NextResponse.json(
        { error: result.error, ...(result.message ? { message: result.message } : {}) },
        { status: result.status }
      );
    }
    return NextResponse.json({ ok: true, message_id: result.message_id });
  }

  return NextResponse.json({ error: "UNKNOWN_ACTION" }, { status: 400 });
}
