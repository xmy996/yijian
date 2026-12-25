/**
 * 主动服务（轻声提示）规则：纯函数 + 可注入时钟，便于单测。
 *
 * 底线：
 * - 只提示，不自动弹全屏、不自动语音、不替用户点确认；
 * - 同类提示最多出现一次，任意两次提示至少间隔 45 秒；
 * - 提示可以关闭，关闭后同一类不再出现。
 */

export type NudgeTrigger = "idle" | "form_error" | "empty" | "pending_confirm";

export const NUDGE_IDLE_MS = 15000;
export const NUDGE_COOLDOWN_MS = 45000;

export interface NudgeState {
  shown: NudgeTrigger[];
  last_shown_at: number | null;
}

export function createNudgeState(): NudgeState {
  return { shown: [], last_shown_at: null };
}

/** 是否允许此刻轻声提示：同类不重复、全局有冷却 */
export function shouldNudge(state: NudgeState, trigger: NudgeTrigger, now: number = Date.now()): boolean {
  if (state.shown.includes(trigger)) return false;
  if (state.last_shown_at !== null && now - state.last_shown_at < NUDGE_COOLDOWN_MS) return false;
  return true;
}

/** 记录一次提示（返回新状态，不改入参） */
export function markNudged(state: NudgeState, trigger: NudgeTrigger, now: number = Date.now()): NudgeState {
  const shown = state.shown.includes(trigger) ? state.shown : [...state.shown, trigger];
  return { shown, last_shown_at: now };
}

export interface NudgeSpeaker {
  name: string;
}

/** 当前服务员的一句话：只提示，不做决定 */
export function nudgeLine(trigger: NudgeTrigger, speaker: NudgeSpeaker): string {
  const name = (speaker?.name ?? "").trim() || "我";
  switch (trigger) {
    case "idle":
      return `${name}还在。想到哪说到哪，说不清也没关系；不想说了可以直接关掉这个窗口。`;
    case "form_error":
      return `刚才那一步没成功。要不要我陪你换个说法再试一次？`;
    case "empty":
      return `这里还空着。要不要先看看公开议题，或者让我帮你把这件事起个头？`;
    case "pending_confirm":
      return `有一张确认卡在等你点头：没确认前我不会替你动手，也不用担心点错。`;
    default:
      return `${name}在。`;
  }
}
