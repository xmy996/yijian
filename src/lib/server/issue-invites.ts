import type { createAdminClient } from "@/lib/supabase/admin";
import { isManagementRole } from "@/lib/roles";
import { resolveDisplayName } from "@/lib/privacy";
import { getIssueCommunityMap, resolveIssueCommunity } from "@/lib/server/community-store";
import { getCommunityMembership, listCommunityMembers } from "@/lib/server/community-membership";
import { pickInviteCandidates } from "@/lib/issue-invite-list";

type Admin = ReturnType<typeof createAdminClient>;

export const ISSUE_INVITE_ACTION = "issue_invite";
export const ISSUE_INVITE_RESPONSE_ACTION = "issue_invite_response";

export interface IssueInviteCandidate {
  id: string;
  display_name: string;
  building: string;
  role: string;
  role_label: string;
}

export interface IssueInviteItem {
  id: string;
  issue_id: string;
  issue_title: string;
  from_id: string;
  from_name: string;
  to_id: string;
  to_name: string;
  created_at: string;
}

export interface IssueInviteMember {
  id: string;
  display_name: string;
}

interface InviteLog {
  id: string;
  actor_id: string | null;
  target_id: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
}

function asText(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

async function loadIssueTitles(admin: Admin, issueIds: string[]): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  if (issueIds.length === 0) return map;
  const { data } = await admin.from("issues").select("id, title").in("id", issueIds);
  for (const row of data ?? []) {
    map.set(row.id as string, (row.title as string | null) ?? "议题");
  }
  return map;
}

async function loadResponses(admin: Admin, userId: string): Promise<Set<string>> {
  const { data } = await admin
    .from("audit_logs")
    .select("metadata")
    .eq("action", ISSUE_INVITE_RESPONSE_ACTION)
    .eq("actor_id", userId)
    .order("created_at", { ascending: false })
    .limit(300);
  const set = new Set<string>();
  for (const row of data ?? []) {
    const meta = (row.metadata ?? {}) as Record<string, unknown>;
    const inviteId = asText(meta.invite_id);
    if (inviteId) set.add(inviteId);
  }
  return set;
}

async function issueMemberSet(admin: Admin, issueId: string): Promise<Set<string>> {
  const { data } = await admin.from("issue_members").select("user_id").eq("issue_id", issueId);
  return new Set((data ?? []).map((row) => row.user_id as string));
}

export async function canManageIssueInvites(admin: Admin, issueId: string, userId: string): Promise<boolean> {
  const [{ data: issue }, { data: profile }] = await Promise.all([
    admin.from("issues").select("created_by").eq("id", issueId).maybeSingle(),
    admin.from("profiles").select("role").eq("id", userId).maybeSingle(),
  ]);
  if (issue?.created_by === userId) return true;
  return isManagementRole(profile?.role as string | undefined);
}

export async function resolveIssueCommunityId(admin: Admin, issueId: string): Promise<string> {
  const map = await getIssueCommunityMap(admin, [issueId]);
  return resolveIssueCommunity(issueId, map);
}

