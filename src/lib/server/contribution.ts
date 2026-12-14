import type { createAdminClient } from "@/lib/supabase/admin";

type Admin = ReturnType<typeof createAdminClient>;

export interface ContributionStats {
  initiated: number;
  votes: number;
  adopted_cards: number;
  warmth: number;
  points: number;
}

/**
 * 社区贡献值的唯一计算入口：只统计真实发生的行为，不虚构名额或排名。
 * - 发起议题 +5
 * - 发布立场卡 +5
 * - 立场被写进达阈值方案包 +10
 * - 参与盲评 / 快速表态 +2
 *
 * 「我的」页与积分商城共用，避免两处算法漂移。
 */
export async function computeContribution(admin: Admin, userId: string): Promise<ContributionStats> {
  const [
    { count: initiatedCount },
    { data: evaluationRows },
    { data: stanceRows },
    { data: myCards },
    { data: thresholdRows },
    { data: helpedRows },
  ] = await Promise.all([
    admin.from("issues").select("id", { count: "exact", head: true }).eq("created_by", userId),
    admin.from("bundle_evaluations").select("id").eq("user_id", userId),
    admin
      .from("room_messages")
      .select("payload")
      .eq("sender_id", userId)
      .eq("message_type", "position_card")
      .limit(2000),
    admin.from("position_cards").select("id").eq("user_id", userId).eq("status", "published"),
    admin
      .from("audit_logs")
      .select("target_id, metadata")
      .eq("action", "consensus_threshold_checked")
      .eq("target_type", "proposal_bundle")
      .limit(2000),
    admin
      .from("audit_logs")
      .select("id, actor_id, metadata")
      .eq("action", "micro_wish_helped")
      .eq("target_type", "community_post")
      .limit(500),
  ]);

  const quickStanceCount = (stanceRows ?? []).filter(
    (row) => (row.payload as Record<string, unknown> | null)?.quick_stance === true
  ).length;
  const votes = (evaluationRows?.length ?? 0) + quickStanceCount;

  const adoptedBundleIds = (thresholdRows ?? [])
    .filter((row) => ((row.metadata ?? {}) as Record<string, unknown>).applied === true)
    .map((row) => row.target_id as string);
  const ownedCardIds = new Set((myCards ?? []).map((row) => row.id as string));
  const { data: adoptedBundles } = adoptedBundleIds.length
    ? await admin.from("proposal_bundles").select("id, satisfies").in("id", adoptedBundleIds)
    : { data: [] as Array<{ id: string; satisfies: unknown }> };
  const adoptedCardIds = new Set<string>();
  for (const bundle of adoptedBundles ?? []) {
    const satisfies = Array.isArray(bundle.satisfies) ? bundle.satisfies : [];
    for (const raw of satisfies) {
      const cardId = (raw as Record<string, unknown> | null)?.card_id;
      if (typeof cardId === "string" && ownedCardIds.has(cardId)) adoptedCardIds.add(cardId);
    }
  }

  const initiated = initiatedCount ?? 0;
  const adoptedCards = adoptedCardIds.size;
  const helpedGiven = (helpedRows ?? []).filter((row) => (row.actor_id as string | null) === userId).length;
  const helpedReceived = (helpedRows ?? []).filter(
    (row) => ((row.metadata ?? {}) as Record<string, unknown>).author_id === userId
  ).length;
  const warmth = helpedGiven + helpedReceived;
  const points =
    initiated * 5 +
    (myCards?.length ?? 0) * 5 +
    adoptedCards * 10 +
    votes * 2 +
    helpedGiven * 5 +
    helpedReceived * 3;

  return { initiated, votes, adopted_cards: adoptedCards, warmth, points };
}
