export interface CommunityPool {
  community_id: string;
  year: number;
  total: number;
  updated_at: string | null;
}

export interface PoolIssue {
  id: string;
  title: string;
  current_stage: string;
  closure_type: string | null;
  budget: number;
}

export interface PoolUsage {
  total: number;
  spent: number;
  reserved: number;
  available: number;
  usage_ratio: number;
  issues_with_budget: number;
}

/**
 * 资源池占用口径（全部来自真实议题与预算记录）：
 * - spent：已结案且有共识的议题预算（视为已支出）
 * - reserved：进行中议题的预算上限（视为已预留）
 * - available：总额 - 已支出 - 已预留（不小于 0）
 */
export function computePoolUsage(total: number, issues: PoolIssue[]): PoolUsage {
  let spent = 0;
  let reserved = 0;
  let withBudget = 0;
  for (const issue of issues) {
    if (!issue.budget || issue.budget <= 0) continue;
    withBudget += 1;
    if (issue.current_stage === "CLOSED") {
      if (issue.closure_type === "closed_with_consensus") spent += issue.budget;
    } else {
      reserved += issue.budget;
    }
  }
  const safeTotal = Number.isFinite(total) && total > 0 ? total : 0;
  const available = Math.max(0, safeTotal - spent - reserved);
  const usage_ratio = safeTotal > 0 ? Math.min(1, (spent + reserved) / safeTotal) : 0;
  return {
    total: safeTotal,
    spent,
    reserved,
    available,
    usage_ratio,
    issues_with_budget: withBudget,
  };
}

/**
 * 方案包预算估算：以议题预算上限为基准，按“方案覆盖了多少条可接受条件”等比折算。
 * 全面方案（覆盖全部条件）按 FULL_SCOPE_FACTOR 估算成本，因此会真实地出现“超出预算”的情况，
 * 让居民在提条件时看到钱的约束，而不是被 AI 隐瞒。
 */
export const FULL_SCOPE_COST_FACTOR = 1.35;

export interface BudgetEstimate {
  amount: number | null;
  cap: number | null;
  over_budget: boolean;
  satisfied: number;
  total: number;
}

export function estimateBundleBudget(
  cap: number | null,
  satisfiesCount: number,
  totalConditions: number
): BudgetEstimate {
  if (!cap || cap <= 0 || totalConditions <= 0) {
    return { amount: null, cap: cap && cap > 0 ? cap : null, over_budget: false, satisfied: satisfiesCount, total: totalConditions };
  }
  const coverage = Math.max(0, Math.min(1, satisfiesCount / totalConditions));
  const amount = Math.round(cap * FULL_SCOPE_COST_FACTOR * coverage);
  return {
    amount,
    cap,
    over_budget: amount > cap,
    satisfied: satisfiesCount,
    total: totalConditions,
  };
}
