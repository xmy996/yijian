import type { MinorityOpinion } from "@/lib/agents/pause-reporter";

export interface ConsensusTaskDraft {
  assignee_type: string;
  description: string;
  due_date: string | null;
}

export interface ConsensusCardContent {
  source_bundle_id: string;
  source_bundle_label: string;
  consensus_items: string[];
  agreeing_parties: string[];
  conditions: string[];
  minority_opinions: MinorityOpinion[];
  tasks: ConsensusTaskDraft[];
  review_plan: string;
}

export interface ConsensusConfirmationItem {
  key: string;
  group: "共识事项" | "同意条件" | "少数意见" | "执行任务" | "复盘安排";
  text: string;
}

export interface ConsensusConfirmation {
  user_id: string;
  item_key: string;
  revision: string;
}

export type ConsensusValidation =
  | { ok: true; errors: []; content: ConsensusCardContent }
  | { ok: false; errors: string[]; content: null };

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function string(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function stringArray(value: unknown): string[] | null {
  if (!Array.isArray(value)) return null;
  const rows = value.map(string);
  return rows.some((item) => !item) ? null : rows;
}

function conditionText(value: unknown): string {
  if (typeof value === "string") return value.trim();
  return string(record(value).condition);
}

export function buildConsensusDraft(input: {
  bundle: { id: string; bundle_label: string; satisfies: unknown; unmet: unknown };
  pauseMinority?: MinorityOpinion[];
  cardAuthors?: Record<string, string>;
}): ConsensusCardContent {
  const { bundle } = input;
  const satisfies = Array.isArray(bundle.satisfies) ? bundle.satisfies : [];
  const unmet = Array.isArray(bundle.unmet) ? bundle.unmet : [];
  const conditions = satisfies.map(conditionText).filter(Boolean);
  const minority: MinorityOpinion[] = [...(input.pauseMinority ?? [])];

  for (const row of unmet) {
    const opinion = conditionText(row);
    if (!opinion) continue;
    const cardId = string(record(row).card_id);
    const heldBy = (cardId && input.cardAuthors?.[cardId]) || "相关方";
    minority.push({
      opinion,
      held_by: heldBy,
      reason_not_adopted: "该条件未被本次所选方案包满足，作为未采纳意见完整保留，不因方案通过而删除",
    });
  }

  const deduped = Array.from(
    new Map(minority.map((item) => [`${item.held_by}\n${item.opinion}`, item])).values()
  );
  if (deduped.length === 0) {
    deduped.push({
      opinion: "当前方案材料未列出未满足条件或其他少数意见",
      held_by: "议题记录",
      reason_not_adopted: "这是空少数意见的显式说明；相关方仍可在确认前补充异议，不得以删除字段代替记录",
    });
  }

  return {
    source_bundle_id: bundle.id,
    source_bundle_label: bundle.bundle_label,
    consensus_items: [`以「${bundle.bundle_label}」作为本次共识的方案基础，并按下列条件逐项执行。`],
    agreeing_parties: [],
    conditions,
    minority_opinions: deduped,
    tasks: [
      {
        assignee_type: "待主持人指派",
        description: "按复盘安排核对共识条件与未满足条件的落实情况",
        due_date: null,
      },
    ],
    review_plan: "结案后由相关方按任务清单复盘执行情况；未满足条件继续保留在记录中，不视为已被共识覆盖。",
  };
}

export function validateConsensusContent(raw: unknown): ConsensusValidation {
  const errors: string[] = [];
  const value = record(raw);
  const consensusItems = stringArray(value.consensus_items);
  const conditions = value.conditions === undefined ? [] : stringArray(value.conditions);
  const agreeingParties = value.agreeing_parties === undefined ? [] : stringArray(value.agreeing_parties);

  if (!consensusItems || consensusItems.length === 0) errors.push("consensus_items 必须至少包含一项非空共识");
  if (!conditions) errors.push("conditions 必须是非空字符串组成的数组");
  if (!agreeingParties) errors.push("agreeing_parties 必须是字符串数组");

  const minority: MinorityOpinion[] = [];
  if (!Array.isArray(value.minority_opinions) || value.minority_opinions.length === 0) {
    errors.push("minority_opinions 必须是非空数组");
  } else {
    value.minority_opinions.forEach((item, index) => {
      const row = record(item);
      const opinion = string(row.opinion);
      const heldBy = string(row.held_by);
      const reason = string(row.reason_not_adopted);
      if (!opinion || !heldBy || !reason) {
        errors.push(`第 ${index + 1} 条少数意见缺少意见、提出方或未采纳理由`);
      } else {
        minority.push({ opinion, held_by: heldBy, reason_not_adopted: reason });
      }
    });
  }

  const tasks: ConsensusTaskDraft[] = [];
  const rawTasks = value.tasks === undefined ? [] : value.tasks;
  if (!Array.isArray(rawTasks)) {
    errors.push("tasks 必须是数组");
  } else {
    rawTasks.forEach((item, index) => {
      const row = record(item);
      const description = string(row.description);
      const assigneeType = string(row.assignee_type);
      const dueDate = row.due_date === null || row.due_date === undefined || row.due_date === "" ? null : string(row.due_date);
      if (!description || !assigneeType) {
        errors.push(`第 ${index + 1} 项任务缺少 description 或 assignee_type`);
      } else if (dueDate && !/^\d{4}-\d{2}-\d{2}$/.test(dueDate)) {
        errors.push(`第 ${index + 1} 项任务 due_date 必须为 YYYY-MM-DD 或 null`);
      } else {
        tasks.push({ description, assignee_type: assigneeType, due_date: dueDate });
      }
    });
  }

  if (errors.length > 0) return { ok: false, errors, content: null };
  return {
    ok: true,
    errors: [],
    content: {
      source_bundle_id: string(value.source_bundle_id),
      source_bundle_label: string(value.source_bundle_label),
      consensus_items: consensusItems as string[],
      agreeing_parties: agreeingParties as string[],
      conditions: conditions as string[],
      minority_opinions: minority,
      tasks,
      review_plan: string(value.review_plan),
    },
  };
}

export function consensusConfirmationItems(content: ConsensusCardContent): ConsensusConfirmationItem[] {
  return [
    ...content.consensus_items.map((text, index) => ({ key: `consensus:${index}`, group: "共识事项" as const, text })),
    ...content.conditions.map((text, index) => ({ key: `condition:${index}`, group: "同意条件" as const, text })),
    ...content.minority_opinions.map((item, index) => ({
      key: `minority:${index}`,
      group: "少数意见" as const,
      text: `${item.opinion}｜提出方：${item.held_by}｜未采纳理由：${item.reason_not_adopted}`,
    })),
    ...content.tasks.map((item, index) => ({
      key: `task:${index}`,
      group: "执行任务" as const,
      text: `${item.description}｜责任方：${item.assignee_type}${item.due_date ? `｜期限：${item.due_date}` : "｜期限：待定"}`,
    })),
    ...(content.review_plan
      ? [{ key: "review:0", group: "复盘安排" as const, text: content.review_plan }]
      : []),
  ];
}

/** 同意方由系统在全员确认后生成，不参与编辑版本指纹。 */
export function consensusRevisionSnapshot(content: ConsensusCardContent): string {
  return JSON.stringify({
    source_bundle_id: content.source_bundle_id,
    source_bundle_label: content.source_bundle_label,
    consensus_items: content.consensus_items,
    conditions: content.conditions,
    minority_opinions: content.minority_opinions,
    tasks: content.tasks,
    review_plan: content.review_plan,
  });
}

export function isConsensusFullyConfirmed(
  content: ConsensusCardContent,
  memberIds: string[],
  confirmations: ConsensusConfirmation[],
  revision: string
): boolean {
  const members = Array.from(new Set(memberIds.filter(Boolean)));
  const items = consensusConfirmationItems(content);
  if (members.length === 0 || items.length === 0) return false;
  const confirmed = new Set(
    confirmations
      .filter((row) => row.revision === revision)
      .map((row) => `${row.user_id}\n${row.item_key}`)
  );
  return members.every((userId) => items.every((item) => confirmed.has(`${userId}\n${item.key}`)));
}
