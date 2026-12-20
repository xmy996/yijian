import type { createAdminClient } from "@/lib/supabase/admin";
import {
  COMMUNITY_JOIN_REQUEST_ACTION,
  COMMUNITY_JOINED_ACTION,
  COMMUNITY_LEFT_ACTION,
  communityRoleLabel,
  resolveCommunityMembership,
  type CommunityMembershipStatus,
  type MembershipEventLike,
} from "@/lib/community-membership";
import { getOwnershipMap } from "@/lib/server/ownership-store";
import { USER_BUILDING_ACTION } from "@/lib/server/grid-store";
import type { OwnershipStatus } from "@/lib/ownership";
import { DEFAULT_COMMUNITY_ID } from "@/lib/community";
import { getIssueCommunityMap, resolveIssueCommunity } from "@/lib/server/community-store";
import { logBelongsToCommunity } from "@/lib/community-isolation";

type Admin = ReturnType<typeof createAdminClient>;

const MEMBERSHIP_ACTIONS = [
  COMMUNITY_JOINED_ACTION,
  COMMUNITY_JOIN_REQUEST_ACTION,
  COMMUNITY_LEFT_ACTION,
];

export interface CommunityMemberRow {
  id: string;
  display_name: string;
  role: string;
  role_label: string;
  building: string;
  ownership: OwnershipStatus | null;
  is_official: boolean;
  joined_at: string | null;
}

export interface PendingJoinRequest {
  user_id: string;
  display_name: string;
  building: string;
  created_at: string;
}

export interface CommunityJoinState {
  status: CommunityMembershipStatus;
  member_count: number;
  pending_requests: PendingJoinRequest[];
}

/**
 * 老用户兼容足迹：只有“在本社区发过群消息 / 在本社区加入过议题 / 显式加入事件”才算已加入。
 * 第七十阶段修复：不再把别的小区的群消息或议题成员关系算作本社区成员。
 */
async function hasLegacyFootprint(admin: Admin, userId: string, communityId: string): Promise<boolean> {
  const [{ data: logs }, { data: memberRows }] = await Promise.all([
    admin
      .from("audit_logs")
      .select("metadata")
      .eq("actor_id", userId)
      .in("action", [
        // 第六十九阶段：选小区/绑楼栋/微信极速进入都不再等于已加入；
        // 只有真正发过群消息、加入过议题（演示老用户）或显式加入事件才兼容为已加入。
        "community_group_message",
        COMMUNITY_JOINED_ACTION,
      ])
      .limit(200),
    admin.from("issue_members").select("issue_id").eq("user_id", userId).limit(200),
  ]);
  if ((logs ?? []).some((row) => logBelongsToCommunity(row.metadata, communityId, DEFAULT_COMMUNITY_ID))) {
    return true;
  }
  const issueIds = [...new Set((memberRows ?? []).map((row) => row.issue_id as string))];
  if (issueIds.length === 0) return false;
  const map = await getIssueCommunityMap(admin, issueIds);
  return issueIds.some((id) => resolveIssueCommunity(id, map) === communityId);
}

async function membershipEventsForUser(
  admin: Admin,
  userId: string,
  communityId: string
): Promise<MembershipEventLike[]> {
  const { data } = await admin
    .from("audit_logs")
    .select("action, metadata, created_at")
    .eq("actor_id", userId)
    .in("action", MEMBERSHIP_ACTIONS)
    .order("created_at", { ascending: false })
    .limit(80);
  return ((data ?? []) as Array<{ action: string; metadata: unknown; created_at: string }>)
    .filter((row) => {
      const meta = (row.metadata ?? {}) as Record<string, unknown>;
      return meta.community_id === communityId;
    })
    .map((row) => ({ action: row.action, metadata: row.metadata, created_at: row.created_at }));
}

export async function getCommunityMembership(
  admin: Admin,
  userId: string,
  communityId: string
): Promise<CommunityMembershipStatus> {
  const events = await membershipEventsForUser(admin, userId, communityId);
  if (events.length > 0) return resolveCommunityMembership(events, false);
  return resolveCommunityMembership([], await hasLegacyFootprint(admin, userId, communityId));
}

