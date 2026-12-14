/**
 * 第五十九阶段：产权状态与表决权边界。
 * 产品底线：租户不是“不能说话”，而是“说话被完整记录、但不计入票数”。
 * 这里只做纯规则判定，任何 AI 都不能改动谁是业主、谁有表决权。
 */

export type OwnershipStatus = "owner" | "tenant" | "family";

export type VotingRight = "full" | "voice_only";

export interface OwnershipOption {
  value: OwnershipStatus;
  label: string;
  note: string;
}

export const OWNERSHIP_OPTIONS: OwnershipOption[] = [
  { value: "owner", label: "业主", note: "拥有完整表决权" },
  { value: "tenant", label: "租户", note: "可表达诉求，不计入表决票数" },
  { value: "family", label: "家属", note: "与业主同住，可代为表决" },
];

export const DEFAULT_OWNERSHIP: OwnershipStatus = "owner";

export const TENANT_VOICE_LABEL = "表达诉求（无表决权）";
export const OWNER_VOTE_LABEL = "投票";

export function normalizeOwnership(value: unknown): OwnershipStatus | null {
  return value === "owner" || value === "tenant" || value === "family" ? value : null;
}

export function ownershipLabel(value: OwnershipStatus | string | null | undefined): string {
  const found = OWNERSHIP_OPTIONS.find((item) => item.value === value);
  return found?.label ?? "未设置";
}

/** 未设置时按业主处理，避免历史用户被突然剥夺表决权；只有显式选择租户才降为诉求通道 */
export function effectiveOwnership(value: OwnershipStatus | null | undefined): OwnershipStatus {
  return value ?? DEFAULT_OWNERSHIP;
}

export function votingRightOf(value: OwnershipStatus | null | undefined): VotingRight {
  return effectiveOwnership(value) === "tenant" ? "voice_only" : "full";
}

export function canVoteInBallot(value: OwnershipStatus | null | undefined): boolean {
  return votingRightOf(value) === "full";
}

/** 租户诉求气泡里的一句话：只陈述诉求，不冒充表决结果 */
export function buildTenantDemandText(option: string, demand?: string | null): string {
  const cleanOption = (option ?? "").trim();
  const cleanDemand = (demand ?? "").replace(/\s+/g, " ").trim().slice(0, 200);
  const head = cleanOption ? `租户心声：倾向「${cleanOption}」` : "租户心声";
  return cleanDemand ? `${head}。补充诉求：${cleanDemand}` : head;
}

export interface TenantDemandRecord {
  id: string;
  option: string | null;
  demand: string | null;
  anonymous: boolean;
  at: string;
}

export function normalizeTenantDemandPayload(
  payload: unknown,
  fallbackBody = "",
  id = "",
  at = ""
): TenantDemandRecord | null {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return null;
  const record = payload as Record<string, unknown>;
  if (record.kind !== "tenant_demand") return null;
  const option = typeof record.option === "string" ? record.option.trim().slice(0, 80) : "";
  const demand =
    typeof record.demand === "string" && record.demand.trim()
      ? record.demand.replace(/\s+/g, " ").trim().slice(0, 200)
      : fallbackBody
        ? fallbackBody.replace(/\s+/g, " ").trim().slice(0, 200)
        : null;
  return {
    id,
    option: option || null,
    demand,
    anonymous: record.anonymous === true,
    at,
  };
}

/** 红头纪要必须写的一句：业主票数与租户诉求分开陈述，谁都不能被合并掉 */
export function tenantDemandMinutesLine(ownerVoters: number, tenantDemands: number): string {
  const owners = Math.max(0, Math.floor(ownerVoters));
  const tenants = Math.max(0, Math.floor(tenantDemands));
  return `本次表决共 ${owners} 名业主参与，同时收集到 ${tenants} 条租户诉求，已作为附件留存。`;
}

/** 租户在投票环节点击后看到的一句解释，避免“被系统针对”的误解 */
export const TENANT_VOICE_HINT =
  "你是本社区的租户：诉求会被完整记录并附在纪要后，但按现行规则不计入业主表决票数。";

export interface AnonymousStance {
  stance: "support" | "oppose" | "neutral";
  note: string | null;
}

export const ANONYMOUS_STANCE_LABELS: Record<AnonymousStance["stance"], string> = {
  support: "支持",
  oppose: "反对",
  neutral: "无所谓",
};

export function normalizeAnonymousStance(value: unknown): AnonymousStance | null {
  if (value !== "support" && value !== "oppose" && value !== "neutral") return null;
  return { stance: value, note: null };
}

export function normalizeAnonymousNote(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const clean = value.replace(/\s+/g, " ").trim().slice(0, 120);
  return clean || null;
}

export function anonymousStanceBody(stance: AnonymousStance["stance"], note: string | null): string {
  const label = ANONYMOUS_STANCE_LABELS[stance];
  return note ? `${label}：${note}` : label;
}

/** 匿名气泡的署名：只用楼栋，不带姓名、不带账号 */
export function anonymousDisplayName(building: string): string {
  return `${building || "社区"} · 匿名邻居`;
}
