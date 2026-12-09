import type { createAdminClient } from "@/lib/supabase/admin";
import { avatarFromSeed, normalizeAvatar, type AvatarConfig } from "@/lib/avatar";

type Admin = ReturnType<typeof createAdminClient>;

/**
 * 批量读取用户头像：最新一条 action=avatar_updated 的记录生效。
 * 没有设置过的用户用 user id 生成稳定的默认头像，前端不需要再兜底。
 */
export async function loadAvatarMap(
  admin: Admin,
  userIds: Array<string | null | undefined>
): Promise<Record<string, AvatarConfig>> {
  const unique = [...new Set(userIds.filter((id): id is string => typeof id === "string" && id.length > 0))];
  const map: Record<string, AvatarConfig> = {};
  if (unique.length === 0) return map;

  const { data } = await admin
    .from("audit_logs")
    .select("target_id, metadata, created_at")
    .eq("action", "avatar_updated")
    .in("target_id", unique)
    .order("created_at", { ascending: false });

  const seen = new Set<string>();
  for (const row of data ?? []) {
    const id = row.target_id as string;
    if (seen.has(id)) continue;
    seen.add(id);
    map[id] = normalizeAvatar(row.metadata);
  }

  for (const id of unique) {
    if (!map[id]) map[id] = avatarFromSeed(id);
  }
  return map;
}

export async function loadUserAvatar(admin: Admin, userId: string): Promise<AvatarConfig> {
  const map = await loadAvatarMap(admin, [userId]);
  return map[userId] ?? avatarFromSeed(userId);
}
