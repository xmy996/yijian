import type { createAdminClient } from "@/lib/supabase/admin";
import { makeActionCard, type ActionCard } from "@/lib/agent-router";
import { loadCommunityIssues } from "@/lib/server/community-scope";
import { getIssueCommunityMap, resolveIssueCommunity } from "@/lib/server/community-store";
import { loadPersonalMemory, type PersonalMemory } from "@/lib/server/personal-memory";
import { loadPendingRelayReminders } from "@/lib/server/redline-relay";
import { buildCrossIssueReminderText, findRealRecordOverlap, realRecordExcerpt } from "@/lib/memory-reminder";

function flattenRecordValue(value: unknown): string {
  if (typeof value === "string") return value;
  if (Array.isArray(value)) return value.map((item) => flattenRecordValue(item)).filter(Boolean).join("；");
  if (value && typeof value === "object") {
    return Object.values(value as Record<string, unknown>)
      .map((item) => flattenRecordValue(item))
      .filter(Boolean)
      .join("；");
  }
  return "";
}

function positionRecordText(row: Record<string, unknown>): string {
  return [row.position, row.reasons, row.acceptable_boundaries]
    .map((value) => flattenRecordValue(value))
    .filter(Boolean)
    .join("；");
}

type Admin = ReturnType<typeof createAdminClient>;

export const PROACTIVE_COOLDOWN_MS = 12 * 3600 * 1000;
const NEW_ITEM_WINDOW_MS = 7 * 24 * 3600 * 1000;
const REMINDER_ACTION = "companion_proactive_reminder";

export interface ProactiveReminder {
  id: string;
  kind: "relay" | "task" | "issue";
  title: string;
  text: string;
  card: ActionCard;
  source: "template";
  source_label: string;
  community_id: string | null;
  requires_confirmation: true;
  cooldown_minutes: number;
  /** 仅用于内部排查的稳定 key，不含敏感信息 */
  key: string;
}

const CONCERN_KEYWORDS: Array<{ concern: string; pattern: RegExp }> = [
  { concern: "公共维修", pattern: /(维修|修缮|电梯|外墙|漏水|门禁|改造|补漏)/ },
  { concern: "车位与资源", pattern: /(停车|车位|公共空间|场地|充电桩|资源)/ },
  { concern: "养宠与噪音", pattern: /(宠物|养宠|狗|猫|噪音|扰民|广场舞)/ },
  { concern: "公共资金", pattern: /(资金|费用|物业费|维修基金|分摊|预算|收益)/ },
  { concern: "邻里关系", pattern: /(邻里|互助|矛盾|关系|沟通|协商)/ },
  { concern: "环境与安全", pattern: /(环境|安全|卫生|消防|绿化|垃圾|通道)/ },
];

function concernMatches(issueText: string, concerns: string[]): string | null {
  for (const concern of concerns) {
    const item = CONCERN_KEYWORDS.find((entry) => entry.concern === concern);
    if (item && item.pattern.test(issueText)) return concern;
  }
  return null;
}

interface ReminderLogRow {
  key: string;
  createdAt: string;
}

async function loadReminderLogs(admin: Admin, userId: string): Promise<ReminderLogRow[]> {
  const { data } = await admin
    .from("audit_logs")
    .select("metadata, created_at")
    .eq("actor_id", userId)
    .eq("action", REMINDER_ACTION)
    .order("created_at", { ascending: false })
    .limit(40);
  return (data ?? [])
    .map((row) => {
      const meta = (row.metadata ?? {}) as Record<string, unknown>;
      return {
        key: typeof meta.key === "string" ? meta.key : "",
        createdAt: (row.created_at as string | undefined) ?? "",
      };
    })
    .filter((row) => row.key);
}

async function recordReminderDelivered(
  admin: Admin,
  userId: string,
  input: { key: string; communityId: string | null; kind: string; issueId?: string | null; taskId?: string | null }
): Promise<void> {
  await admin.from("audit_logs").insert({
    actor_id: userId,
    action: REMINDER_ACTION,
    target_type: "companion_reminder",
    target_id: null,
    metadata: {
      key: input.key,
      community_id: input.communityId,
      kind: input.kind,
      issue_id: input.issueId ?? null,
      task_id: input.taskId ?? null,
      source: "template",
    },
  });
}

