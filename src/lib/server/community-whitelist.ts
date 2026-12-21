import type { createAdminClient } from "@/lib/supabase/admin";
import {
  WHITELIST_ATTEMPT_ACTION,
  WHITELIST_ATTEMPT_WINDOW_MS,
  WHITELIST_ENTRY_ACTION,
  WHITELIST_SETTINGS_ACTION,
  normalizeInviteCode,
  normalizeWhitelistBuilding,
  normalizeWhitelistName,
  normalizeWhitelistPhoneTail,
  normalizeWhitelistRoom,
  whitelistRoleToProfileRole,
  type WhitelistEntryInput,
} from "@/lib/whitelist";

type Admin = ReturnType<typeof createAdminClient>;

export async function loadWhitelistEntries(admin: Admin, communityId?: string | null): Promise<WhitelistEntryInput[]> {
  const { data } = await admin
    .from("audit_logs")
    .select("metadata, created_at")
    .eq("action", WHITELIST_ENTRY_ACTION)
    .order("created_at", { ascending: false })
    .limit(1200);
  const entries: WhitelistEntryInput[] = [];
  for (const row of data ?? []) {
    const meta = (row.metadata ?? {}) as Record<string, unknown>;
    if (meta.active === false) continue;
    const cid = typeof meta.community_id === "string" ? meta.community_id : "";
    if (!cid) continue;
    if (communityId && cid !== communityId) continue;
    const name = normalizeWhitelistName(meta.name);
    if (!name) continue;
    entries.push({
      community_id: cid,
      name,
      building: normalizeWhitelistBuilding(meta.building),
      room: normalizeWhitelistRoom(meta.room),
      phone_tail: normalizeWhitelistPhoneTail(meta.phone_tail),
      role: whitelistRoleToProfileRole(meta.role),
      invite_code: normalizeInviteCode(meta.invite_code),
    });
  }
  return entries;
}

/** 白名单自动通过开关：最新一条设置生效，默认开启（导入名单后可直接快速加入）。 */
export async function isWhitelistAutoApproveEnabled(admin: Admin, communityId: string): Promise<boolean> {
  const { data } = await admin
    .from("audit_logs")
    .select("metadata")
    .eq("action", WHITELIST_SETTINGS_ACTION)
    .order("created_at", { ascending: false })
    .limit(50);
  for (const row of data ?? []) {
    const meta = (row.metadata ?? {}) as Record<string, unknown>;
    if (meta.community_id !== communityId) continue;
    return meta.auto_approve !== false;
  }
  return true;
}

export async function setWhitelistAutoApprove(admin: Admin, actorId: string, communityId: string, autoApprove: boolean) {
  await admin.from("audit_logs").insert({
    actor_id: actorId,
    action: WHITELIST_SETTINGS_ACTION,
    target_type: "community",
    target_id: null,
    metadata: { community_id: communityId, auto_approve: autoApprove },
  });
}

export async function countRecentWhitelistAttempts(admin: Admin, userId: string): Promise<number> {
  const since = new Date(Date.now() - WHITELIST_ATTEMPT_WINDOW_MS).toISOString();
  const { data } = await admin
    .from("audit_logs")
    .select("id")
    .eq("actor_id", userId)
    .eq("action", WHITELIST_ATTEMPT_ACTION)
    .gte("created_at", since)
    .limit(20);
  return (data ?? []).length;
}

export async function logWhitelistAttempt(
  admin: Admin,
  userId: string,
  input: { matched: boolean; success: boolean; communityId?: string | null; reason?: string }
) {
  await admin.from("audit_logs").insert({
    actor_id: userId,
    action: WHITELIST_ATTEMPT_ACTION,
    target_type: "profile",
    target_id: userId,
    metadata: {
      matched: input.matched,
      success: input.success,
      community_id: input.communityId ?? null,
      reason: input.reason ?? "claim",
    },
  });
}