export async function getIssueInviteOverview(admin: Admin, issueId: string, userId: string) {
  const allowed = await canManageIssueInvites(admin, issueId, userId);
  const { data: issue } = await admin.from("issues").select("id, title").eq("id", issueId).maybeSingle();
  if (!issue) return null;
  if (!allowed) {
    return {
      can_invite: false,
      issue: { id: issue.id as string, title: (issue.title as string) ?? "议题" },
      candidates: [],
      sent: [],
      members: [],
    };
  }
  const communityId = await resolveIssueCommunityId(admin, issueId);
  const [communityMembers, currentMembers, { data: inviteLogs }, { data: allResponses }] = await Promise.all([
    listCommunityMembers(admin, communityId),
    issueMemberSet(admin, issueId),
    admin
      .from("audit_logs")
      .select("id, actor_id, target_id, metadata, created_at")
      .eq("action", ISSUE_INVITE_ACTION)
      .eq("target_type", "issue")
      .eq("target_id", issueId)
      .order("created_at", { ascending: false })
      .limit(200),
    admin
      .from("audit_logs")
      .select("metadata")
      .eq("action", ISSUE_INVITE_RESPONSE_ACTION)
      .limit(1000),
  ]);
  const responded = new Set<string>();
  for (const row of allResponses ?? []) {
    const id = asText(((row.metadata ?? {}) as Record<string, unknown>).invite_id);
    if (id) responded.add(id);
  }
  const seenSent = new Set<string>();
  const sent: IssueInviteItem[] = ((inviteLogs ?? []) as InviteLog[])
    .map((log) => {
      const meta = log.metadata ?? {};
      return {
        id: log.id,
        issue_id: issueId,
        issue_title: (issue.title as string) ?? "议题",
        from_id: asText(meta.from_id) || (log.actor_id ?? ""),
        from_name: asText(meta.from_name) || "小议",
        to_id: asText(meta.to_id),
        to_name: asText(meta.to_name) || "邻居",
        created_at: log.created_at,
      };
    })
    .filter((item) => {
      if (!item.to_id) return false;
      if (responded.has(item.id)) return false;
      if (currentMembers.has(item.to_id)) return false;
      if (seenSent.has(item.to_id)) return false;
      seenSent.add(item.to_id);
      return true;
    });
  const pendingInviteeIds = new Set(sent.map((item) => item.to_id));
  const candidates: IssueInviteCandidate[] = pickInviteCandidates(communityMembers, {
    currentMemberIds: currentMembers,
    pendingInviteeIds,
    excludeUserId: userId,
  }).map((member) => ({
    id: member.id,
    display_name: member.display_name,
    building: member.building,
    role: member.role,
    role_label: member.role_label,
  }));

  const currentMemberList = Array.from(currentMembers);
  const { data: memberProfiles } =
    currentMemberList.length > 0
      ? await admin.from("profiles").select("id, display_name").in("id", currentMemberList)
      : { data: [] as Array<{ id: string; display_name: string | null }> };
  const memberNameMap = new Map(
    (memberProfiles ?? []).map((row) => [row.id as string, (row.display_name as string | null) ?? "邻居"])
  );
  const issueMembers: IssueInviteMember[] = currentMemberList
    .map((memberId) => ({ id: memberId, display_name: memberNameMap.get(memberId) ?? "邻居" }))
    .sort((a, b) => a.display_name.localeCompare(b.display_name, "zh-CN"));

  return {
    can_invite: true,
    issue: { id: issue.id as string, title: (issue.title as string) ?? "议题" },
    candidates,
    sent,
    members: issueMembers,
  };
}

export async function createIssueInvites(
  admin: Admin,
  input: { issueId: string; inviterId: string; inviterName: string; targetUserIds: string[] }
): Promise<{ ok: boolean; created: number; skipped: number; error?: string; message?: string }> {
  const allowed = await canManageIssueInvites(admin, input.issueId, input.inviterId);
  if (!allowed) return { ok: false, created: 0, skipped: 0, error: "FORBIDDEN" };
  const communityId = await resolveIssueCommunityId(admin, input.issueId);
  const targets = Array.from(new Set(input.targetUserIds.filter((id) => /^[0-9a-fA-F-]{36}$/.test(id)))).slice(0, 30);
  if (targets.length === 0) return { ok: true, created: 0, skipped: 0 };

  const [existingMembers, { data: profiles }, { data: pendingLogs }, { data: responseLogs }] = await Promise.all([
    issueMemberSet(admin, input.issueId),
    admin.from("profiles").select("id, display_name").in("id", targets),
    admin
      .from("audit_logs")
      .select("id, metadata")
      .eq("action", ISSUE_INVITE_ACTION)
      .eq("target_type", "issue")
      .eq("target_id", input.issueId)
      .limit(300),
    admin
      .from("audit_logs")
      .select("metadata")
      .eq("action", ISSUE_INVITE_RESPONSE_ACTION)
      .limit(1000),
  ]);
  const nameMap = new Map(
    (profiles ?? []).map((row) => [row.id as string, (row.display_name as string | null) ?? "邻居"])
  );
  const respondedInviteIds = new Set<string>();
  for (const row of responseLogs ?? []) {
    const inviteId = asText(((row.metadata ?? {}) as Record<string, unknown>).invite_id);
    if (inviteId) respondedInviteIds.add(inviteId);
  }
  const alreadyInvited = new Set<string>();
  for (const row of pendingLogs ?? []) {
    if (respondedInviteIds.has(row.id as string)) continue;
    const meta = (row.metadata ?? {}) as Record<string, unknown>;
    const toId = asText(meta.to_id);
    if (toId) alreadyInvited.add(toId);
  }

  const rows: Array<Record<string, unknown>> = [];
  let skipped = 0;
  for (const targetId of targets) {
    if (targetId === input.inviterId || existingMembers.has(targetId) || alreadyInvited.has(targetId)) {
      skipped += 1;
      continue;
    }
    // 只有已通过小区大群审批的成员才能被邀请进议题群
    const membership = await getCommunityMembership(admin, targetId, communityId);
    if (membership !== "joined") {
      skipped += 1;
      continue;
    }
    rows.push({
      actor_id: input.inviterId,
      action: ISSUE_INVITE_ACTION,
      target_type: "issue",
      target_id: input.issueId,
      metadata: {
        issue_id: input.issueId,
        community_id: communityId,
        from_id: input.inviterId,
        from_name: input.inviterName,
        to_id: targetId,
        to_name: nameMap.get(targetId) ?? "邻居",
        status: "pending",
      },
    });
  }
  if (rows.length === 0) return { ok: true, created: 0, skipped };
  const { error } = await admin.from("audit_logs").insert(rows);
  if (error) return { ok: false, created: 0, skipped, error: error.message };
  return { ok: true, created: rows.length, skipped };
}

