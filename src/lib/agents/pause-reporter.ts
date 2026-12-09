import type { DivergenceType } from "@/lib/agents/framing";

export interface PauseReportCardInput {
  id: string;
  author_name: string;
  position: string;
  boundaries: string[];
}

export interface PauseReportNodeInput {
  description: string;
  divergence_type: DivergenceType;
}

export interface MinorityOpinion {
  opinion: string;
  held_by: string;
  reason_not_adopted: string;
}

export interface ReachedConsensusItem {
  condition: string;
  supported_by: string[];
}

export interface PauseReportDraft {
  trigger_reason: string;
  reached_consensus: ReachedConsensusItem[];
  unresolved: Array<{ description: string; divergence_type: DivergenceType }>;
  missing_info: string | null;
  minority_opinions: MinorityOpinion[];
  source: "structural";
}

export interface PauseReportValidation {
  ok: boolean;
  errors: string[];
  report: PauseReportDraft | null;
}

function normalizeCondition(value: string): string {
  return value.trim().replace(/\s+/g, " ").toLowerCase();
}

/**
 * agent_pause_reporter 的结构化实现。
 * 只归纳“谁提出了什么条件、哪些条件被多方呼应”，不判断对错、不建议谁让步。
 * 少数意见字段必须非空：没有可归纳的未采纳意见时，显式记录原因，而不是省略字段。
 */
export function buildPauseReport(input: {
  triggerReason: string;
  cards: PauseReportCardInput[];
  nodes: PauseReportNodeInput[];
}): PauseReportDraft {
  const conditionMap = new Map<string, { text: string; authors: string[] }>();

  for (const card of input.cards) {
    for (const boundary of card.boundaries) {
      const text = boundary.trim();
      if (!text) continue;
      const key = normalizeCondition(text);
      const existing = conditionMap.get(key);
      if (existing) {
        if (!existing.authors.includes(card.author_name)) existing.authors.push(card.author_name);
      } else {
        conditionMap.set(key, { text, authors: [card.author_name] });
      }
    }
  }

  const reached: ReachedConsensusItem[] = [];
  const minority: MinorityOpinion[] = [];

  for (const { text, authors } of conditionMap.values()) {
    if (authors.length >= 2) {
      reached.push({ condition: text, supported_by: authors });
    } else {
      minority.push({
        opinion: text,
        held_by: authors[0] ?? "议题成员",
        reason_not_adopted: "暂停时尚未获得其他相关方呼应，暂不构成共同基础，待恢复后继续讨论",
      });
    }
  }

  if (minority.length === 0) {
    minority.push({
      opinion:
        input.cards.length === 0
          ? "暂停时尚无已发布的立场卡或条件"
          : "本轮没有未获呼应的条件",
      held_by: input.cards.length === 0 ? "系统记录" : "议题成员",
      reason_not_adopted:
        input.cards.length === 0
          ? "没有可归纳的成员意见，恢复后需要先补充立场表达"
          : "所有已提条件均获得至少两方呼应，但暂停时尚未形成可确认的方案，不构成已采纳共识",
    });
  }

  const unresolved = input.nodes
    .filter((node) => node.divergence_type !== "missing_info")
    .map((node) => ({ description: node.description, divergence_type: node.divergence_type }));

  const missing = input.nodes
    .filter((node) => node.divergence_type === "missing_info")
    .map((node) => node.description);

  return {
    trigger_reason: input.triggerReason,
    reached_consensus: reached,
    unresolved,
    missing_info: missing.length > 0 ? missing.join("；") : null,
    minority_opinions: minority,
    source: "structural",
  };
}

/** 对任何外部（含 LLM）生成的暂停报告做结构校验，少数意见不可为空 */
export function validatePauseReport(raw: unknown): PauseReportValidation {
  const errors: string[] = [];
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, errors: ["报告必须是对象"], report: null };
  }
  const record = raw as Record<string, unknown>;

  const triggerReason = typeof record.trigger_reason === "string" ? record.trigger_reason.trim() : "";
  if (!triggerReason) errors.push("trigger_reason 不能为空");

  const minorityRaw = record.minority_opinions;
  const minority: MinorityOpinion[] = [];
  if (!Array.isArray(minorityRaw) || minorityRaw.length === 0) {
    errors.push("minority_opinions 必须是非空数组");
  } else {
    minorityRaw.forEach((item, index) => {
      const entry = item && typeof item === "object" ? (item as Record<string, unknown>) : null;
      const opinion = typeof entry?.opinion === "string" ? entry.opinion.trim() : "";
      const heldBy = typeof entry?.held_by === "string" ? entry.held_by.trim() : "";
      const reason = typeof entry?.reason_not_adopted === "string" ? entry.reason_not_adopted.trim() : "";
      if (!opinion || !heldBy || !reason) {
        errors.push(`第 ${index + 1} 条少数意见缺少 opinion / held_by / reason_not_adopted`);
      } else {
        minority.push({ opinion, held_by: heldBy, reason_not_adopted: reason });
      }
    });
  }

  if (errors.length > 0) return { ok: false, errors, report: null };

  return {
    ok: true,
    errors: [],
    report: {
      trigger_reason: triggerReason,
      reached_consensus: Array.isArray(record.reached_consensus)
        ? (record.reached_consensus as ReachedConsensusItem[])
        : [],
      unresolved: Array.isArray(record.unresolved)
        ? (record.unresolved as PauseReportDraft["unresolved"])
        : [],
      missing_info: typeof record.missing_info === "string" ? record.missing_info : null,
      minority_opinions: minority,
      source: "structural",
    },
  };
}