/** 新用户注册/选择小区/微信极速进入后自动成为大群成员 */
export async function ensureAutoJoined(
  admin: Admin,
  userId: string,
  communityId: string,
  source: string
): Promise<CommunityMembershipStatus> {
  const current = await getCommunityMembership(admin, userId, communityId);
  if (current === "joined") return "joined";
  await admin.from("audit_logs").insert({
    actor_id: userId,
    action: COMMUNITY_JOINED_ACTION,
    target_type: "community",
    // audit_logs.target_id 是 uuid，社区 ID 放在 metadata 里
    target_id: null,
    metadata: { community_id: communityId, source },
  });
  return "joined";
}

export async function applyCommunityJoin(
  admin: Admin,
  userId: string,
  communityId: string
): Promise<CommunityMembershipStatus> {
  const current = await getCommunityMembership(admin, userId, communityId);
  if (current !== "none") return current;
  await admin.from("audit_logs").insert({
    actor_id: userId,
    action: COMMUNITY_JOIN_REQUEST_ACTION,
    target_type: "community",
    target_id: null,
    metadata: { community_id: communityId, status: "pending" },
  });
  return "pending";
}

/** 主持人审批：不新增表，写一条带 status 的申请事件，最新事件生效 */
export async function reviewCommunityJoin(
  admin: Admin,
  reviewerId: string,
  communityId: string,
  targetUserId: string,
  decision: "approve" | "reject"
): Promise<CommunityMembershipStatus> {
  await admin.from("audit_logs").insert({
    actor_id: targetUserId,
    action: COMMUNITY_JOIN_REQUEST_ACTION,
    target_type: "community",
    target_id: null,
    metadata: {
      community_id: communityId,
      status: decision === "approve" ? "approved" : "rejected",
      reviewed_by: reviewerId,
      reviewed_at: new Date().toISOString(),
    },
  });
  return decision === "approve" ? "joined" : "none";
}

interface ProfileLite {
  id: string;
  display_name: string | null;
  role: string | null;
  created_at: string | null;
}

/** 社区已加入成员（含真实角色：主持人/物业/普通居民/租户），不返回未加入者 */
export async function listCommunityMembers(
  admin: Admin,
  communityId: string
): Promise<CommunityMemberRow[]> {
  const [{ data: profiles }, { data: membershipLogs }, { data: footprintLogs }, { data: memberRows }, { data: buildingLogs }] =
    await Promise.all([
      admin.from("profiles").select("id, display_name, role, created_at").order("created_at", { ascending: false }).limit(400),
      admin
        .from("audit_logs")
        .select("actor_id, action, metadata, created_at")
        .in("action", MEMBERSHIP_ACTIONS)
        .order("created_at", { ascending: false })
        .limit(1200),
      admin
        .from("audit_logs")
        .select("actor_id, metadata")
        .in("action", ["community_group_message", COMMUNITY_JOINED_ACTION])
        .limit(3000),
      admin.from("issue_members").select("user_id, issue_id").limit(4000),
      admin
        .from("audit_logs")
        .select("actor_id, metadata, created_at")
        .eq("action", USER_BUILDING_ACTION)
        .order("created_at", { ascending: false })
        .limit(1000),
    ]);

  const eventByUser = new Map<string, MembershipEventLike[]>();
  for (const row of membershipLogs ?? []) {
    const meta = (row.metadata ?? {}) as Record<string, unknown>;
    if (meta.community_id !== communityId) continue;
    const actorId = row.actor_id as string | null;
    if (!actorId) continue;
    const list = eventByUser.get(actorId) ?? [];
    list.push({
      action: row.action as string,
      metadata: row.metadata,
      created_at: row.created_at as string,
    });
    eventByUser.set(actorId, list);
  }
  const footprint = new Set<string>();
  for (const row of footprintLogs ?? []) {
    // 只认本社区的群消息/加入足迹；历史无 community_id 的记录只算默认社区
    if (typeof row.actor_id !== "string") continue;
    if (logBelongsToCommunity(row.metadata, communityId, DEFAULT_COMMUNITY_ID)) footprint.add(row.actor_id);
  }
  const memberIssueIds = [...new Set((memberRows ?? []).map((row) => row.issue_id as string))];
  const memberIssueCommunity = await getIssueCommunityMap(admin, memberIssueIds);
  const scopedMemberIssueIds = new Set(
    memberIssueIds.filter((id) => resolveIssueCommunity(id, memberIssueCommunity) === communityId)
  );
  for (const row of memberRows ?? []) {
    if (typeof row.user_id !== "string") continue;
    if (scopedMemberIssueIds.has(row.issue_id as string)) footprint.add(row.user_id);
  }
  const buildingByUser = new Map<string, string>();
  for (const row of buildingLogs ?? []) {
    const actorId = row.actor_id as string | null;
    if (!actorId || buildingByUser.has(actorId)) continue;
    const meta = (row.metadata ?? {}) as Record<string, unknown>;
    if (typeof meta.building === "string" && meta.building) buildingByUser.set(actorId, meta.building);
  }

  const joinedProfiles = ((profiles ?? []) as ProfileLite[]).filter((profile) => {
    const events = eventByUser.get(profile.id) ?? [];
    const status = resolveCommunityMembership(events, footprint.has(profile.id));
    return status === "joined";
  });
  const ownershipMap = await getOwnershipMap(
    admin,
    joinedProfiles.map((profile) => profile.id)
  );

  return joinedProfiles
    .map((profile) => {
      const role = profile.role ?? "resident";
      const ownership = ownershipMap.get(profile.id) ?? null;
      const official = role === "admin" || role === "facilitator";
      return {
        id: profile.id,
        display_name: profile.display_name ?? "居民",
        role,
        role_label: communityRoleLabel(role, ownership),
        building: buildingByUser.get(profile.id) ?? "",
        ownership,
        is_official: official,
        joined_at: profile.created_at,
      };
    })
    .sort((a, b) => {
      if (a.is_official !== b.is_official) return a.is_official ? -1 : 1;
      return a.display_name.localeCompare(b.display_name, "zh-CN");
    });
}