function relayCard(input: { key: string; issueId: string; title: string; body: string; findings: string[] }): ActionCard {
  return makeActionCard({
    id: `proactive-relay-${input.issueId}`,
    agent: "companion",
    kind: "confirm",
    tone: "urgent",
    title: input.title,
    detail: `${input.body}${input.findings.length > 0 ? `\n涉及：${input.findings.slice(0, 2).join("；")}。` : ""}`,
    basis: input.findings.length > 0 ? `真实程序提醒：${input.findings.slice(0, 2).join("；")}` : "议题收到真实程序补齐提醒",
    requires_confirmation: true,
    confirm_label: "帮我处理",
    primary: {
      label: "帮我处理",
      action: "acknowledge",
      payload: { reminder_key: input.key, kind: "relay", issue_id: input.issueId },
    },
    secondary: {
      label: "关闭",
      action: "dismiss",
      payload: { reminder_key: input.key, kind: "relay", issue_id: input.issueId },
    },
    meta: { reminder_key: input.key, kind: "relay", issue_id: input.issueId },
  });
}

/**
 * 主动接住：只在新任务 / 新议题出现时私下提醒最多一次（12 小时冷却），
 * 只返回一张可确认卡，不自动发送、不自动执行。
 */
export async function getProactiveReminder(
  admin: Admin,
  input: { userId: string; communityId: string | null; memory?: PersonalMemory }
): Promise<ProactiveReminder | null> {
  const { userId, communityId } = input;

  // 0) 协同接力的私下提醒：只在责任人本人、当前社区可见，直到确认或关闭
  const relayPending = await loadPendingRelayReminders(admin, userId, communityId);
  if (relayPending.length > 0) {
    const first = relayPending[0];
    const logs = await loadReminderLogs(admin, userId);
    const alreadyLogged = logs.some((row) => row.key === first.key);
    if (!alreadyLogged) {
      await recordReminderDelivered(admin, userId, {
        key: first.key,
        communityId,
        kind: "relay",
        issueId: first.issueId,
      });
    }
    return {
      id: first.key,
      kind: "relay",
      title: first.title,
      text: first.body,
      card: relayCard({
        key: first.key,
        issueId: first.issueId,
        title: first.title,
        body: first.body,
        findings: first.findings,
      }),
      source: "template",
      source_label: "模板 · 仅你可见",
      community_id: communityId,
      requires_confirmation: true,
      cooldown_minutes: Math.round(PROACTIVE_COOLDOWN_MS / 60000),
      key: first.key,
    };
  }

  const logs = await loadReminderLogs(admin, userId);
  const now = Date.now();
  const latestAt = logs.reduce((max, row) => {
    const t = new Date(row.createdAt).getTime();
    return Number.isFinite(t) && t > max ? t : max;
  }, 0);
  // 带冷却：距离上一次主动提醒不足 12 小时，不再打扰
  if (latestAt > 0 && now - latestAt < PROACTIVE_COOLDOWN_MS) return null;
  const deliveredKeys = new Set(logs.map((row) => row.key));
  const memory = input.memory ?? (await loadPersonalMemory(admin, userId, communityId));

  if (!communityId) return null;

  // 1) 新任务：真实分配给当前用户、7 天内创建、未完成
  const { data: taskRows } = await admin
    .from("tasks")
    .select("id, issue_id, description, due_date, status, created_at")
    .eq("assignee", userId)
    .in("status", ["pending", "in_progress", "processing"])
    .order("created_at", { ascending: false })
    .limit(20);
  const recentTasks = (taskRows ?? []).filter((row) => {
    const created = new Date((row.created_at as string | undefined) ?? "").getTime();
    return Number.isFinite(created) && now - created <= NEW_ITEM_WINDOW_MS;
  });
  const issueIds = [...new Set(recentTasks.map((row) => row.issue_id as string))];
  const communityMap = issueIds.length > 0 ? await getIssueCommunityMap(admin, issueIds) : new Map<string, string>();
  const scopedTask = recentTasks.find(
    (row) =>
      resolveIssueCommunity(row.issue_id as string, communityMap) === communityId &&
      !deliveredKeys.has(`task:${row.id as string}`)
  );
  if (scopedTask) {
    const key = `task:${scopedTask.id as string}`;
    const issueId = scopedTask.issue_id as string;
    const { data: issueRow } = await admin.from("issues").select("title").eq("id", issueId).maybeSingle();
    const issueTitle = (issueRow?.title as string | null) ?? "相关议题";
    const description = (scopedTask.description as string | null) ?? "有一项新任务";
    const due = (scopedTask.due_date as string | null) ?? null;
    const remembered = memory.items.find((item) => item.kind === "concern" || item.kind === "value" || item.kind === "adopted_stance");
    const memoryHint = remembered ? `议小伴记得你${remembered.kind === "concern" ? "关注" : "看重"}「${remembered.value}」。` : "";
    const card = makeActionCard({
      id: `proactive-task-${scopedTask.id as string}`,
      agent: "companion",
      kind: "confirm",
      tone: "info",
      title: `新任务想请你留意：${description}`,
      detail: `来自议题《${issueTitle}》${due ? `，截止 ${due.slice(0, 10)}` : ""}。${memoryHint}要不要我帮你列一个推进清单？`,
      basis: `真实任务记录：${description}${due ? `（截止 ${due.slice(0, 10)}）` : ""}`,
      requires_confirmation: true,
      confirm_label: "帮我处理",
      primary: {
        label: "帮我处理",
        action: "acknowledge",
        payload: { reminder_key: key, kind: "task", issue_id: issueId, task_id: scopedTask.id as string },
      },
      secondary: {
        label: "关闭",
        action: "dismiss",
        payload: { reminder_key: key, kind: "task", issue_id: issueId, task_id: scopedTask.id as string },
      },
      meta: { reminder_key: key, kind: "task", issue_id: issueId, task_id: scopedTask.id as string },
    });
    await recordReminderDelivered(admin, userId, {
      key,
      communityId,
      kind: "task",
      issueId,
      taskId: scopedTask.id as string,
    });
    return {
      id: key,
      kind: "task",
      title: `新任务想请你留意：${description}`,
      text: card.detail,
      card,
      source: "template",
      source_label: "模板 · 仅你可见",
      community_id: communityId,
      requires_confirmation: true,
      cooldown_minutes: Math.round(PROACTIVE_COOLDOWN_MS / 60000),
      key,
    };
  }

  // 2) 新议题：7 天内创建、未结案；优先引用用户在上一个议题里的真实立场片段，其次才是真实关注领域
  const issues = await loadCommunityIssues(admin, communityId, { limit: 80 });
  const recentIssues = issues.filter((issue) => {
    const created = new Date(issue.created_at).getTime();
    return (
      Number.isFinite(created) &&
      now - created <= NEW_ITEM_WINDOW_MS &&
      issue.current_stage !== "CLOSED" &&
      !deliveredKeys.has(`issue:${issue.id}`)
    );
  });
  if (recentIssues.length === 0) return null;

  const issueTitleById = new Map(issues.map((issue) => [issue.id, issue.title]));
  const allIssueIds = issues.map((issue) => issue.id);
  const { data: positionRows } = await admin
    .from("position_cards")
    .select("issue_id, position, reasons, acceptable_boundaries, created_at")
    .eq("user_id", userId)
    .eq("status", "published")
    .in("issue_id", allIssueIds)
    .order("created_at", { ascending: false })
    .limit(30);
  const priorRecords = ((positionRows ?? []) as Array<Record<string, unknown>>)
    .map((row) => ({
      issueId: String(row.issue_id ?? ""),
      text: positionRecordText(row),
      createdAt: String(row.created_at ?? ""),
    }))
    .filter((row) => row.issueId && row.text.trim().length > 0);

  for (const issue of recentIssues) {
    const issueText = `${issue.title} ${issue.template_type ?? ""}`;
    let realRecord:
      | { priorTitle: string; recordText: string; overlap: string }
      | null = null;
    for (const record of priorRecords) {
      if (record.issueId === issue.id) continue;
      const overlap = findRealRecordOverlap(record.text, issueText);
      if (!overlap) continue;
      realRecord = {
        priorTitle: issueTitleById.get(record.issueId) ?? "之前的议题",
        recordText: record.text,
        overlap,
      };
      break;
    }
    const matchedConcern = concernMatches(issueText, memory.summary.concerns);
    if (!realRecord && !matchedConcern) continue;

    const key = `issue:${issue.id}`;
    const title = realRecord
      ? `有新议题和你之前的发言有关：${issue.title}`
      : `你关注的领域有新议题：${issue.title}`;
    const detail = realRecord
      ? buildCrossIssueReminderText({
          priorIssueTitle: realRecord.priorTitle,
          recordText: realRecord.recordText,
          issueTitle: issue.title,
          overlap: realRecord.overlap,
        })
      : `你设置过关注领域「${matchedConcern}」。这个议题刚出现，要不要我先帮你梳理事实与分歧，准备一张立场卡草稿？`;
    const basis = realRecord
      ? `真实记录：你在《${realRecord.priorTitle}》的立场卡里提到「${realRecordExcerpt(realRecord.recordText, realRecord.overlap)}」，新议题《${issue.title}》涉及「${realRecord.overlap}」`
      : `真实记录：你设置的关注领域「${matchedConcern}」与新议题《${issue.title}》匹配`;

    const card = makeActionCard({
      id: `proactive-issue-${issue.id}`,
      agent: "companion",
      kind: "confirm",
      tone: "info",
      title,
      detail,
      basis,
      requires_confirmation: true,
      confirm_label: "帮我处理",
      primary: {
        label: "帮我处理",
        action: "acknowledge",
        payload: { reminder_key: key, kind: "issue", issue_id: issue.id },
      },
      secondary: {
        label: "关闭",
        action: "dismiss",
        payload: { reminder_key: key, kind: "issue", issue_id: issue.id },
      },
      meta: { reminder_key: key, kind: "issue", issue_id: issue.id },
    });
    await recordReminderDelivered(admin, userId, { key, communityId, kind: "issue", issueId: issue.id });
    return {
      id: key,
      kind: "issue",
      title,
      text: card.detail,
      card,
      source: "template",
      source_label: "模板 · 仅你可见",
      community_id: communityId,
      requires_confirmation: true,
      cooldown_minutes: Math.round(PROACTIVE_COOLDOWN_MS / 60000),
      key,
    };
  }

  return null;
}

