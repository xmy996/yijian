import type { IssueStage } from "@/lib/stage-machine";

export type PauseTriggerType = "manual_pause" | "loop_detected" | "missing_info_timeout";

export type PauseRequestType = PauseTriggerType | "ai_suggested";

/** 一轮内的有效发言内容（不含系统消息） */
export interface RoundSnapshot {
  round: number;
  contents: string[];
}

export interface LoopDetection {
  looped: boolean;
  repeated_rounds: number;
  required_rounds: number;
  evidence: { rounds: number[]; repeated_samples: string[] };
  reason: string;
}

export interface MissingInfoNode {
  description: string;
  first_seen_at: string;
}

export interface PauseSignalInput {
  stage: IssueStage;
  manualRequested: boolean;
  rounds: RoundSnapshot[];
  loopRounds?: number;
  missingInfo?: MissingInfoNode[];
  lastActivityAt?: string | null;
  now: Date;
  missingInfoTimeoutHours?: number;
  aiSuggestedPause?: boolean;
}

export interface PauseDecision {
  triggered: boolean;
  trigger_type: PauseTriggerType | null;
  reason: string;
  evidence: Record<string, unknown>;
  /** AI 曾建议暂停，但按制度不单独构成暂停依据 */
  ai_suggestion_ignored: boolean;
}

const PAUSABLE_STAGES: IssueStage[] = ["FRAMING", "POSITIONING", "HYBRIDIZING"];

export function normalizeMessageContent(value: string): string {
  return value
    .replace(/\s+/g, " ")
    .replace(/[，。！？；：、,.!?;:]/g, "")
    .trim()
    .toLowerCase();
}

/**
 * 循环检测：按轮次看是否连续 N 轮没有出现任何新内容。
 * “新内容”以议题内历史消息为全集判断，不针对某个参与者，也不评判对错。
 */
export function detectLoop(rounds: RoundSnapshot[], requiredRounds = 3): LoopDetection {
  const ordered = [...rounds]
    .filter((snapshot) => snapshot.contents.some((content) => normalizeMessageContent(content).length > 0))
    .sort((a, b) => a.round - b.round);

  if (ordered.length < requiredRounds) {
    return {
      looped: false,
      repeated_rounds: ordered.length,
      required_rounds: requiredRounds,
      evidence: { rounds: ordered.map((item) => item.round), repeated_samples: [] },
      reason: `有效轮次不足 ${requiredRounds} 轮，暂不判定为循环`,
    };
  }

  const seen = new Set<string>();
  const novelty: boolean[] = [];
  for (const snapshot of ordered) {
    let hasNew = false;
    for (const content of snapshot.contents) {
      const normalized = normalizeMessageContent(content);
      if (!normalized) continue;
      if (!seen.has(normalized)) {
        seen.add(normalized);
        hasNew = true;
      }
    }
    novelty.push(hasNew);
  }

  const tail = novelty.slice(-requiredRounds);
  const tailRounds = ordered.slice(-requiredRounds).map((item) => item.round);
  const looped = tail.every((hasNew) => hasNew === false);

  return {
    looped,
    repeated_rounds: looped ? requiredRounds : 0,
    required_rounds: requiredRounds,
    evidence: {
      rounds: tailRounds,
      repeated_samples: looped ? ordered[ordered.length - 1].contents.slice(0, 3) : [],
    },
    reason: looped
      ? `最近 ${requiredRounds} 轮（第 ${tailRounds.join("、")} 轮）没有出现新的有效内容`
      : `最近 ${requiredRounds} 轮仍出现了新内容，不构成循环`,
  };
}

/**
 * 应用层暂停判定（唯一权威入口）。
 * 优先级：用户主动暂停 > 循环检测 > 关键信息缺失超时。
 * AI 的暂停建议只作为参考记录，永远不会单独触发暂停。
 */
export function evaluatePauseTriggers(input: PauseSignalInput): PauseDecision {
  const aiSuggestionIgnored = input.aiSuggestedPause === true;

  if (!PAUSABLE_STAGES.includes(input.stage)) {
    return {
      triggered: false,
      trigger_type: null,
      reason: `当前阶段 ${input.stage} 不允许触发暂停`,
      evidence: { stage: input.stage },
      ai_suggestion_ignored: aiSuggestionIgnored,
    };
  }

  if (input.manualRequested) {
    return {
      triggered: true,
      trigger_type: "manual_pause",
      reason: "相关方主动请求暂停",
      evidence: { stage: input.stage, source: "manual" },
      ai_suggestion_ignored: aiSuggestionIgnored,
    };
  }

  const loop = detectLoop(input.rounds, input.loopRounds ?? 3);
  if (loop.looped) {
    return {
      triggered: true,
      trigger_type: "loop_detected",
      reason: loop.reason,
      evidence: { stage: input.stage, loop: loop.evidence },
      ai_suggestion_ignored: aiSuggestionIgnored,
    };
  }

  const missingInfo = input.missingInfo ?? [];
  if (missingInfo.length > 0) {
    const timeoutHours = input.missingInfoTimeoutHours ?? 24;
    const timeoutMs = timeoutHours * 60 * 60 * 1000;
    const lastActivity = input.lastActivityAt ? Date.parse(input.lastActivityAt) : Number.NaN;
    const latestFirstSeen = Math.max(...missingInfo.map((node) => Date.parse(node.first_seen_at)));
    const anchor = Number.isFinite(lastActivity) ? lastActivity : latestFirstSeen;

    if (Number.isFinite(anchor) && input.now.getTime() - anchor > timeoutMs) {
      return {
        triggered: true,
        trigger_type: "missing_info_timeout",
        reason: `关键信息缺失已超过 ${timeoutHours} 小时且无新进展`,
        evidence: {
          stage: input.stage,
          missing_info: missingInfo.map((node) => node.description),
          last_activity_at: input.lastActivityAt ?? null,
        },
        ai_suggestion_ignored: aiSuggestionIgnored,
      };
    }
  }

  return {
    triggered: false,
    trigger_type: null,
    reason: "未命中任何应用层暂停规则",
    evidence: {
      stage: input.stage,
      loop: loop.evidence,
      missing_info_count: missingInfo.length,
      ai_suggested_pause: aiSuggestionIgnored,
    },
    ai_suggestion_ignored: aiSuggestionIgnored,
  };
}