export async function getPendingJoinRequests(
  admin: Admin,
  communityId: string
): Promise<PendingJoinRequest[]> {
  const { data: rows } = await admin
    .from("audit_logs")
    .select("actor_id, metadata, created_at")
    .eq("action", COMMUNITY_JOIN_REQUEST_ACTION)
    .order("created_at", { ascending: false })
    .limit(400);
  const latestByUser = new Map<string, { status: string; created_at: string }>();
  for (const row of rows ?? []) {
    const meta = (row.metadata ?? {}) as Record<string, unknown>;
    if (meta.community_id !== communityId) continue;
    const actorId = row.actor_id as string | null;
    if (!actorId || latestByUser.has(actorId)) continue;
    latestByUser.set(actorId, {
      status: typeof meta.status === "string" ? meta.status : "pending",
      created_at: row.created_at as string,
    });
  }
  const pendingIds = Array.from(latestByUser.entries())
    .filter(([, value]) => value.status === "pending")
    .map(([userId]) => userId);
  if (pendingIds.length === 0) return [];

  const [{ data: profiles }, { data: buildingLogs }] = await Promise.all([
    admin.from("profiles").select("id, display_name").in("id", pendingIds),
    admin
      .from("audit_logs")
      .select("actor_id, metadata, created_at")
      .eq("action", USER_BUILDING_ACTION)
      .in("actor_id", pendingIds)
      .order("created_at", { ascending: false })
      .limit(200),
  ]);
  const nameMap = new Map((profiles ?? []).map((row) => [row.id as string, (row.display_name as string | null) ?? "邻居"]));
  const buildingMap = new Map<string, string>();
  for (const row of buildingLogs ?? []) {
    const actorId = row.actor_id as string | null;
    if (!actorId || buildingMap.has(actorId)) continue;
    const meta = (row.metadata ?? {}) as Record<string, unknown>;
    if (typeof meta.building === "string" && meta.building) buildingMap.set(actorId, meta.building);
  }
  return pendingIds.map((userId) => ({
    user_id: userId,
    display_name: nameMap.get(userId) ?? "邻居",
    building: buildingMap.get(userId) ?? "",
    created_at: latestByUser.get(userId)?.created_at ?? "",
  }));
}

export async function getCommunityJoinState(
  admin: Admin,
  userId: string,
  communityId: string
): Promise<CommunityJoinState> {
  const [status, members] = await Promise.all([
    getCommunityMembership(admin, userId, communityId),
    listCommunityMembers(admin, communityId),
  ]);
  return { status, member_count: members.length, pending_requests: [] };
}
