import type { createAdminClient } from "@/lib/supabase/admin";
import {
  normalizeDelegationScope,
  type DelegationRecord,
  type DelegationScope,
} from "@/lib/delegation";

type Admin = ReturnType<typeof createAdminClient>;

/**
 * 委托投票的持久化：不新增表，复用 audit_logs。
 * 每次委托/撤销都写一条 action=vote_delegation，metadata 含 delegator_id / delegate_id / scope / status；
 * 每个委托人以其最新一条记录为准（与禁言状态同一套回放思路）。
 */
export const DELEGATION_ACTION = "vote_delegation";

function toRecord(row: {
  metadata: unknown;
  created_at?: string | null;
}): DelegationRecord | null {
  const metadata = (row.metadata ?? {}) as Record<string, unknown>;
  const delegatorId = metadata.delegator_id;
  const delegateId = metadata.delegate_id;
  if (typeof delegatorId !== "string" || typeof delegateId !== "string") return null;
  return {
    delegator_id: delegatorId,
    delegate_id: delegateId,
    scope: normalizeDelegationScope(metadata.scope),
    status: metadata.status === "revoked" ? "revoked" : "active",
    created_at: (row.created_at as string | null) ?? undefined,
  };
}

/** 按时间正序读取，返回每个委托人的最新一条记录 */
export async function getLatestDelegationRecords(
  admin: Admin,
  issueId: string
): Promise<DelegationRecord[]> {
  const { data } = await admin
    .from("audit_logs")
    .select("metadata, created_at")
    .eq("action", DELEGATION_ACTION)
    .eq("target_type", "issue")
    .eq("target_id", issueId)
    .order("created_at", { ascending: true });
  const latest = new Map<string, DelegationRecord>();
  for (const row of data ?? []) {
    const record = toRecord(row);
    if (record) latest.set(record.delegator_id, record);
  }
  return [...latest.values()];
}

export async function setDelegation(
  admin: Admin,
  input: {
    issueId: string;
    actorId: string;
    delegatorId: string;
    delegateId: string;
    scope: DelegationScope;
  }
): Promise<DelegationRecord> {
  const { error } = await admin.from("audit_logs").insert({
    actor_id: input.actorId,
    action: DELEGATION_ACTION,
    target_type: "issue",
    target_id: input.issueId,
    metadata: {
      delegator_id: input.delegatorId,
      delegate_id: input.delegateId,
      scope: input.scope,
      status: "active",
    },
  });
  if (error) throw error;
  return {
    delegator_id: input.delegatorId,
    delegate_id: input.delegateId,
    scope: input.scope,
    status: "active",
  };
}

export async function revokeDelegation(
  admin: Admin,
  input: { issueId: string; actorId: string; delegatorId: string; delegateId: string; scope: DelegationScope }
) {
  const { error } = await admin.from("audit_logs").insert({
    actor_id: input.actorId,
    action: DELEGATION_ACTION,
    target_type: "issue",
    target_id: input.issueId,
    metadata: {
      delegator_id: input.delegatorId,
      delegate_id: input.delegateId,
      scope: input.scope,
      status: "revoked",
    },
  });
  if (error) throw error;
}
