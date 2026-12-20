/**
 * 第六十二阶段：议题生命周期扩展（纯函数）。
 *
 * 核心设计：SLEEPING / ARCHIVED 不写入 issues.current_stage（避免破坏既有状态机），
 * 而是从「最后活动时间」派生出来的"视图层状态"。这样：
 * - 重启议题只需要刷新最后活动时间（发一条系统消息），原状态保持不变
 * - 状态机仍只认 DRAFT/FRAMING/POSITIONING/HYBRIDIZING/CONSOLIDATING/PAUSED/CLOSED
 * - 治理台与列表页在渲染时用 getLifecycleState() 决定是否折叠/高亮
 */

export type DerivedLifecycle = "active" | "sleeping" | "archived";

export interface IssueLifecycleInput {
  id: string;
  current_stage: string;
  last_activity_at: string | null; // 最后一条 room_message 或 advance 的时间
  closed_at?: string | null;
  now?: Date;
}

const SLEEPING_DAYS = 30;
const ARCHIVED_DAYS = 90;
const CLOSED_ARCHIVE_DAYS = 365;

function dayDiff(a: string | null | undefined, now: Date): number {
  if (!a) return Number.POSITIVE_INFINITY;
  const date = new Date(a);
  if (Number.isNaN(date.getTime())) return Number.POSITIVE_INFINITY;
  return Math.floor((now.getTime() - date.getTime()) / (24 * 3600 * 1000));
}

export function getLifecycleState(input: IssueLifecycleInput): DerivedLifecycle {
  const now = input.now ?? new Date();
  // 已结案议题：结案超过一年自动归档
  if (input.current_stage === "CLOSED") {
    if (dayDiff(input.closed_at, now) >= CLOSED_ARCHIVE_DAYS) return "archived";
    return "active";
  }
  // 休眠 / 归档判定
  const diff = dayDiff(input.last_activity_at, now);
  if (diff >= ARCHIVED_DAYS) return "archived";
  if (diff >= SLEEPING_DAYS) return "sleeping";
  return "active";
}

export const LIFECYCLE_LABEL: Record<DerivedLifecycle, string> = {
  active: "进行中",
  sleeping: "休眠中",
  archived: "已归档",
};

export const LIFECYCLE_BADGE: Record<DerivedLifecycle, string> = {
  active: "bg-emerald-100 text-emerald-800",
  sleeping: "bg-amber-100 text-amber-800",
  archived: "bg-stone-200 text-stone-600",
};

/** 休眠原因的提示话术，不做价值判断 */
export function sleepingHint(daysOverdue: number): string {
  if (daysOverdue >= 60) return `已 ${daysOverdue} 天没有新发言或进展更新，居委会可以先问问大家最近忙不忙。`;
  return `已 ${daysOverdue} 天没有新发言。要重启议事，可以直接发一条新消息，时间线会原样接上。`;
}

/** 重启议题：只需刷新最后活动时间并发送一条系统消息，不改变原阶段 */
export function buildRestartNote(issueTitle: string): string {
  return `议题「${issueTitle}」已重新激活。时间线、立场卡和共识记录全部保留，大家可以直接回到上次的进度继续谈。`;
}

export function sleepingDayThreshold(): number {
  return SLEEPING_DAYS;
}
export function archivedDayThreshold(): number {
  return ARCHIVED_DAYS;
}
