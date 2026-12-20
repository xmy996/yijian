/**
 * 第六十一阶段：街道办穿透监管（纯函数，可单测）。
 *
 * 上级只读：看得到宏观数据、红线预警、紧急归档与合规摘要，
 * 不能替居民发言、不能投票，只对「先处置后补流程」做线上备案确认。
 */

export const STREET_TOKEN_TTL_HOURS = 72;

export interface StreetGrant {
  token: string;
  community_id: string;
  created_at: string;
  expires_at: string;
  note: string;
}

export function streetExpiry(createdAt: string | Date, ttlHours: number = STREET_TOKEN_TTL_HOURS): string {
  const base = createdAt instanceof Date ? createdAt.getTime() : new Date(createdAt).getTime();
  return new Date(base + ttlHours * 3600 * 1000).toISOString();
}

export function isStreetTokenActive(
  createdAt: string | Date,
  now: number = Date.now(),
  ttlHours: number = STREET_TOKEN_TTL_HOURS
): boolean {
  const base = createdAt instanceof Date ? createdAt.getTime() : new Date(createdAt).getTime();
  if (!Number.isFinite(base)) return false;
  return base + ttlHours * 3600 * 1000 > now;
}

export interface StreetIssueRow {
  id: string;
  title: string;
  current_stage?: string | null;
  closure_type?: string | null;
  closed_at?: string | null;
}

export interface StreetRedlineRow {
  issue_id: string;
  issue_title: string;
  codes: string[];
  at: string;
}

export interface StreetEmergencyRow {
  issue_id: string;
  issue_title: string;
  at: string;
  agrees: number;
  required: number;
  filed: boolean;
  filed_at: string | null;
}

export interface StreetStats {
  total_issues: number;
  active_issues: number;
  closed_this_month: number;
  consensus_rate: number;
  redline_blocks: number;
  emergency_archived: number;
  filings_confirmed: number;
  stage_buckets: Array<{ stage: string; count: number }>;
}

const STAGE_LABELS: Record<string, string> = {
  DRAFT: "发起",
  FRAMING: "梳理分歧",
  POSITIONING: "立场表达",
  HYBRIDIZING: "方案杂交",
  CONSOLIDATING: "共识固化",
  PAUSED: "暂停",
  PAUSED_REPORT: "阶段报告",
  CLOSED: "已结案",
};

export function streetStats(
  issues: StreetIssueRow[],
  redlines: StreetRedlineRow[],
  emergencies: StreetEmergencyRow[],
  now: Date = new Date()
): StreetStats {
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
  const closed = issues.filter((issue) => issue.current_stage === "CLOSED");
  const closedThisMonth = closed.filter(
    (issue) => issue.closed_at && new Date(issue.closed_at).getTime() >= monthStart
  );
  const consensus = closedThisMonth.filter((issue) => issue.closure_type === "closed_with_consensus").length;
  const buckets = new Map<string, number>();
  for (const issue of issues) {
    const stage = issue.current_stage ?? "DRAFT";
    buckets.set(stage, (buckets.get(stage) ?? 0) + 1);
  }
  return {
    total_issues: issues.length,
    active_issues: issues.filter((issue) => issue.current_stage !== "CLOSED").length,
    closed_this_month: closedThisMonth.length,
    consensus_rate:
      closedThisMonth.length > 0 ? Math.round((consensus / closedThisMonth.length) * 100) : 0,
    redline_blocks: redlines.length,
    emergency_archived: emergencies.length,
    filings_confirmed: emergencies.filter((item) => item.filed).length,
    stage_buckets: [...buckets.entries()]
      .map(([stage, count]) => ({ stage: STAGE_LABELS[stage] ?? stage, count }))
      .sort((a, b) => b.count - a.count),
  };
}

/** 只有已归档的紧急议题可以备案：没走完“先处置”就没有可补的流程 */
export function canConfirmFiling(emergency: Pick<StreetEmergencyRow, "filed"> | null): boolean {
  return Boolean(emergency && !emergency.filed);
}

export function streetFilingNote(issueTitle: string): string {
  return `街道办已对「${issueTitle}」的紧急处置完成线上备案，后续程序由社区补齐并接受监督。`;
}
