import type { createAdminClient } from "@/lib/supabase/admin";
import { getIssueCommunityMap, resolveIssueCommunity } from "@/lib/server/community-store";

type Admin = ReturnType<typeof createAdminClient>;

export interface CommunityIssueLite {
  id: string;
  title: string;
  template_type: string | null;
  current_stage: string;
  created_at: string;
  updated_at: string;
}

/**
 * 当前社区的议题（唯一口径：audit_logs.issue_community 映射，缺失归默认社区）。
 * communityId 为空时返回空数组，绝不返回全站议题。
 */
export async function loadCommunityIssues(
  admin: Admin,
  communityId: string | null,
  options: { limit?: number } = {}
): Promise<CommunityIssueLite[]> {
  if (!communityId) return [];
  const { data } = await admin
    .from("issues")
    .select("id, title, template_type, current_stage, created_at, updated_at")
    .order("updated_at", { ascending: false })
    .limit(options.limit ?? 600);
  const rows = (data ?? []) as CommunityIssueLite[];
  const map = await getIssueCommunityMap(
    admin,
    rows.map((row) => row.id)
  );
  return rows.filter((row) => resolveIssueCommunity(row.id, map) === communityId);
}

export async function getCommunityIssueIdSet(
  admin: Admin,
  communityId: string | null
): Promise<Set<string>> {
  const issues = await loadCommunityIssues(admin, communityId);
  return new Set(issues.map((issue) => issue.id));
}

/** 单个议题是否属于当前社区（显式归属优先，缺失归默认社区） */
export async function issueBelongsToCommunity(
  admin: Admin,
  issueId: string,
  communityId: string | null
): Promise<boolean> {
  if (!issueId || !communityId) return false;
  const map = await getIssueCommunityMap(admin, [issueId]);
  return resolveIssueCommunity(issueId, map) === communityId;
}

/** 从 issue_members 等全站关系里筛出当前社区的议题成员（按议题归属过滤） */
export async function filterScopedIssueIds(
  admin: Admin,
  issueIds: string[],
  communityId: string | null
): Promise<Set<string>> {
  if (!communityId || issueIds.length === 0) return new Set();
  const map = await getIssueCommunityMap(admin, issueIds);
  return new Set(issueIds.filter((id) => resolveIssueCommunity(id, map) === communityId));
}
