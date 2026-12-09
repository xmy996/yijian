/**
 * 委托投票（委托代理）的纯逻辑：
 * 真实社区的物权法场景——人不在小区、行动不便或不方便当面表态时，
 * 可以把本议题的投票/表态权委托给同议题的信任成员。
 *
 * 约束：
 * - 只能委托给本议题成员，不能委托给自己；
 * - 同一时刻一个委托人只有一条有效委托（后写覆盖先写）；
 * - 代理人只能代表“当前有效委托给他”的委托人表态；
 * - 委托可随时撤销，撤销后代理人不得再以其名义表态。
 */

export type DelegationScope = "vote" | "all";
export type DelegationStatus = "active" | "revoked";

export interface DelegationRecord {
  delegator_id: string;
  delegate_id: string;
  scope: DelegationScope;
  status: DelegationStatus;
  created_at?: string;
}

export interface DelegationMember {
  user_id: string;
  display_name: string;
  stakeholder_type?: string;
}

export function normalizeDelegationScope(value: unknown): DelegationScope {
  return value === "all" ? "all" : "vote";
}

export function delegationScopeLabel(scope: DelegationScope): string {
  return scope === "all" ? "全权代表（发言 + 表决）" : "委托投票（快速表态 / 立场卡）";
}

export type DelegationValidation =
  | { ok: true }
  | { ok: false; code: "SELF_DELEGATION" | "DELEGATE_NOT_MEMBER"; message: string };

export function validateDelegation(input: {
  delegatorId: string;
  delegateId: string;
  memberIds: string[];
}): DelegationValidation {
  const delegateId = input.delegateId.trim();
  if (!delegateId) {
    return { ok: false, code: "DELEGATE_NOT_MEMBER", message: "请选择一位本议题成员作为代理人" };
  }
  if (delegateId === input.delegatorId) {
    return { ok: false, code: "SELF_DELEGATION", message: "不能把投票权委托给自己" };
  }
  if (!input.memberIds.includes(delegateId)) {
    return { ok: false, code: "DELEGATE_NOT_MEMBER", message: "被委托人必须是本议题成员" };
  }
  return { ok: true };
}

/** 按时间顺序回放委托记录：每个委托人以最后一条记录为准 */
export function latestDelegationByDelegator(
  records: DelegationRecord[]
): Map<string, DelegationRecord> {
  const latest = new Map<string, DelegationRecord>();
  for (const record of records) {
    if (!record?.delegator_id) continue;
    latest.set(record.delegator_id, record);
  }
  return latest;
}

export function activeDelegations(records: DelegationRecord[]): DelegationRecord[] {
  return [...latestDelegationByDelegator(records).values()].filter(
    (record) => record.status === "active"
  );
}

/** 代理人是否有权代表某委托人表态 */
export function canRepresent(
  records: DelegationRecord[],
  delegatorId: string,
  delegateId: string
): boolean {
  const latest = latestDelegationByDelegator(records).get(delegatorId);
  return Boolean(
    latest && latest.status === "active" && latest.delegate_id === delegateId
  );
}

/** 列表展示文案：张三 → 李四 */
export function describeDelegation(
  record: DelegationRecord,
  names: Map<string, string>
): string {
  const delegator = names.get(record.delegator_id) ?? "居民";
  const delegate = names.get(record.delegate_id) ?? "居民";
  return `${delegator} → ${delegate} · ${delegationScopeLabel(record.scope)}`;
}