/** 关闭 / 确认议小伴私下提醒：写审计日志，不自动执行任何对外动作 */
export async function handleProactiveAction(
  admin: Admin,
  input: { userId: string; communityId: string | null; key: string; action: "dismiss" | "acknowledge" | "relay_acknowledge" | "relay_dismiss"; issueId?: string | null; kind?: string }
): Promise<{ ok: true; action: string; key: string }> {
  const isRelay = input.kind === "relay" || input.key.startsWith("relay:");
  if (isRelay) {
    const action = input.action === "dismiss" || input.action === "relay_dismiss" ? "relay_companion_dismissed" : "relay_companion_confirmed";
    await admin.from("audit_logs").insert({
      actor_id: input.userId,
      action,
      target_type: "issue",
      target_id: input.issueId && /^[0-9a-fA-F-]{36}$/.test(input.issueId) ? input.issueId : null,
      metadata: { key: input.key, issue_id: input.issueId ?? null, community_id: input.communityId },
    });
  }
  const action =
    input.action === "dismiss" || input.action === "relay_dismiss"
      ? "companion_reminder_dismissed"
      : "companion_reminder_confirmed";
  await admin.from("audit_logs").insert({
    actor_id: input.userId,
    action,
    target_type: "companion_reminder",
    target_id: null,
    metadata: { key: input.key, kind: input.kind ?? null, issue_id: input.issueId ?? null, community_id: input.communityId },
  });
  return { ok: true, action, key: input.key };
}
