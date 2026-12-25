/**
 * 回访提示：从真实议题档案与履约任务推导「上次那件事有进展了」。
 *
 * 约束：
 * - 只读 /api/me 与 /api/me/tasks 已返回的数据，不编造进度；
 * - 没有真实记录就返回 null，页面不显示任何回访；
 * - 不做积分、排行、投票奖励。
 */

export interface RevisitIssue {
  id: string;
  title?: string | null;
  current_stage?: string | null;
  closure_type?: string | null;
  updated_at?: string | null;
}

export interface RevisitTask {
  id: string;
  issue_id?: string | null;
  issue_title?: string | null;
  issue_stage?: string | null;
  description?: string | null;
  status?: string | null;
  due_date?: string | null;
}

export interface RevisitArchive {
  consensus?: RevisitIssue[];
  paused?: RevisitIssue[];
  watching?: RevisitIssue[];
}

export interface RevisitHint {
  kind: "consensus" | "paused" | "watching" | "task";
  title: string;
  line: string;
  href: string;
  issue_id: string | null;
}

export const STAGE_TEXT: Record<string, string> = {
  DRAFT: "草稿",
  FRAMING: "梳理分歧",
  POSITIONING: "提出主张",
  HYBRIDIZING: "方案盲评",
  CONSOLIDATING: "确认共识",
  CLOSED: "已结案",
  PAUSED: "已休会",
  PAUSED_REPORT: "阶段报告",
};

function timeOf(value: string | null | undefined): number {
  const parsed = Date.parse(value ?? "");
  return Number.isFinite(parsed) ? parsed : 0;
}

function newest(items: RevisitIssue[] | undefined): RevisitIssue | null {
  if (!Array.isArray(items)) return null;
  const valid = items.filter((item) => item && typeof item.id === "string" && item.id);
  if (valid.length === 0) return null;
  return valid.slice().sort((a, b) => timeOf(b.updated_at) - timeOf(a.updated_at))[0];
}

function titleOf(value: string | null | undefined): string {
  const text = (value ?? "").replace(/\s+/g, " ").trim();
  return text || "这件事";
}

function taskIssueText(task: RevisitTask): string {
  return titleOf(task.issue_title);
}

function taskDescText(task: RevisitTask): string {
  return titleOf(task.description);
}

export interface RevisitInput {
  archive?: RevisitArchive | null;
  tasks?: RevisitTask[] | null;
}

/**
 * 优先级：已达成共识 > 进行中 > 暂时休会 > 履约任务。
 * 同一类里取最近更新的一条。
 */
export function pickRevisit(input: RevisitInput): RevisitHint | null {
  const archive = input.archive ?? {};

  const consensus = newest(archive.consensus);
  if (consensus) {
    return {
      kind: "consensus",
      title: titleOf(consensus.title),
      line: `上次那件事办成了：「${titleOf(consensus.title)}」已达成共识，没有采纳的少数意见也一并留档了。`,
      href: `/issue/${consensus.id}/room`,
      issue_id: consensus.id,
    };
  }

  const watching = newest(archive.watching);
  if (watching) {
    const stage = STAGE_TEXT[watching.current_stage ?? ""] ?? "推进中";
    return {
      kind: "watching",
      title: titleOf(watching.title),
      line: `上次那件事有进展了：「${titleOf(watching.title)}」正在${stage}。`,
      href: `/issue/${watching.id}/room`,
      issue_id: watching.id,
    };
  }

  const paused = newest(archive.paused);
  if (paused) {
    return {
      kind: "paused",
      title: titleOf(paused.title),
      line: `上次那件事暂时休会：「${titleOf(paused.title)}」先留了一份阶段报告。`,
      href: `/issue/${paused.id}/room`,
      issue_id: paused.id,
    };
  }

  const tasks = Array.isArray(input.tasks)
    ? input.tasks.filter((task) => task && typeof task.id === "string" && task.id)
    : [];

  const done = tasks.find((task) => task.status === "done");
  if (done) {
    return {
      kind: "task",
      title: taskIssueText(done),
      line: `上次那件事有进展了：「${taskIssueText(done)}」的「${taskDescText(done)}」已完成。`,
      href: "/me",
      issue_id: done.issue_id ?? null,
    };
  }

  const pending = tasks.find((task) => task.status === "pending" || task.status === "in_progress");
  if (pending) {
    const due = (pending.due_date ?? "").slice(0, 10);
    return {
      kind: "task",
      title: taskIssueText(pending),
      line: `上次那件事还在等你：「${taskIssueText(pending)}」的「${taskDescText(pending)}」还没完成${
        due ? `（${due} 到期）` : ""
      }。`,
      href: "/me",
      issue_id: pending.issue_id ?? null,
    };
  }

  return null;
}
