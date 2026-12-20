import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { isManagementRole } from "@/lib/roles";
import { insertHostMessage } from "@/lib/server/host-messages";
import { TEMPLATE_TYPES } from "@/lib/types/db";
import { draftIssueFromWechat } from "@/lib/wechat-embed";
import { getUserCommunityAccess, setIssueCommunity } from "@/lib/server/community-store";
import { issueBelongsToCommunity } from "@/lib/server/community-scope";
import { handleProactiveAction } from "@/lib/server/companion-proactive";
import { postIssueLaunchCard } from "@/lib/server/community-issue-card";

const BEHAVIOR_THROTTLE_MS = 10 * 60 * 1000;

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
    const access = await getUserCommunityAccess(admin, user.id);
    if (!access.communityId) {
      return NextResponse.json(
        { error: "NEEDS_COMMUNITY", message: "请先选择 / 申请加入小区后再发起议题" },
        { status: 403 }
      );
    }
    const sourceText = asText(payload.source_text) || asText(payload.text);
    const draft = draftIssueFromWechat(sourceText || asText(payload.title));
    const title = (asText(payload.title) || draft.title).slice(0, 120);
    const templateCandidate = asText(payload.template_type) || draft.template_type;
    const template = (TEMPLATE_TYPES as readonly string[]).includes(templateCandidate)
      ? templateCandidate
      : "behavior_norms";
    if (!title) return NextResponse.json({ error: "TITLE_REQUIRED" }, { status: 400 });
    const description = asText(payload.description) || draft.description;

    const { data: issue, error } = await admin
      .from("issues")
      .insert({
        title,
        description,
        template_type: template,
        created_by: user.id,
        current_stage: "DRAFT",
        consensus_threshold: template === "quick_poll" ? 0.5 : 0.7,
      })
      .select("id, title, current_stage, template_type")
      .single();
    if (error || !issue) {
      return NextResponse.json({ error: error?.message ?? "CREATE_FAILED" }, { status: 500 });
    }

    const [memberResult, roomResult] = await Promise.all([
      admin.from("issue_members").insert({ issue_id: issue.id, user_id: user.id, stakeholder_type: "resident" }),
      admin.from("meeting_rooms").insert({ issue_id: issue.id, room_type: "main" }),
    ]);
    if (memberResult.error || roomResult.error) {
      return NextResponse.json(
        { error: (memberResult.error ?? roomResult.error)?.message ?? "FAILED_TO_INIT_ISSUE" },
        { status: 500 }
      );
    }

    const communityId = access.communityId;
    await setIssueCommunity(admin, issue.id, user.id, communityId);
    await postIssueLaunchCard(admin, {
      actorId: user.id,
      communityId,
      issue: { id: issue.id as string, title: issue.title as string },
    });

    // 给议题群一条开场系统消息，群内能看到这件事从哪句话来
    await admin.from("room_messages").insert({
      issue_id: issue.id,
      sender_id: null,
      message_type: "system",
      body: sourceText
        ? action === "create_issue"
          ? `本议题由你的一句话发起：「${sourceText.slice(0, 120)}」。先补事实、再拆分歧，不急下结论。`
          : `本议题由社区大群 @小议 的一句话发起：「${sourceText.slice(0, 120)}」。先补事实、再拆分歧，不急下结论。`
        : "本议题由你在对话中发起。先补事实、再拆分歧，不急下结论。",
      payload: {
        kind: "issue_origin",
        author_name: "小议",
        host_ai: true,
        source: action === "create_issue" ? "agent_router" : "community_group",
      },
    });

    const cardId = asText(payload.card_id) || null;
    await admin.from("audit_logs").insert([
      {
        actor_id: user.id,
        action: "issue_created",
        target_type: "issue",
        target_id: issue.id,
        metadata: {
          template_type: template,
          initial_stage: "DRAFT",
          source: action === "create_issue" ? "agent_router" : "community_group_wechat",
        },
      },
      {
        actor_id: user.id,
        action: "issue_created_from_wechat",
        target_type: "issue",
        target_id: issue.id,
        metadata: {
          card_id: cardId,
          agent: asText(payload.agent) || "xiaoyi",
          source_text: sourceText.slice(0, 180),
          template_type: template,
          human_confirmed: true,
          adopted: true,
        },
      },
      {
        actor_id: user.id,
        action: "agent_route_outcome",
        target_type: "agent_route_outcome",
        target_id: "xiaoyi",
        metadata: {
          agent: "xiaoyi",
          card_id: cardId,
          action: "create_issue_from_wechat",
          issue_id: issue.id,
          human_confirmed: true,
          adopted: true,
        },
      },
    ]);

    return NextResponse.json({
      ok: true,
      issue: {
        id: issue.id as string,
        title: issue.title as string,
        current_stage: issue.current_stage as string,
        template_type: issue.template_type as string,
      },
    });
  }

  if (action === "confirm_nudge") {
    const issueId = asText(payload.issue_id);
    const messageBody = asText(payload.body);
    const taskId = asText(payload.task_id) || null;
    const source = asText(payload.source) || "director";
    if (!issueId || !messageBody) {
      return NextResponse.json({ error: "ISSUE_AND_BODY_REQUIRED" }, { status: 400 });
    }

    const [{ data: profile }, { data: issue }] = await Promise.all([
      admin.from("profiles").select("role").eq("id", user.id).maybeSingle(),
      admin.from("issues").select("id, title, created_by, current_stage").eq("id", issueId).maybeSingle(),
    ]);
    if (!issue) return NextResponse.json({ error: "ISSUE_NOT_FOUND" }, { status: 404 });
    const access = await getUserCommunityAccess(admin, user.id);
    if (!access.communityId || !(await issueBelongsToCommunity(admin, issueId, access.communityId))) {
      return NextResponse.json({ error: "ISSUE_NOT_FOUND" }, { status: 404 });
    }
    const management = isManagementRole(profile?.role as string | undefined);
    if (!management && issue.created_by !== user.id) {
      return NextResponse.json({ error: "FORBIDDEN" }, { status: 403 });
    }

    // 同一议题的介入/催办 10 分钟内不重复，避免刷屏
    const since = new Date(Date.now() - BEHAVIOR_THROTTLE_MS).toISOString();
    const { data: recent } = await admin
      .from("audit_logs")
      .select("id")
      .eq("action", "agent_card_confirmed")
      .eq("target_type", "issue")
      .eq("target_id", issueId)
      .gte("created_at", since)
      .limit(1);
    if ((recent ?? []).length > 0) {
      return NextResponse.json(
        { error: "THROTTLED", message: "刚刚已经提醒过这个议题，请 10 分钟后再试。" },
        { status: 429 }
      );
    }

    const hostId = (issue.created_by as string | null) ?? user.id;
    const kind = source === "director" ? "nudge" : "fidelity_nudge";
    const message = await insertHostMessage(admin, issueId, hostId, messageBody, kind, {
      agent: source === "director" ? "director" : "fidelity",
      confirmed_by: user.id,
      task_id: taskId,
    });
    if (!message) {
      return NextResponse.json({ error: "INSERT_FAILED", message: "消息发送失败，请稍后再试" }, { status: 400 });
    }

    await admin.from("audit_logs").insert({
      actor_id: user.id,
      action: "agent_card_confirmed",
      target_type: "issue",
      target_id: issueId,
      metadata: {
        agent: source === "director" ? "director" : "fidelity",
        task_id: taskId,
        message_id: message.id,
        body_preview: messageBody.slice(0, 80),
        card_id: asText(payload.card_id) || null,
        human_confirmed: true,
        adopted: true,
      },
    });

    return NextResponse.json({ ok: true, message_id: message.id });
  }

  return NextResponse.json({ error: "UNKNOWN_ACTION" }, { status: 400 });
}
