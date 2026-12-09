import type { createAdminClient } from "@/lib/supabase/admin";

type Admin = ReturnType<typeof createAdminClient>;

/**
 * 社区资源池与议题预算：为不新增表/列，复用 audit_logs 保存（与社区名片同一模式）。
 * - 社区资源池：最新一条 action=community_resource_pool 且 metadata.community_id 匹配的记录
 * - 议题预算上限：最新一条 action=issue_budget 且 target_id=议题 的记录
 */
export interface PoolRecord {
  total: number;
  year: number;
  updated_at: string | null;
}

export async function getCommunityPool(admin: Admin, communityId: string): Promise<PoolRecord> {
  const { data } = await admin
    .from("audit_logs")
    .select("metadata, created_at")
    .eq("action", "community_resource_pool")
    .order("created_at", { ascending: false })
    .limit(30);
  for (const row of data ?? []) {
    const metadata = (row.metadata ?? {}) as Record<string, unknown>;
    if (metadata.community_id !== communityId) continue;
    const total = Number(metadata.total ?? 0);
    if (!Number.isFinite(total)) continue;
    return {
      total: Math.max(0, total),
      year: Number(metadata.year ?? new Date().getFullYear()),
      updated_at: (row.created_at as string) ?? null,
    };
  }
  return { total: 0, year: new Date().getFullYear(), updated_at: null };
}

export async function setCommunityPool(
  admin: Admin,
  communityId: string,
  actorId: string,
  input: { total: number; year: number }
) {
  const { error } = await admin.from("audit_logs").insert({
    actor_id: actorId,
    action: "community_resource_pool",
    target_type: "community",
    target_id: null,
    metadata: { community_id: communityId, total: input.total, year: input.year },
  });
  if (error) throw error;
}

export async function setIssueBudget(admin: Admin, issueId: string, actorId: string, amount: number) {
  const { error } = await admin.from("audit_logs").insert({
    actor_id: actorId,
    action: "issue_budget",
    target_type: "issue",
    target_id: issueId,
    metadata: { budget: amount },
  });
  if (error) throw error;
}

/** 批量读取议题预算上限（每个议题取最新一条） */
export async function getIssueBudgets(admin: Admin, issueIds: string[]): Promise<Map<string, number>> {
  const map = new Map<string, number>();
  if (issueIds.length === 0) return map;
  const { data } = await admin
    .from("audit_logs")
    .select("target_id, metadata, created_at")
    .eq("action", "issue_budget")
    .in("target_id", issueIds)
    .order("created_at", { ascending: false });
  for (const row of data ?? []) {
    const issueId = row.target_id as string;
    if (map.has(issueId)) continue;
    const amount = Number((row.metadata as Record<string, unknown> | null)?.budget);
    if (Number.isFinite(amount) && amount > 0) map.set(issueId, amount);
  }
  return map;
}
