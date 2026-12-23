/**
 * 第六十二阶段：履约信用档案（纯函数 + 聚合逻辑）。
 *
 * 不做惩罚性评分：只有"兑现率"这一条指标，逾期和未完成都只记事实，
 * 不把兑现率低自动视为"诚信有问题"——社区治理里事情黄了有太多不是个人的原因。
 */

export interface LedgerCommitment {
  id: string;
  issue_id: string;
  issue_title: string;
  source_type: "consensus_item" | "task" | "condition";
  description: string;
  assignee_id?: string | null;
  assignee_label?: string | null;
  due_date?: string | null;
  closed_at?: string | null;
  status: "pending" | "in_progress" | "done" | "cancelled" | "overdue";
  evidence_count: number;
  days_overdue: number;
}

export interface FidelitySnapshot {
  user_id: string;
  total: number;
  done: number;
  cancelled: number;
  overdue: number;
  pending: number;
  on_time_rate: number; // 兑现率 = done / (total - cancelled)
  overdue_rate: number; // 逾期率 = overdue / (total - cancelled)
  latest_due: string | null;
  upcoming: LedgerCommitment[];
  overdue_list: LedgerCommitment[];
  done_recent: LedgerCommitment[];
}

const DAY_MS = 24 * 3600 * 1000;

