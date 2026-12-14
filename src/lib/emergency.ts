/**
 * 第六十阶段：极端危机响应（救火模式）。
 * 30% 是“启动应急预案”的应用层阈值，不是 AI 判断；AI 不宣布危机结束，也不替代业主复核。
 */

export const EMERGENCY_THRESHOLD = 0.3;

export type EmergencyAction = "agree" | "review";

export function normalizeEmergencyAction(value: unknown): EmergencyAction | null {
  return value === "agree" || value === "review" ? value : null;
}

/** 需要多少名业主同意才能归档：至少 1 人，向上取整 */
export function emergencyRequired(ownerCount: number): number {
  if (!Number.isFinite(ownerCount) || ownerCount <= 0) return 0;
  return Math.max(1, Math.ceil(ownerCount * EMERGENCY_THRESHOLD));
}

export interface EmergencyTally {
  agrees: number;
  reviews: number;
  ownerCount: number;
}

export interface EmergencyVerdict {
  required: number;
  ratio: number;
  shouldArchive: boolean;
  reviewBlocked: boolean;
}

/** 复核请求超过 30% 时，不自动归档，转人工复核；这是对“先干活”的唯一刹车 */
export function evaluateEmergency(tally: EmergencyTally, archived = false): EmergencyVerdict {
  const ownerCount = Math.max(0, Math.floor(tally.ownerCount));
  const agrees = Math.max(0, Math.floor(tally.agrees));
  const reviews = Math.max(0, Math.floor(tally.reviews));
  const required = emergencyRequired(ownerCount);
  const ratio = ownerCount > 0 ? agrees / ownerCount : 0;
  const reviewRatio = ownerCount > 0 ? reviews / ownerCount : 0;
  const reviewBlocked = ownerCount > 0 && reviewRatio >= EMERGENCY_THRESHOLD;
  return {
    required,
    ratio,
    shouldArchive: !archived && ownerCount > 0 && !reviewBlocked && agrees >= required,
    reviewBlocked,
  };
}

export function emergencyTitle(title: string, building?: string | null): string {
  const place = building ? `${building}` : "";
  return `🚨 紧急：${place}${place ? " " : ""}${title}`;
}

export function emergencyNotice(title: string, building?: string | null): string {
  return `${emergencyTitle(title, building)}，需立即动用维修基金 / 紧急处置。请业主在议见厅选择【紧急同意】或【要求复核】。`;
}

export function emergencyReasonText(reason: string | null | undefined): string {
  const clean = (reason ?? "").replace(/\s+/g, " ").trim().slice(0, 160);
  return clean || "突发公共安全风险，按应急预案先行处置，事后补齐议事程序。";
}
