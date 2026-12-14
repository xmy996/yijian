/**
 * 第五十五阶段：积分商城（微心愿）纯函数层。
 *
 * 积分只来自真实贡献（由 /api/me 的贡献值计算），兑换与核销记录复用 audit_logs，
 * 不新增表。余额 = 累计贡献值 − 未取消的兑换消耗；取消兑换自动退回。
 */

export type RedemptionStatus = "pending" | "verified" | "cancelled";

export interface RewardItem {
  id: string;
  title: string;
  cost: number;
  stock: number;
  description: string;
  active: boolean;
  created_at: string;
}

export interface RedemptionRecord {
  id: string;
  reward_id: string;
  reward_title: string;
  cost: number;
  code: string;
  status: RedemptionStatus;
  created_at: string;
  verified_at: string | null;
  user_id: string;
  user_name: string;
}

export const REWARD_TITLE_MAX = 40;
export const REWARD_DESCRIPTION_MAX = 120;
export const REWARD_COST_MAX = 100000;
export const REWARD_STOCK_MAX = 9999;
export const MAX_REWARDS = 20;

export type RewardValidation =
  | { ok: true; value: { title: string; cost: number; stock: number; description: string } }
  | { ok: false; errors: string[] };

export function validateRewardInput(raw: unknown): RewardValidation {
  const value = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const errors: string[] = [];
  const title = typeof value.title === "string" ? value.title.trim() : "";
  if (!title) errors.push("奖品名称不能为空");
  if (title.length > REWARD_TITLE_MAX) errors.push(`奖品名称不超过 ${REWARD_TITLE_MAX} 字`);

  const cost = Number(value.cost);
  if (!Number.isFinite(cost) || !Number.isInteger(cost) || cost <= 0 || cost > REWARD_COST_MAX) {
    errors.push(`所需积分需为 1–${REWARD_COST_MAX} 的整数`);
  }

  const stock = Number(value.stock ?? 0);
  if (!Number.isFinite(stock) || !Number.isInteger(stock) || stock < 0 || stock > REWARD_STOCK_MAX) {
    errors.push(`库存需为 0–${REWARD_STOCK_MAX} 的整数`);
  }

  const description = typeof value.description === "string" ? value.description.trim() : "";
  if (description.length > REWARD_DESCRIPTION_MAX) errors.push(`奖品说明不超过 ${REWARD_DESCRIPTION_MAX} 字`);

  if (errors.length > 0) return { ok: false, errors };
  return {
    ok: true,
    value: {
      title,
      cost: Math.round(cost),
      stock: Math.round(stock),
      description,
    },
  };
}

/** 余额：累计贡献值只扣减仍有效的兑换（pending / verified），已取消的自动退回。 */
export function computePointsBalance(points: number, records: Array<{ cost: number; status: RedemptionStatus }>): number {
  const spent = records
    .filter((record) => record.status !== "cancelled")
    .reduce((sum, record) => sum + Math.max(0, Number(record.cost) || 0), 0);
  return Math.max(0, Math.round(points) - spent);
}

/** 库存：创建时库存减去未取消的兑换数量。 */
export function remainingStock(
  stock: number,
  redemptions: Array<{ reward_id: string; status: RedemptionStatus }>,
  rewardId: string
): number {
  const used = redemptions.filter(
    (record) => record.reward_id === rewardId && record.status !== "cancelled"
  ).length;
  return Math.max(0, Math.round(stock) - used);
}

export function redemptionCodeIsValid(code: string): boolean {
  return /^YJ[0-9A-Z]{6}$/.test(code.trim().toUpperCase());
}

export function formatCost(cost: number): string {
  return `${Math.max(0, Math.round(cost))} 积分`;
}

export function statusLabel(status: RedemptionStatus): string {
  if (status === "verified") return "已核销";
  if (status === "cancelled") return "已取消 · 积分已退回";
  return "待核销";
}