export async function getIncomingInvites(admin: Admin, userId: string): Promise<IssueInviteItem[]> {
  const [{ data: logs }, responded] = await Promise.all([
    admin
      .from("audit_logs")
      .select("id, actor_id, target_id, metadata, created_at")
      .eq("action", ISSUE_INVITE_ACTION)
      .eq("target_type", "issue")
      .order("created_at", { ascending: false })
      .limit(400),
    loadResponses(admin, userId),
  ]);
  const mine = ((logs ?? []) as InviteLog[]).filter((log) => {
    const meta = (log.metadata ?? {}) as Record<string, unknown>;
    return asText(meta.to_id) === userId && !responded.has(log.id);
  });
  if (mine.length === 0) return [];
  const issueIds = Array.from(new Set(mine.map((log) => log.target_id).filter((id): id is string => Boolean(id))));
  const titles = await loadIssueTitles(admin, issueIds);
  const { data: members } = await admin
    .from("issue_members")
    .select("issue_id")
    .eq("user_id", userId)
    .in("issue_id", issueIds.length > 0 ? issueIds : ["00000000-0000-0000-0000-000000000000"]);
  const joined = new Set((members ?? []).map((row) => row.issue_id as string));
  return mine
    .filter((log) => log.target_id && !joined.has(log.target_id))
    .map((log) => {
      const meta = log.metadata ?? {};
      return {
        id: log.id,
        issue_id: log.target_id as string,
        issue_title: titles.get(log.target_id as string) ?? "议题",
        from_id: asText(meta.from_id) || (log.actor_id ?? ""),
        from_name: asText(meta.from_name) || "邻居",
        to_id: userId,
        to_name: asText(meta.to_name) || "我",
        created_at: log.created_at,
      };
    });
}

export async function respondIssueInvite(
  admin: Admin,
  input: { userId: string; displayName: string; inviteId: string; decision: "accept" | "decline" }
): Promise<{ ok: boolean; issue_id?: string; error?: string; message?: string }> {
  const { data: log } = await admin
    .from("audit_logs")
    .select("id, actor_id, target_id, metadata, created_at")
    .eq("id", input.inviteId)
    .eq("action", ISSUE_INVITE_ACTION)
    .eq("target_type", "issue")
    .maybeSingle();
  if (!log) return { ok: false, error: "INVITE_NOT_FOUND", message: "这条邀请已经不存在了。" };
  const meta = (log.metadata ?? {}) as Record<string, unknown>;
  if (asText(meta.to_id) !== input.userId) {
    return { ok: false, error: "FORBIDDEN", message: "这条邀请不是发给你的。" };
  }
  const issueId = log.target_id as string;
  const responded = await loadResponses(admin, input.userId);
  if (responded.has(input.inviteId)) {
    return { ok: false, error: "ALREADY_RESPONDED", message: "这条邀请已经处理过了。" };
  }
  if (input.decision === "accept") {
    const communityId = await resolveIssueCommunityId(admin, issueId);
    const membership = await getCommunityMembership(admin, input.userId, communityId);
    if (membership !== "joined") {
      return { ok: false, error: "COMMUNITY_JOIN_REQUIRED", message: "请先通过小区大群审批，再接受议题邀请。" };
    }
    const { error: memberError } = await admin
      .from("issue_members")
      .upsert(
        { issue_id: issueId, user_id: input.userId, stakeholder_type: "resident" },
        { onConflict: "issue_id,user_id", ignoreDuplicates: true }
      );
    if (memberError) return { ok: false, error: memberError.message, message: "加入议题失败，请稍后再试。" };
    await admin.from("room_messages").insert({
      issue_id: issueId,
      sender_id: input.userId,
      message_type: "system",
      body: `『${resolveDisplayName(input.displayName, input.userId)}』接受了邀请，加入了议题。`,
    });
  }
  await admin.from("audit_logs").insert({
    actor_id: input.userId,
    action: ISSUE_INVITE_RESPONSE_ACTION,
    target_type: "issue",
    target_id: issueId,
    metadata: {
      invite_id: input.inviteId,
      issue_id: issueId,
      decision: input.decision,
      responded_at: new Date().toISOString(),
    },
  });
  return { ok: true, issue_id: issueId };
}

// 保留给需要按议题批量读取标题的调用（避免重复查询逻辑）
export async function issueTitlesMap(admin: Admin, ids: string[]) {
  return loadIssueTitles(admin, ids);
}
