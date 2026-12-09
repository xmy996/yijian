/**
 * 共识的“护城河”：异议追踪与复议机制。
 *
 * 高比例通过不代表少数人没有被伤到。结案时必须留下《异议保护备忘录》，
 * 并在 7 天内给参与人一个制度化的复议入口：
 * - 明确反对/不可接受的意见必须被完整记录；
 * - 超过 20% 的参与人联署，就可以把议题拉回 POSITIONING 重新谈。
 */

export const RECONSIDER_WINDOW_DAYS = 7;
export const RECONSIDER_RATIO = 0.2;

export interface DissentEvaluation {
  user_id: string;
  evaluation: string;
  reason: string | null;
}

export interface DissentMinority {
  opinion?: string;
  held_by?: string;
  reason_not_adopted?: string;
}

export interface DissentMemo {
  title: string;
  generated_at: string;
  summary: string;
  dissenters: Array<{ user_id: string; reason: string }>;
  minority: DissentMinority[];
  protection_points: string[];
  reconsideration: {
    window_days: number;
    threshold_ratio: number;
    required_votes: number;
    deadline: string | null;
    open: boolean;
  };
}

export function requiredReconsiderVotes(participantCount: number): number {
  if (participantCount <= 0) return 1;
  return Math.max(1, Math.ceil(participantCount * RECONSIDER_RATIO));
}

export function reconsiderDeadline(closedAt: string | null): Date | null {
  if (!closedAt) return null;
  const closed = new Date(closedAt);
  if (Number.isNaN(closed.getTime())) return null;
  return new Date(closed.getTime() + RECONSIDER_WINDOW_DAYS * 24 * 60 * 60 * 1000);
}

export function isReconsiderWindowOpen(closedAt: string | null, now: Date = new Date()): boolean {
  const deadline = reconsiderDeadline(closedAt);
  if (!deadline) return false;
  const closed = new Date(closedAt as string).getTime();
  if (Number.isNaN(closed)) return false;
  const current = now.getTime();
  return current >= closed && current <= deadline.getTime();
}

export function hasReachedReconsiderThreshold(votes: number, participantCount: number): boolean {
  return votes >= requiredReconsiderVotes(participantCount);
}

export function buildDissentMemo(input: {
  issue: {
    title: string;
    current_stage: string;
    closure_type: string | null;
    closed_at: string | null;
  };
  evaluations: DissentEvaluation[];
  minority: DissentMinority[];
  participantCount: number;
  now?: Date;
}): DissentMemo {
  const now = input.now ?? new Date();
  const dissenters = input.evaluations
    .filter((item) => item.evaluation === "unacceptable")
    .map((item) => ({
      user_id: item.user_id,
      reason: (item.reason ?? "").trim() || "明确表示当前方案不可接受，但未填写具体理由。",
    }));

  let summary: string;
  if (dissenters.length > 0) {
    summary = `本议题已结案，但仍有 ${dissenters.length} 位相关方明确表示“不可接受”。他们的意见已完整记录，不因结案而消失。`;
  } else if (input.minority.length > 0) {
    summary = `本议题已结案，协商过程中仍有 ${input.minority.length} 条未采纳的少数意见需要被看见；本备忘录作为制度性留档。`;
  } else {
    summary = "本议题已结案，现有记录中未发现明确反对意见；本备忘录仍作为制度性留档，保障后续可追溯。";
  }

  const deadline = reconsiderDeadline(input.issue.closed_at);

  return {
    title: `《${input.issue.title}》异议保护备忘录`,
    generated_at: now.toISOString(),
    summary,
    dissenters,
    minority: input.minority,
    protection_points: [
      "少数意见按原话记录，不合并、不弱化、不删除。",
      `结案后 ${RECONSIDER_WINDOW_DAYS} 天内，参与人可发起复议。`,
      `联署达到参与人数 ${Math.round(RECONSIDER_RATIO * 100)}% 时，议题自动回到 POSITIONING 重新协商。`,
      "复议期间，本备忘录置顶显示，提醒所有人先看见分歧。",
    ],
    reconsideration: {
      window_days: RECONSIDER_WINDOW_DAYS,
      threshold_ratio: RECONSIDER_RATIO,
      required_votes: requiredReconsiderVotes(input.participantCount),
      deadline: deadline ? deadline.toISOString() : null,
      open: isReconsiderWindowOpen(input.issue.closed_at, now),
    },
  };
}
