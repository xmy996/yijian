/**
 * 第五十五阶段：社区里程碑与叙事诗。
 *
 * 里程碑只由真实结案、真实任务、真实参与人数触发；叙事诗也只复述这些数字，
 * 不虚构人物、金额或事件。数据全部实时计算，不新增表。
 */

export interface MilestoneInput {
  community_name: string;
  /** 有共识结案数 */
  consensus_closed: number;
  /** 走过休会、最终谈拢的分歧数 */
  disputes_resolved: number;
  /** 已完成任务数 */
  tasks_completed: number;
  /** 参与过议题的相关方人数（去重） */
  active_members: number;
}

export type MilestoneKind = "consensus" | "dispute" | "task" | "member";

export interface MilestoneDefinition {
  kind: MilestoneKind;
  threshold: number;
  label: string;
  unit: string;
  flag: string;
  note: string;
}

export const MILESTONE_DEFINITIONS: MilestoneDefinition[] = [
  {
    kind: "consensus",
    threshold: 10,
    label: "第一次十次共识",
    unit: "次共识",
    flag: "🚩",
    note: "十件事谈拢了，说明这套议事方式在这个小区跑得通。",
  },
  {
    kind: "consensus",
    threshold: 50,
    label: "五十次共识",
    unit: "次共识",
    flag: "🏳️",
    note: "五十次共识，是五十次有人愿意把话说完。",
  },
  {
    kind: "consensus",
    threshold: 100,
    label: "第 100 次达成共识",
    unit: "次共识",
    flag: "🎏",
    note: "第 100 次共识，值得在文化墙上留下一面旗。",
  },
  {
    kind: "dispute",
    threshold: 10,
    label: "调解十起分歧",
    unit: "起分歧",
    flag: "🌱",
    note: "十起差点吵起来的分歧，最后留在了桌面上。",
  },
  {
    kind: "dispute",
    threshold: 50,
    label: "调解五十起分歧",
    unit: "起分歧",
    flag: "🌳",
    note: "五十起分歧走过休会、又走回共识，这是社区真正的韧性。",
  },
  {
    kind: "task",
    threshold: 100,
    label: "办成一百件实事",
    unit: "件实事",
    flag: "🧰",
    note: "一百件说好要办的事真正落地，共识才不是纸上谈兵。",
  },
  {
    kind: "task",
    threshold: 500,
    label: "办成五百件实事",
    unit: "件实事",
    flag: "🏗️",
    note: "五百件实事，是五百次「说了就算」。",
  },
  {
    kind: "member",
    threshold: 100,
    label: "百人参与议事",
    unit: "人参与",
    flag: "👥",
    note: "一百位邻居走进过议事，社区的事不再只是几个人的事。",
  },
];

export interface MilestoneStatus extends MilestoneDefinition {
  count: number;
  reached: boolean;
  remaining: number;
}

export interface CommunityMilestones {
  stats: {
    consensus_closed: number;
    disputes_resolved: number;
    tasks_completed: number;
    active_members: number;
    days_since_first: number | null;
  };
  reached: MilestoneStatus[];
  next: MilestoneStatus | null;
  poem: { title: string; body: string; closing: string } | null;
}

function countOf(kind: MilestoneKind, input: MilestoneInput): number {
  if (kind === "consensus") return input.consensus_closed;
  if (kind === "dispute") return input.disputes_resolved;
  if (kind === "task") return input.tasks_completed;
  return input.active_members;
}

export function computeMilestones(input: MilestoneInput): CommunityMilestones {
  const statuses: MilestoneStatus[] = MILESTONE_DEFINITIONS.map((definition) => {
    const count = Math.max(0, Math.round(countOf(definition.kind, input)));
    return {
      ...definition,
      count,
      reached: count >= definition.threshold,
      remaining: Math.max(0, definition.threshold - count),
    };
  });

  const reached = statuses.filter((item) => item.reached);
  const next =
    statuses
      .filter((item) => !item.reached)
      .sort((a, b) => a.remaining - b.remaining)[0] ?? null;

  const highest = reached
    .slice()
    .sort((a, b) => b.threshold - a.threshold)[0];

  const poem =
    highest == null
      ? null
      : {
          title: `第 ${highest.threshold} ${highest.unit} · ${input.community_name}`,
          body: [
            `在${input.community_name}，我们一起谈拢了 ${input.consensus_closed} 件事，`,
            `办成了 ${input.tasks_completed} 件说好要办的实事。`,
            `${input.disputes_resolved} 起眼看要僵住的分歧，`,
            "最后都留在了桌面上，而不是楼道里。",
            `${input.active_members} 位邻居走进过这场议事，`,
            "有人坚持，有人退让，也有人第一次把心里话说出口。",
          ].join("\n"),
          closing: "这不是谁的胜利，是我们愿意把话说下去的证据。",
        };

  return {
    stats: {
      consensus_closed: Math.max(0, Math.round(input.consensus_closed)),
      disputes_resolved: Math.max(0, Math.round(input.disputes_resolved)),
      tasks_completed: Math.max(0, Math.round(input.tasks_completed)),
      active_members: Math.max(0, Math.round(input.active_members)),
      days_since_first: null,
    },
    reached,
    next,
    poem,
  };
}
