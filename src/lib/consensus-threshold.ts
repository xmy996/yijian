export type EvaluationValue = "acceptable" | "discussable" | "unacceptable";

export interface ConsensusInput {
  evaluations: EvaluationValue[];
  /** 相关方总数（含尚未评价的人），作为分母 */
  relatedPartyCount: number;
  /** 默认 0.7，可由议题设置调整 */
  threshold: number;
}

export interface ConsensusResult {
  reached: boolean;
  /** 可接受或可进一步讨论的比例 */
  acceptableRate: number;
  acceptableOrDiscussable: number;
  unacceptableCount: number;
  reason: string;
}

/**
 * 共识阈值判定（应用层，不由 AI 判定）。
 * 规则：相关方中 ≥ threshold 表示 acceptable 或 discussable，且无人表示 unacceptable。
 */
export function evaluateConsensus({ evaluations, relatedPartyCount, threshold }: ConsensusInput): ConsensusResult {
  const acceptableOrDiscussable = evaluations.filter(
    (value) => value === "acceptable" || value === "discussable"
  ).length;
  const unacceptableCount = evaluations.filter((value) => value === "unacceptable").length;

  if (relatedPartyCount <= 0) {
    return {
      reached: false,
      acceptableRate: 0,
      acceptableOrDiscussable,
      unacceptableCount,
      reason: "没有相关方参与评价，无法判定共识",
    };
  }

  const acceptableRate = acceptableOrDiscussable / relatedPartyCount;

  if (unacceptableCount > 0) {
    return {
      reached: false,
      acceptableRate,
      acceptableOrDiscussable,
      unacceptableCount,
      reason: "存在相关方表示绝对不可接受，未达共识",
    };
  }

  if (acceptableRate >= threshold) {
    return {
      reached: true,
      acceptableRate,
      acceptableOrDiscussable,
      unacceptableCount,
      reason: `可接受比例 ${(acceptableRate * 100).toFixed(1)}% 达到阈值 ${(threshold * 100).toFixed(0)}%`,
    };
  }

  return {
    reached: false,
    acceptableRate,
    acceptableOrDiscussable,
    unacceptableCount,
    reason: `可接受比例 ${(acceptableRate * 100).toFixed(1)}% 未达到阈值 ${(threshold * 100).toFixed(0)}%`,
  };
}