function toDate(value: unknown): Date | null {
  if (typeof value !== "string" || !value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function computeDaysOverdue(due: string | null | undefined, now: Date = new Date()): number {
  const dueDate = toDate(due);
  if (!dueDate) return 0;
  const diff = Math.floor((now.getTime() - dueDate.getTime()) / DAY_MS);
  return diff > 0 ? diff : 0;
}

function classifyStatus(row: {
  status: string;
  closed_at?: string | null;
  due_date?: string | null;
  now: Date;
}): LedgerCommitment["status"] {
  if (row.status === "done" || row.status === "completed" || row.status === "confirmed") return "done";
  if (row.status === "cancelled" || row.status === "skipped") return "cancelled";
  if (row.status === "overdue") return "overdue";
  const days = computeDaysOverdue(row.due_date, row.now);
  if (days > 0 && row.status !== "done") return "overdue";
  if (row.status === "in_progress") return "in_progress";
  return "pending";
}

export function buildLedgerCommitment(params: {
  id: string;
  issue_id: string;
  issue_title: string;
  source_type: LedgerCommitment["source_type"];
  description: string;
  assignee_id?: string | null;
  assignee_label?: string | null;
  due_date?: string | null;
  closed_at?: string | null;
  status: string;
  evidence_count?: number;
  now?: Date;
}): LedgerCommitment {
  const now = params.now ?? new Date();
  const status = classifyStatus({
    status: params.status,
    closed_at: params.closed_at,
    due_date: params.due_date,
    now,
  });
  return {
    id: params.id,
    issue_id: params.issue_id,
    issue_title: params.issue_title,
    source_type: params.source_type,
    description: params.description,
    assignee_id: params.assignee_id ?? null,
    assignee_label: params.assignee_label ?? null,
    due_date: params.due_date ?? null,
    closed_at: params.closed_at ?? null,
    status,
    evidence_count: params.evidence_count ?? 0,
    days_overdue: computeDaysOverdue(params.due_date, now),
  };
}

export function summarizeLedger(userId: string, rows: LedgerCommitment[]): FidelitySnapshot {
  const total = rows.length;
  const done = rows.filter((row) => row.status === "done").length;
  const cancelled = rows.filter((row) => row.status === "cancelled").length;
  const overdue = rows.filter((row) => row.status === "overdue").length;
  const pending = rows.filter((row) => row.status === "pending" || row.status === "in_progress").length;
  const denominator = Math.max(0, total - cancelled);
  const onTimeRate = denominator > 0 ? Math.round((done / denominator) * 100) : 0;
  const overdueRate = denominator > 0 ? Math.round((overdue / denominator) * 100) : 0;
  const upcoming = rows
    .filter((row) => row.status === "pending" || row.status === "in_progress")
    .sort((a, b) => (a.due_date ?? "").localeCompare(b.due_date ?? ""))
    .slice(0, 5);
  const overdueList = rows
    .filter((row) => row.status === "overdue")
    .sort((a, b) => b.days_overdue - a.days_overdue)
    .slice(0, 5);
  const doneRecent = rows
    .filter((row) => row.status === "done")
    .sort((a, b) => (b.closed_at ?? "").localeCompare(a.closed_at ?? ""))
    .slice(0, 5);
  const latestDue = [...upcoming, ...overdueList]
    .map((row) => row.due_date)
    .filter((value): value is string => Boolean(value))
    .sort()
    .find(Boolean) ?? null;
  return {
    user_id: userId,
    total,
    done,
    cancelled,
    overdue,
    pending,
    on_time_rate: onTimeRate,
    overdue_rate: overdueRate,
    latest_due: latestDue,
    upcoming,
    overdue_list: overdueList,
    done_recent: doneRecent,
  };
}

/** 治理台逾期督办卡的警示等级：不做惩罚，只提醒主持方 */
export function overdueLevel(daysOverdue: number): "mild" | "medium" | "urgent" {
  if (daysOverdue >= 14) return "urgent";
  if (daysOverdue >= 7) return "medium";
  return "mild";
}

export function overdueLabel(level: ReturnType<typeof overdueLevel>): string {
  switch (level) {
    case "urgent":
      return "已逾期两周以上，建议居委会介入并重新确认完成时间。";
    case "medium":
      return "已逾期一周以上，建议派一位邻居友好提醒，先了解是否有困难。";
    case "mild":
    default:
      return "刚逾期不久，可以先观察两天再跟进。";
  }
}

export const UNTITLED_ISSUE_TITLE = "未命名议题";
export const FALLBACK_ISSUE_TITLE = "本议题";

/** 议题标题归一化：空值或占位“未命名议题”视为无标题 */
export function normalizeIssueTitle(title: string | null | undefined): string {
  const value = (title ?? "").replace(/\s+/g, " ").trim();
  if (!value || value === UNTITLED_ISSUE_TITLE) return "";
  return value;
}

/** 议题最近一条消息摘要（默认 ≤20 字） */
export function issueMessageSummary(body: string | null | undefined, maxLength = 20): string {
  const value = (body ?? "").replace(/\s+/g, " ").trim();
  if (!value) return "";
  const chars = Array.from(value);
  if (chars.length <= maxLength) return value;
  return `${chars.slice(0, maxLength).join("")}…`;
}

/** 展示用议题标题：issues.title → 最近消息摘要 → “本议题” */
export function resolveIssueDisplayTitle(input: {
  title?: string | null;
  latestMessage?: string | null;
  maxSummary?: number;
}): string {
  const title = normalizeIssueTitle(input.title);
  if (title) return title;
  const summary = issueMessageSummary(input.latestMessage, input.maxSummary ?? 20);
  if (summary) return summary;
  return FALLBACK_ISSUE_TITLE;
}

/** 用催办话术：先共情再提期限，不给对方难堪；绝不引用“未命名议题” */
export function buildFidelityNudge(params: {
  issueTitle: string;
  description: string;
  daysOverdue: number;
  assigneeLabel?: string | null;
  lastContactHint?: string | null;
}): string {
  const { description, daysOverdue, assigneeLabel, lastContactHint } = params;
  const issueTitle = resolveIssueDisplayTitle({ title: params.issueTitle });
  const who = assigneeLabel ?? "相关邻居";
  const when = lastContactHint
    ? `上次联系距今约${lastContactHint}。`
    : "怕你那边忙忘了，所以群里再同步一次。";
  let urgency = "没卡着具体期限，这周能推进就好；";
  if (daysOverdue >= 14) urgency = "原定两周前该办好的，怕出安全问题，这周务必排上号。";
  else if (daysOverdue >= 7) urgency = "原定一周前该办的，这周麻烦优先处理。";
  return `@${who} 关于「${issueTitle}」里「${description}」，${urgency}${when}记得拍张现场照片发上来，大家心里就踏实了。辛苦！`;
}

/** 履约信用摘要卡的短文案 */
export function fidelitySummary(snapshot: FidelitySnapshot): string {
  if (snapshot.total === 0) return "还没有承诺事项，你的每一次确认都会出现在这里。";
  return `共 ${snapshot.total} 条承诺，兑现率 ${snapshot.on_time_rate}%，逾期 ${snapshot.overdue} 条，最近 ${snapshot.latest_due ?? "—"} 有新期限。`;
}

export type { LedgerCommitment as Commitment };
