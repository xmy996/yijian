import type { createAdminClient } from "@/lib/supabase/admin";
import { isManagementRole } from "@/lib/roles";
import { insertHostMessage } from "@/lib/server/host-messages";
import { TEMPLATE_TYPES } from "@/lib/types/db";
import { draftIssueFromWechat } from "@/lib/wechat-embed";
import { getUserCommunityAccess, setIssueCommunity } from "@/lib/server/community-store";
import { issueBelongsToCommunity } from "@/lib/server/community-scope";
import { postIssueLaunchCard } from "@/lib/server/community-issue-card";
import { completeIssueCreateFlow, completeOverdueFlow } from "@/lib/server/handoff-flow";

type Admin = ReturnType<typeof createAdminClient>;

const BEHAVIOR_THROTTLE_MS = 10 * 60 * 1000;

export type ActionExecResult<T extends Record<string, unknown>> =
  | ({ ok: true } & T)
  | { ok: false; status: number; error: string; message?: string };

function asText(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

/** 既有“确认创建议题”逻辑（/api/agent/action 与交接单确认接口共用） */
export async function executeCreateIssue(
  admin: Admin,
  userId: string,
  payload: Record<string, unknown>,
  mode: "create_issue" | "create_issue_from_wechat" = "create_issue"
): Promise<ActionExecResult<{ issue: { id: string; title: string; current_stage: string; template_type: string } }>> {
  const access = await getUserCommunityAccess(admin, userId);
  if (!access.communityId) {
    return {
      ok: false,
      status: 403,
      error: "NEEDS_COMMUNITY",
      message: "请先选择 / 申请加入小区后再发起议题",
    };
  }
  const sourceText = asText(payload.source_text) || asText(payload.text);
  const draft = draftIssueFromWechat(sourceText || asText(payload.title));
  const title = (asText(payload.title) || draft.title).slice(0, 120);
  const templateCandidate = asText(payload.template_type) || draft.template_type;
  const template = (TEMPLATE_TYPES as readonly string[]).includes(templateCandidate)
    ? templateCandidate
    : "behavior_norms";
  if (!title) return { ok: false, status: 400, error: "TITLE_REQUIRED" };
  const description = asText(payload.description) || draft.description;

  const { data: issue, error } = await admin
    .from("issues")
    .insert({
      title,
      description,
      template_type: template,
      created_by: userId,
      current_stage: "DRAFT",
      consensus_threshold: template === "quick_poll" ? 0.5 : 0.7,
    })
    .select("id, title, current_stage, template_type")
    .single();
  if (error || !issue) {
    return { ok: false, status: 500, error: error?.message ?? "CREATE_FAILED" };
  }

  const [memberResult, roomResult] = await Promise.all([
    admin.from("issue_members").insert({ issue_id: issue.id, user_id: userId, stakeholder_type: "resident" }),
    admin.from("meeting_rooms").insert({ issue_id: issue.id, room_type: "main" }),
  ]);
  if (memberResult.error || roomResult.error) {
    return {
      ok: false,
      status: 500,
      error: (memberResult.error ?? roomResult.error)?.message ?? "FAILED_TO_INIT_ISSUE",
    };
  }

  const communityId = access.communityId;
  await setIssueCommunity(admin, issue.id, userId, communityId);
  await postIssueLaunchCard(admin, {
    actorId: userId,
    communityId,
    issue: { id: issue.id as string, title: issue.title as string },
  });

  // 给议题群一条开场系统消息，群内能看到这件事从哪句话来
  await admin.from("room_messages").insert({
    issue_id: issue.id,
    sender_id: null,
    message_type: "system",
    body: sourceText
      ? mode === "create_issue"
        ? `本议题由你的一句话发起：「${sourceText.slice(0, 120)}」。先补事实、再拆分歧，不急下结论。`
        : `本议题由社区大群 @小议 的一句话发起：「${sourceText.slice(0, 120)}」。先补事实、再拆分歧，不急下结论。`
      : "本议题由你在对话中发起。先补事实、再拆分歧，不急下结论。",
    payload: {
      kind: "issue_origin",
      author_name: "小议",
      host_ai: true,
      source: mode === "create_issue" ? "agent_router" : "community_group",
    },
  });

  const cardId = asText(payload.card_id) || null;
  await admin.from("audit_logs").insert([
    {
      actor_id: userId,
      action: "issue_created",
      target_type: "issue",
      target_id: issue.id,
      metadata: {
        template_type: template,
        initial_stage: "DRAFT",
        source: mode === "create_issue" ? "agent_router" : "community_group_wechat",
      },
    },
    {
      actor_id: userId,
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
      actor_id: userId,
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

  await completeIssueCreateFlow(admin, {
    communityId,
    issueId: issue.id as string,
    issueTitle: issue.title as string,
    actorId: userId,
    payload,
  });

  return {
    ok: true,
    issue: {
      id: issue.id as string,
      title: issue.title as string,
      current_stage: issue.current_stage as string,
      template_type: issue.template_type as string,
    },
  };
}

/** 既有“确认发送催办”逻辑（/api/agent/action 与交接单确认接口共用） */
export async function executeConfirmNudge(
  admin: Admin,
  userId: string,
  payload: Record<string, unknown>
): Promise<ActionExecResult<{ message_id: string }>> {
  const issueId = asText(payload.issue_id);
  const messageBody = asText(payload.body);
  const taskId = asText(payload.task_id) || null;
  const source = asText(payload.source) || "director";
  if (!issueId || !messageBody) {
    return { ok: false, status: 400, error: "ISSUE_AND_BODY_REQUIRED" };
  }

  const [{ data: profile }, { data: issue }] = await Promise.all([
    admin.from("profiles").select("role").eq("id", userId).maybeSingle(),
    admin.from("issues").select("id, title, created_by, current_stage").eq("id", issueId).maybeSingle(),
  ]);
  if (!issue) return { ok: false, status: 404, error: "ISSUE_NOT_FOUND" };
  const access = await getUserCommunityAccess(admin, userId);
  if (!access.communityId || !(await issueBelongsToCommunity(admin, issueId, access.communityId))) {
    return { ok: false, status: 404, error: "ISSUE_NOT_FOUND" };
  }
  const management = isManagementRole(profile?.role as string | undefined);
  if (!management && issue.created_by !== userId) {
    return { ok: false, status: 403, error: "FORBIDDEN" };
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
    return {
      ok: false,
      status: 429,
      error: "THROTTLED",
      message: "刚刚已经提醒过这个议题，请 10 分钟后再试。",
    };
  }

  const hostId = (issue.created_by as string | null) ?? userId;
  const kind = source === "director" ? "nudge" : "fidelity_nudge";
  const message = await insertHostMessage(admin, issueId, hostId, messageBody, kind, {
    agent: source === "director" ? "director" : "fidelity",
    confirmed_by: userId,
    task_id: taskId,
  });
  if (!message) {
    return { ok: false, status: 400, error: "INSERT_FAILED", message: "消息发送失败，请稍后再试" };
  }

  await admin.from("audit_logs").insert({
    actor_id: userId,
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

  await completeOverdueFlow(admin, { issueId, taskId });

  return { ok: true, message_id: message.id as string };
}
