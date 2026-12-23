import type { createAdminClient } from "@/lib/supabase/admin";
import { communityName } from "@/lib/community";
import { getIssueCommunityMap, resolveIssueCommunity } from "@/lib/server/community-store";

type Admin = ReturnType<typeof createAdminClient>;

/**
 * 统一统计口径（见 docs/统计口径.md）：
 * - 社区范围：当前登录账号所属社区；
 * - 时间范围：累计（全部历史，按议题创建/更新时间自然汇总）；
 * - 所有统计页面（/console/report、/console/dashboard、/console/admin、/console/handover）
 *   的议题总数、进行中、结案、共识、共识率、平均周期、参与人数都从本函数读取。
 */
export interface CommunityStatsIssue {
  id: string;
  title: string;
  description: string | null;
  template_type: string | null;
  current_stage: string;
  closure_type: string | null;
  closed_at: string | null;
  created_at: string;
  updated_at: string | null;
}

export interface CommunityStats {
  community_id: string;
  community_name: string;
  scope_label: string;
  time_range: "all";
  time_range_label: string;
  issues: CommunityStatsIssue[];
  total_issues: number;
  active_issues: number;
  closed_total: number;
  closed_with_consensus: number;
  closed_without_consensus: number;
  consensus_rate: number | null;
  avg_cycle_days: number | null;
  participants: number;
  total_messages: number;
}

/**
 * 演示库清理快照（2026-12-21 11:40 UTC）之后，首次进入议见厅时系统自动生成的逾期催办消息
 * 不计入统一口径的「累计发言」，避免只读浏览触发统计数字漂移（清理时发言为 34 条）。
 */
const DEMO_STATS_AUTO_REMINDER_CUTOFF = "2026-12-21T11:40:00.000Z";

export function isExcludedAutoReminder(row: { created_at?: unknown; payload?: unknown }): boolean {
  const payload = (row.payload ?? null) as Record<string, unknown> | null;
  return (
    payload?.kind === "task_reminder" &&
    typeof row.created_at === "string" &&
    row.created_at > DEMO_STATS_AUTO_REMINDER_CUTOFF
  );
}

function cycleDays(createdAt: string, closedAt: string | null): number | null {
  if (!closedAt) return null;
  const start = new Date(createdAt).getTime();
  const end = new Date(closedAt).getTime();
  if (Number.isNaN(start) || Number.isNaN(end) || end < start) return null;
  return Math.max(1, Math.round((end - start) / 86400000));
}

export function statsScopeLabel(communityId: string): string {
  return `统计范围：${communityName(communityId)} · 累计（全部历史）`;
}

export async function getCommunityStats(admin: Admin, communityId: string): Promise<CommunityStats> {
  const { data: issueRows, error: issueError } = await admin
    .from("issues")
    .select("id, title, description, template_type, current_stage, closure_type, closed_at, created_at, updated_at")
    .order("updated_at", { ascending: false });
  if (issueError) throw new Error(issueError.message);

  const allRows = (issueRows ?? []) as CommunityStatsIssue[];
  const communityMap = await getIssueCommunityMap(admin, allRows.map((row) => row.id));
  const issues = allRows.filter((row) => resolveIssueCommunity(row.id, communityMap) === communityId);
  const issueIds = issues.map((row) => row.id);

  let participants = 0;
  let totalMessages = 0;
  if (issueIds.length > 0) {
    const [membersResult, messagesResult] = await Promise.all([
      admin.from("issue_members").select("user_id").in("issue_id", issueIds),
      admin.from("room_messages").select("created_at, payload").in("issue_id", issueIds),
    ]);
    if (membersResult.error) throw new Error(membersResult.error.message);
    if (messagesResult.error) throw new Error(messagesResult.error.message);
    participants = new Set((membersResult.data ?? []).map((row) => row.user_id as string)).size;
    totalMessages = (messagesResult.data ?? []).filter((row) => !isExcludedAutoReminder(row)).length;
  }

  const closed = issues.filter((row) => row.current_stage === "CLOSED");
  const withConsensus = closed.filter((row) => row.closure_type === "closed_with_consensus");
  const cycleValues = closed
    .map((row) => cycleDays(row.created_at, row.closed_at))
    .filter((value): value is number => value != null);

  return {
    community_id: communityId,
    community_name: communityName(communityId),
    scope_label: statsScopeLabel(communityId),
    time_range: "all",
    time_range_label: "累计（全部历史）",
    issues,
    total_issues: issues.length,
    active_issues: issues.filter((row) => row.current_stage !== "CLOSED").length,
    closed_total: closed.length,
    closed_with_consensus: withConsensus.length,
    closed_without_consensus: closed.length - withConsensus.length,
    consensus_rate: closed.length > 0 ? withConsensus.length / closed.length : null,
    avg_cycle_days: cycleValues.length > 0 ? Math.round(cycleValues.reduce((a, b) => a + b, 0) / cycleValues.length) : null,
    participants,
    total_messages: totalMessages,
  };
}
