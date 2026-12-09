export const ISSUE_STAGES = [
  "DRAFT",
  "FRAMING",
  "POSITIONING",
  "HYBRIDIZING",
  "CONSOLIDATING",
  "PAUSED",
  "PAUSED_REPORT",
  "CLOSED",
] as const;

export type IssueStage = (typeof ISSUE_STAGES)[number];

export type TransitionKind = "advance" | "pause" | "resume" | "rollback" | "close";

export type StageTransition = {
  from: IssueStage;
  to: IssueStage;
  kind: TransitionKind;
  description: string;
};

/**
 * 与数据库 public.issue_stage_transitions 一一对应。
 * 这是前端/Edge Function 的镜像，权威源仍是数据库配置表。
 */
export const STAGE_TRANSITIONS: readonly StageTransition[] = [
  { from: "DRAFT", to: "FRAMING", kind: "advance", description: "发起人确认议题塑形结果后进入 FRAMING" },
  { from: "FRAMING", to: "POSITIONING", kind: "advance", description: "分歧层次对齐且主要相关方完成初始表达" },
  { from: "FRAMING", to: "PAUSED", kind: "pause", description: "临时冻结：事实缺失或情绪升级" },
  { from: "POSITIONING", to: "HYBRIDIZING", kind: "advance", description: "主要立场结构化表达且完成至少一轮交叉质询" },
  { from: "POSITIONING", to: "PAUSED", kind: "pause", description: "临时冻结：同一分歧点连续 N 轮无新增信息" },
  { from: "POSITIONING", to: "PAUSED_REPORT", kind: "rollback", description: "生成阶段性分歧报告，等待决策" },
  { from: "HYBRIDIZING", to: "CONSOLIDATING", kind: "advance", description: "方案包达到共识阈值" },
  { from: "HYBRIDIZING", to: "PAUSED", kind: "pause", description: "临时冻结：条件交换僵持" },
  { from: "HYBRIDIZING", to: "PAUSED_REPORT", kind: "rollback", description: "方案包均未达阈值，生成阶段性分歧报告" },
  { from: "CONSOLIDATING", to: "CLOSED", kind: "close", description: "谈拢卡逐项确认（或明确无共识结案）" },
  { from: "CONSOLIDATING", to: "POSITIONING", kind: "rollback", description: "谈拢卡确认失败，退回立场阶段" },
  { from: "CONSOLIDATING", to: "PAUSED_REPORT", kind: "rollback", description: "确认失败且无继续条件，转报告等待决策" },
  { from: "PAUSED", to: "FRAMING", kind: "resume", description: "恢复冻结：仅可恢复进入 PAUSED 前的阶段" },
  { from: "PAUSED", to: "POSITIONING", kind: "resume", description: "恢复冻结：仅可恢复进入 PAUSED 前的阶段" },
  { from: "PAUSED", to: "HYBRIDIZING", kind: "resume", description: "恢复冻结：仅可恢复进入 PAUSED 前的阶段" },
  { from: "PAUSED", to: "CONSOLIDATING", kind: "resume", description: "恢复冻结：仅可恢复进入 PAUSED 前的阶段" },
  { from: "PAUSED_REPORT", to: "POSITIONING", kind: "rollback", description: "发起人或主持人决定回到立场阶段继续" },
  { from: "PAUSED_REPORT", to: "HYBRIDIZING", kind: "rollback", description: "发起人或主持人决定回到方案阶段继续" },
  { from: "PAUSED_REPORT", to: "CLOSED", kind: "close", description: "发起人或主持人决定无共识结案" },
];

export function allowedTransitions(from: IssueStage): StageTransition[] {
  return STAGE_TRANSITIONS.filter((t) => t.from === from);
}

export function findTransition(from: IssueStage, to: IssueStage): StageTransition | undefined {
  return STAGE_TRANSITIONS.find((t) => t.from === from && t.to === to);
}

export function canTransition(from: IssueStage, to: IssueStage): boolean {
  return Boolean(findTransition(from, to));
}

/** PAUSED 只能恢复到进入冻结前的阶段 */
export function canResumeTo(pausedFrom: IssueStage | null, to: IssueStage): boolean {
  return pausedFrom !== null && pausedFrom === to;
}

export const CLOSURE_TYPES = ["closed_with_consensus", "closed_without_consensus"] as const;
export type ClosureType = (typeof CLOSURE_TYPES)[number];

/** CLOSED 必须声明结案类型；closed_without_consensus 不计入谈拢率 */
export function closureTypeRequired(to: IssueStage): boolean {
  return to === "CLOSED";
}
