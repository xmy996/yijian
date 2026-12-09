import { formatMetric, type InterestGap, type MetricUnit } from "./interest-metrics.ts";

export interface CompromiseOption {
  id: "reciprocal" | "midpoint" | "subsidy_check";
  title: string;
  detail: string;
  lower_value?: number;
  upper_value?: number;
  target_value?: number;
  remaining_gap?: number;
}

export interface CompromiseCase {
  id: string;
  title: string;
  source_ref: string;
}

export interface CompromiseSuggestion {
  gap: InterestGap;
  opening: string;
  host_note: string;
  question: string;
  options: CompromiseOption[];
  cases: CompromiseCase[];
  source: "llm" | "rule_fallback";
  fallback_reason: string | null;
  fingerprint: string;
  deadlock_reason: string;
}

function rounded(value: number, unit: MetricUnit): number {
  if (unit === "元" || unit === "个" || unit === "年") return Math.round(value);
  return Math.round(value * 100) / 100;
}

/** 金额差距优先；没有金额时，选择相对差距最大的指标。 */
export function selectPrimaryGap(gaps: InterestGap[]): InterestGap | null {
  const candidates = gaps.filter((gap) => gap.samples >= 2 && Number.isFinite(gap.gap) && gap.gap > 0);
  return (
    candidates.sort((a, b) => {
      if ((a.unit === "元") !== (b.unit === "元")) return a.unit === "元" ? -1 : 1;
      const aRange = Math.max(Math.abs(a.min), Math.abs(a.max), 1);
      const bRange = Math.max(Math.abs(b.min), Math.abs(b.max), 1);
      return b.gap / bRange - a.gap / aRange;
    })[0] ?? null
  );
}

export function compromiseFingerprint(gap: InterestGap): string {
  return [gap.id, gap.min, gap.max, gap.gap, gap.samples].join(":");
}

/**
 * 台阶的数学计算固定在应用层。AI 只能组织话术，不能改这些数字或替任何一方接受。
 */
export function buildCompromiseOptions(gap: InterestGap): CompromiseOption[] {
  const midpoint = rounded((gap.min + gap.max) / 2, gap.unit);
  let lower = rounded(gap.min * 1.15, gap.unit);
  let upper = rounded(gap.max * 0.8, gap.unit);
  const crossed = lower > upper;
  if (crossed) {
    lower = midpoint;
    upper = midpoint;
  }
  const remaining = rounded(Math.max(0, upper - lower), gap.unit);
  const minText = formatMetric(gap.min, gap.unit);
  const maxText = formatMetric(gap.max, gap.unit);

  return [
    {
      id: "reciprocal",
      title: "15% / 20% 双向挪一步",
      detail: crossed
        ? `按较低档上调 15%、较高档下调 20% 试算已经越过中间点，可先讨论中间值 ${formatMetric(midpoint, gap.unit)}。`
        : `较低档从 ${minText} 调到 ${formatMetric(lower, gap.unit)}（+15%），较高档从 ${maxText} 调到 ${formatMetric(upper, gap.unit)}（-20%），仍有 ${formatMetric(remaining, gap.unit)} 差距可继续谈。`,
      lower_value: lower,
      upper_value: upper,
      remaining_gap: remaining,
    },
    {
      id: "midpoint",
      title: "以中间值做一次非约束试算",
      detail: `${minText} 与 ${maxText} 的中间值是 ${formatMetric(midpoint, gap.unit)}。这只是讨论起点，不代表任何一方已经接受。`,
      target_value: midpoint,
    },
    {
      id: "subsidy_check",
      title: "先核查外部补贴，不逼现场让步",
      detail: `由居委会向街道核实老旧小区改造等渠道是否能覆盖部分 ${formatMetric(gap.gap, gap.unit)} 差距；未获批前不算已到账资金，也不预设一定符合申请条件。`,
      remaining_gap: gap.gap,
    },
  ];
}

export function buildCompromiseBody(suggestion: CompromiseSuggestion): string {
  return [
    suggestion.opening,
    ...suggestion.options.map((option, index) => `${index + 1}. ${option.title}：${option.detail}`),
    suggestion.question,
  ].join("\n");
}

export function normalizeCompromiseSuggestion(value: unknown): CompromiseSuggestion | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  if (row.kind !== "compromise_suggestion" || !row.gap || typeof row.gap !== "object") return null;
  const rawGap = row.gap as Record<string, unknown>;
  const gap: InterestGap = {
    id: String(rawGap.id ?? ""),
    label: String(rawGap.label ?? "利益指标"),
    unit: String(rawGap.unit ?? "元") as MetricUnit,
    min: Number(rawGap.min),
    max: Number(rawGap.max),
    gap: Number(rawGap.gap),
    samples: Number(rawGap.samples),
  };
  if (!gap.id || ![gap.min, gap.max, gap.gap, gap.samples].every(Number.isFinite)) return null;
  const options = Array.isArray(row.options)
    ? row.options.flatMap((item) => {
        if (!item || typeof item !== "object") return [];
        const option = item as Record<string, unknown>;
        if (!["reciprocal", "midpoint", "subsidy_check"].includes(String(option.id))) return [];
        return [{
          id: option.id as CompromiseOption["id"],
          title: String(option.title ?? "折中试算"),
          detail: String(option.detail ?? ""),
          lower_value: Number.isFinite(Number(option.lower_value)) ? Number(option.lower_value) : undefined,
          upper_value: Number.isFinite(Number(option.upper_value)) ? Number(option.upper_value) : undefined,
          target_value: Number.isFinite(Number(option.target_value)) ? Number(option.target_value) : undefined,
          remaining_gap: Number.isFinite(Number(option.remaining_gap)) ? Number(option.remaining_gap) : undefined,
        }];
      })
    : [];
  const cases = Array.isArray(row.cases)
    ? row.cases.flatMap((item) => {
        if (!item || typeof item !== "object") return [];
        const entry = item as Record<string, unknown>;
        return [{ id: String(entry.id ?? ""), title: String(entry.title ?? "参考案例"), source_ref: String(entry.source_ref ?? "") }];
      })
    : [];
  return {
    gap,
    opening: String(row.opening ?? ""),
    host_note: String(row.host_note ?? ""),
    question: String(row.question ?? "大家是否愿意选择一个继续讨论？也可以都不选。"),
    options,
    cases,
    source: row.source === "llm" ? "llm" : "rule_fallback",
    fallback_reason: typeof row.fallback_reason === "string" ? row.fallback_reason : null,
    fingerprint: String(row.fingerprint ?? ""),
    deadlock_reason: String(row.deadlock_reason ?? ""),
  };
}
