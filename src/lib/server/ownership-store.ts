import type { createAdminClient } from "@/lib/supabase/admin";
import { normalizeOwnership, type OwnershipStatus } from "@/lib/ownership";

type Admin = ReturnType<typeof createAdminClient>;

/**
 * 不新增表/列：产权状态复用 audit_logs，与楼栋绑定同一套做法。
 * - action=user_ownership，metadata.ownership ∈ owner / tenant / family
 * - 每个用户以最新一条为准
 */
export const USER_OWNERSHIP_ACTION = "user_ownership";

export async function getUserOwnership(
  admin: Admin,
  userId: string
): Promise<OwnershipStatus | null> {
  const { data } = await admin
    .from("audit_logs")
    .select("metadata")
    .eq("action", USER_OWNERSHIP_ACTION)
    .eq("actor_id", userId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  const metadata = (data?.metadata ?? {}) as Record<string, unknown>;
  return normalizeOwnership(metadata.ownership);
}

export async function setUserOwnership(
  admin: Admin,
  userId: string,
  ownership: OwnershipStatus
): Promise<void> {
  const { error } = await admin.from("audit_logs").insert({
    actor_id: userId,
    action: USER_OWNERSHIP_ACTION,
    target_type: "profile",
    target_id: userId,
    metadata: { ownership },
  });
  if (error) throw error;
}

/** 批量取最新产权状态，用于表决计票与大屏参与结构分析 */
export async function getOwnershipMap(
  admin: Admin,
  userIds: string[]
): Promise<Map<string, OwnershipStatus>> {
  const map = new Map<string, OwnershipStatus>();
  const ids = [...new Set(userIds.filter(Boolean))];
  if (ids.length === 0) return map;
  const { data } = await admin
    .from("audit_logs")
    .select("actor_id, metadata, created_at")
    .eq("action", USER_OWNERSHIP_ACTION)
    .in("actor_id", ids)
    .order("created_at", { ascending: true });
  for (const row of data ?? []) {
    const ownership = normalizeOwnership((row.metadata as Record<string, unknown> | null)?.ownership);
    if (ownership) map.set(row.actor_id as string, ownership);
  }
  return map;
}
