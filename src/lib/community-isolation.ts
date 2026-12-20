/**
 * 第七十阶段：社区隔离判定（纯函数，零运行时依赖，可单测）。
 * 复用 audit_logs 的 metadata.community_id 与 issue_community 映射，
 * 历史遗留（无 community_id 的老数据）只归属默认社区，不得泄漏到其它社区。
 */

export const DEFAULT_COMMUNITY_FALLBACK = "sunshine_garden";

export function explicitCommunityId(meta: unknown): string | null {
  if (!meta || typeof meta !== "object" || Array.isArray(meta)) return null;
  const value = (meta as Record<string, unknown>).community_id;
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

/**
 * 审计日志 / 消息 metadata 是否属于当前社区：
 * - 有显式 community_id：必须完全匹配；
 * - 没有显式 community_id（历史遗留）：只算默认社区，不泄漏给新建小区。
 */
export function logBelongsToCommunity(
  meta: unknown,
  communityId: string,
  defaultCommunityId: string = DEFAULT_COMMUNITY_FALLBACK
): boolean {
  const explicit = explicitCommunityId(meta);
  if (explicit) return explicit === communityId;
  return communityId === defaultCommunityId;
}

/** 议题归属：显式映射优先，缺失时固定归默认社区（与 resolveIssueCommunity 保持一致） */
export function issueCommunityOf(
  issueId: string,
  communityMap: Map<string, string>,
  defaultCommunityId: string = DEFAULT_COMMUNITY_FALLBACK
): string {
  return communityMap.get(issueId) ?? defaultCommunityId;
}

export function issueBelongsTo(
  issueId: string,
  communityMap: Map<string, string>,
  communityId: string,
  defaultCommunityId: string = DEFAULT_COMMUNITY_FALLBACK
): boolean {
  if (!issueId || !communityId) return false;
  return issueCommunityOf(issueId, communityMap, defaultCommunityId) === communityId;
}
