import type { IssueStage } from "@/lib/stage-machine";

/**
 * 阶段的大白话说明：居民不认识的英文状态码，统一在界面上翻译成“当前要做什么”。
 * 只做引导，不改变状态机本身。
 */
export interface StageGuide {
  /** 便于阅读的阶段中文名 */
  label: string;
  /** 一句话说明当前任务（大白话） */
  task: string;
}

export const STAGE_GUIDES: Record<IssueStage, StageGuide> = {
  DRAFT: {
    label: "草稿",
    task: "议题刚创建。请先确认标题和描述是否准确，确认无误后进入议题塑形。",
  },
  FRAMING: {
    label: "梳理分歧",
    task: "把事实和各自担心的事说清楚，系统会帮大家整理成一张分歧地图。",
  },
  POSITIONING: {
    label: "提出主张",
    task: "请大家提出自己的主张和底线条件。",
  },
  HYBRIDIZING: {
    label: "方案盲评",
    task: "一起看看哪些方案能满足各方条件，并对方案包做盲评。",
  },
  CONSOLIDATING: {
    label: "确认共识",
    task: "逐项确认谈拢卡，包括没有采纳的少数意见。",
  },
  PAUSED: {
    label: "已暂停",
    task: "议题暂时冻结。暂停不是失败，可以先看阶段性报告，再决定下一步。",
  },
  PAUSED_REPORT: {
    label: "阶段报告",
    task: "已生成阶段性分歧报告。主持人可决定回到讨论，或明确无共识结案。",
  },
  CLOSED: {
    label: "已结案",
    task: "议题已结案。可以导出议事纪要，方便打印和存档。",
  },
};

export function stageGuide(stage: IssueStage | null | undefined): StageGuide | null {
  if (!stage) return null;
  return STAGE_GUIDES[stage] ?? null;
}
