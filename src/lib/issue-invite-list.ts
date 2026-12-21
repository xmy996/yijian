/**
 * 第七十三阶段：邀请邻居列表的纯逻辑（便于单测，不依赖数据库）。
 * 可邀请 = 当前社区已通过审批的成员 − 已在议题群的成员 − 已发送待确认邀请的人。
 */

export const UNBOUND_BUILDING = "__unbound__";

export interface InviteMemberLike {
  id: string;
}

export interface InviteCandidateLike extends InviteMemberLike {
  building: string;
  role_label: string;
}

export interface InviteFilter {
  building: string;
  roleLabel: string;
}

export function pickInviteCandidates<T extends InviteMemberLike>(
  communityMembers: T[],
  options: {
    currentMemberIds: Iterable<string>;
    pendingInviteeIds?: Iterable<string>;
    excludeUserId?: string | null;
  }
): T[] {
  const current = new Set(options.currentMemberIds);
  const pending = new Set(options.pendingInviteeIds ?? []);
  const exclude = options.excludeUserId ?? null;
  return communityMembers.filter((member) => {
    if (exclude && member.id === exclude) return false;
    if (current.has(member.id)) return false;
    if (pending.has(member.id)) return false;
    return true;
  });
}

export function inviteBuildingOptions(candidates: InviteCandidateLike[]): string[] {
  const set = new Set<string>();
  for (const item of candidates) {
    const value = item.building.trim() || UNBOUND_BUILDING;
    set.add(value);
  }
  return Array.from(set).sort((a, b) => {
    if (a === UNBOUND_BUILDING && b !== UNBOUND_BUILDING) return 1;
    if (b === UNBOUND_BUILDING && a !== UNBOUND_BUILDING) return -1;
    return a.localeCompare(b, "zh-CN");
  });
}

export function inviteRoleOptions(candidates: InviteCandidateLike[]): string[] {
  const set = new Set<string>();
  for (const item of candidates) set.add(item.role_label.trim() || "普通居民");
  return Array.from(set).sort((a, b) => a.localeCompare(b, "zh-CN"));
}

export function filterInviteCandidates<T extends InviteCandidateLike>(
  candidates: T[],
  filter: InviteFilter
): T[] {
  const building = filter.building.trim();
  const roleLabel = filter.roleLabel.trim();
  return candidates.filter((item) => {
    if (building) {
      const itemBuilding = item.building.trim() || UNBOUND_BUILDING;
      if (itemBuilding !== building) return false;
    }
    if (roleLabel) {
      const itemRole = item.role_label.trim() || "普通居民";
      if (itemRole !== roleLabel) return false;
    }
    return true;
  });
}

export function inviteEmptyMessage(input: {
  totalCandidates: number;
  filteredCount: number;
  hasFilters: boolean;
  pendingCount?: number;
}): string | null {
  if (input.filteredCount > 0) return null;
  if (input.hasFilters) {
    return "筛选条件下暂时没有符合的邻居，试试清除筛选";
  }
  if (input.totalCandidates === 0) {
    const pending = input.pendingCount ?? 0;
    return pending > 0
      ? "当前社区成员都已在本议题群中，已发出的邀请正在等对方确认"
      : "当前社区成员都已在本议题群中";
  }
  return "筛选条件下暂时没有符合的邻居，试试清除筛选";
}

export function acceptedInviteMemberIds(
  sent: Array<{ to_id: string }>,
  currentMemberIds: Iterable<string>
): string[] {
  const current = new Set(currentMemberIds);
  return Array.from(new Set(sent.map((item) => item.to_id).filter((id) => current.has(id))));
}
