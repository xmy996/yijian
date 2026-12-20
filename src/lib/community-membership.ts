/**
 * 第六十八阶段：社区大群加入机制（纯函数，可单测）。
 * 不新增表：成员状态由 audit_logs 里按时间排序的成员事件决定：
 * - community_joined / approved → 已加入
 * - community_join_request(status=pending) → 待审批
 * - community_left / rejected → 未加入
 * 老用户没有任何事件时，以“是否有社区足迹”兼容为已加入。
 */
import type { OwnershipStatus } from "./ownership";

export const COMMUNITY_JOINED_ACTION = "community_joined";
export const COMMUNITY_JOIN_REQUEST_ACTION = "community_join_request";
export const COMMUNITY_LEFT_ACTION = "community_left";

export type CommunityMembershipStatus = "joined" | "pending" | "none";

export interface MembershipEventLike {
  action: string;
  metadata?: unknown;
  created_at?: string | null;
}

function metaOf(event: MembershipEventLike): Record<string, unknown> {
  return event.metadata && typeof event.metadata === "object"
    ? (event.metadata as Record<string, unknown>)
    : {};
}

export function resolveCommunityMembership(
  events: MembershipEventLike[],
  hasLegacyFootprint = false
): CommunityMembershipStatus {
  if (events.length === 0) return hasLegacyFootprint ? "joined" : "none";
  const sorted = events.slice().sort((a, b) => {
    const timeA = a.created_at ? new Date(a.created_at).getTime() : 0;
    const timeB = b.created_at ? new Date(b.created_at).getTime() : 0;
    return timeB - timeA;
  });
  for (const event of sorted) {
    if (event.action === COMMUNITY_JOINED_ACTION) return "joined";
    if (event.action === COMMUNITY_LEFT_ACTION) return "none";
    if (event.action === COMMUNITY_JOIN_REQUEST_ACTION) {
      const status = metaOf(event).status;
      if (status === "pending") return "pending";
      if (status === "approved") return "joined";
      if (status === "rejected") return "none";
    }
  }
  return hasLegacyFootprint ? "joined" : "none";
}

/** 社区群里的真实角色标签：主持人 / 物业 / 普通居民 / 租户 */
export function communityRoleLabel(
  role: string | null | undefined,
  ownership?: OwnershipStatus | null
): string {
  if (role === "admin") return "主持人";
  if (role === "facilitator") return "物业";
  if (ownership === "tenant") return "租户";
  return "普通居民";
}
