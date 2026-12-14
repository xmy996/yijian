import type { createAdminClient } from "@/lib/supabase/admin";
import { getUserBuilding, USER_BUILDING_ACTION } from "@/lib/server/grid-store";

type Admin = ReturnType<typeof createAdminClient>;

export const WISH_MATCH_ACTION = "micro_wish_match";
export const WISH_HELPED_ACTION = "micro_wish_helped";
export const WISH_HELPED_NOTICE = "micro_wish_helped_notice";

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

/**
 * 微心愿撮合：同楼栋 + 近 30 天活跃 + 非长者模式。
 * 只写站内私信信号（不含求助者原文之外的隐私），不替邻居答应，也不公开配对名单。
 */
export async function matchNeighborsForWish(
  admin: Admin,
  input: {
    communityId: string;
    authorId: string;
    authorName: string;
    postId: string;
    postTitle: string;
    postBody: string;
  }
): Promise<Array<{ id: string; name: string }>> {
  const building = await getUserBuilding(admin, input.authorId);
  if (!building) return [];

  const { data: buildingRows } = await admin
    .from("audit_logs")
    .select("actor_id, metadata, created_at")
    .eq("action", USER_BUILDING_ACTION)
    .order("created_at", { ascending: false })
    .limit(800);

  const latest = new Map<string, string>();
  for (const row of buildingRows ?? []) {
    const actor = row.actor_id as string | null;
    if (!actor || latest.has(actor)) continue;
    const value = record(row.metadata).building;
    if (typeof value === "string") latest.set(actor, value);
  }
  const candidateIds = [...latest.entries()]
    .filter(([actor, value]) => actor !== input.authorId && value === building)
    .map(([actor]) => actor)
    .slice(0, 40);
  if (candidateIds.length === 0) return [];

  const since = new Date(Date.now() - 30 * 86400000).toISOString();
  const [{ data: profiles }, { data: activeRows }] = await Promise.all([
    admin.from("profiles").select("id, display_name, age_mode").in("id", candidateIds),
    admin
      .from("room_messages")
      .select("sender_id")
      .in("sender_id", candidateIds)
      .gte("created_at", since)
      .limit(1000),
  ]);

  const activity = new Map<string, number>();
  for (const row of activeRows ?? []) {
    const sender = row.sender_id as string | null;
    if (sender) activity.set(sender, (activity.get(sender) ?? 0) + 1);
  }

  const neighbors = (profiles ?? [])
    .filter((profile) => (profile.age_mode as string | null) !== "senior")
    .map((profile) => ({
      id: profile.id as string,
      name: (profile.display_name as string) ?? "邻居",
      score: activity.get(profile.id as string) ?? 0,
    }))
    .sort((a, b) => b.score - a.score)
    .slice(0, 3);

  if (neighbors.length === 0) return [];

  await admin.from("audit_logs").insert(
    neighbors.map((neighbor) => ({
      actor_id: input.authorId,
      action: WISH_MATCH_ACTION,
      target_type: "profile",
      target_id: neighbor.id,
      metadata: {
        community_id: input.communityId,
        post_id: input.postId,
        post_title: input.postTitle,
        post_body: input.postBody.slice(0, 120),
        author_id: input.authorId,
        author_name: input.authorName,
        building,
        href: "/community#mutual-aid",
      },
    }))
  );

  return neighbors.map((neighbor) => ({ id: neighbor.id, name: neighbor.name }));
}
