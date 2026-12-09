/**
 * 第三十二阶段：多议题资源冲突检测（纯函数，可单测）。
 *
 * 居委会最怕「两个议题打架」：同一笔维修基金被两个议题同时花，或同一块场地被两个议题同时占。
 * 这里只做确定性比对，不做裁判性判断——是否仍要创建由用户确认。
 */

export interface ConflictOngoingIssue {
  id: string;
  title: string;
  description?: string | null;
  template_type?: string | null;
  current_stage?: string | null;
  budget?: number | null;
}

export interface ConflictDraft {
  title: string;
  description?: string | null;
  budget?: number | null;
}

export interface ConflictItem {
  issue_id: string;
  title: string;
  reasons: string[];
}

export interface ConflictResult {
  conflicts: ConflictItem[];
  budget_exceeded: boolean;
  /** 预算池级总体提示：与具体议题无关时也能说明超支原因 */
  pool_warning: string | null;
  pool_total: number | null;
  allocated: number;
  new_budget: number;
}

/** 场地 / 空间关键词：命中即认为两个议题可能在争同一块地方（label 用于给居民看懂） */
const LOCATION_KEYWORDS: Array<{ match: string; label: string }> = [
  { match: "电梯", label: "电梯井/电梯位" },
  { match: "车位", label: "车位" },
  { match: "停车", label: "停车场地" },
  { match: "电动车棚", label: "电动车棚用地" },
  { match: "电瓶车", label: "电动车棚用地" },
  { match: "充电", label: "充电设施用地" },
  { match: "大门", label: "小区大门/出入口" },
  { match: "出入口", label: "小区大门/出入口" },
  { match: "门禁", label: "出入口门禁" },
  { match: "广场", label: "中心广场" },
  { match: "绿地", label: "公共绿地" },
  { match: "花园", label: "公共绿地" },
  { match: "篮球场", label: "运动场地" },
  { match: "健身", label: "健身场地" },
  { match: "儿童", label: "儿童活动场地" },
  { match: "步道", label: "公共步道" },
  { match: "围墙", label: "围墙/边界" },
  { match: "泵房", label: "泵房/设备间" },
  { match: "配电", label: "配电/设备间" },
  { match: "垃圾", label: "垃圾投放点用地" },
  { match: "快递", label: "快递柜/驿站用地" },
  { match: "外立面", label: "楼栋外立面" },
  { match: "外墙", label: "楼栋外立面" },
  { match: "屋顶", label: "屋面/屋顶" },
  { match: "消防", label: "消防通道/设施" },
];

const CLOSED_STAGES = new Set(["CLOSED"]);

function toNumber(value: unknown): number {
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

/** 从文本中提取命中的场地标签（去重，保持出现顺序） */
export function extractLocationTags(text: string | null | undefined): string[] {
  const haystack = (text ?? "").toLowerCase();
  const tags: string[] = [];
  const seen = new Set<string>();
  for (const { match, label } of LOCATION_KEYWORDS) {
    if (haystack.includes(match) && !seen.has(label)) {
      seen.add(label);
      tags.push(label);
    }
  }
  return tags;
}

/** 只保留仍在进行中的议题（已结案的不再占用资源） */
export function filterOngoing(issues: ConflictOngoingIssue[]): ConflictOngoingIssue[] {
  return issues.filter((issue) => issue.current_stage && !CLOSED_STAGES.has(issue.current_stage));
}

export function detectConflicts(
  draft: ConflictDraft,
  ongoing: ConflictOngoingIssue[],
  poolTotal?: number | null
): ConflictResult {
  const newBudget = toNumber(draft.budget);
  const newTags = extractLocationTags(`${draft.title ?? ""} ${draft.description ?? ""}`);
  const active = filterOngoing(ongoing);
  const allocated = active.reduce((sum, issue) => sum + toNumber(issue.budget), 0);
  const poolTotalNum = poolTotal == null ? null : toNumber(poolTotal);
  const budgetExceeded =
    poolTotalNum != null && poolTotalNum > 0 && allocated + newBudget > poolTotalNum;

  const conflicts: ConflictItem[] = [];
  // 预算超支是「池级」问题：总体提示放在 pool_warning，议题级理由只挂在真正占用预算的在议议题上（最多 3 个，避免刷屏）
  const budgetHolders = active
    .filter((issue) => toNumber(issue.budget) > 0)
    .sort((a, b) => toNumber(b.budget) - toNumber(a.budget))
    .slice(0, 3);
  const budgetHolderIds = new Set(budgetHolders.map((issue) => issue.id));

  for (const issue of active) {
    const reasons: string[] = [];
    const theirs = toNumber(issue.budget);

    if (budgetExceeded && newBudget > 0 && theirs > 0 && budgetHolderIds.has(issue.id)) {
      reasons.push(`争同一笔公共预算：【${issue.title}】已占用 ${theirs} 元公共预算`);
    }

    const theirTags = extractLocationTags(`${issue.title} ${issue.description ?? ""}`);
    const overlap = newTags.filter((tag) => theirTags.includes(tag));
    if (overlap.length > 0) {
      reasons.push(`可能占用同一空间：本议题与【${issue.title}】都涉及「${overlap.join("、")}」`);
    }

    if (reasons.length > 0) {
      conflicts.push({ issue_id: issue.id, title: issue.title, reasons });
    }
  }

  const poolWarning = budgetExceeded
    ? `本议题预算 ${newBudget} 元，在议议题已占用 ${allocated} 元，合计 ${allocated + newBudget} 元超出本社区公共预算额度 ${poolTotalNum} 元，建议先与相关议题协调预算分配。`
    : null;

  return {
    conflicts,
    budget_exceeded: budgetExceeded,
    pool_warning: poolWarning,
    pool_total: poolTotalNum,
    allocated,
    new_budget: newBudget,
  };
}
