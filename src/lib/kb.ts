export const INSUFFICIENT_EVIDENCE_MESSAGE = "未找到可溯源依据，建议人工核实";

export type KbLayer = "normative" | "case" | "procedural";

export interface KbResultRow {
  id: string;
  layer: KbLayer;
  title: string;
  content?: string;
  source_ref: string;
  community_id?: string | null;
  similarity?: number | null;
  /** AI 生成的经验卡片：核实前只能作为“仅供参考”的线索 */
  ai_generated?: boolean;
  /** 是否已由居委会核实 */
  verified?: boolean;
}

export interface KbResponse {
  results: KbResultRow[];
  insufficient_evidence: boolean;
  message: string | null;
  retrieval: "vector" | "keyword_fallback";
  /** 「土规矩优先」提示语：本小区公约/规约排在法规之前 */
  policy_lead?: string | null;
  /** 本次命中里属于本小区的条目数 */
  local_policy_count?: number;
}

/**
 * 无溯源结果时只返回空数组与提示文案，绝不生成任何“依据”。
 */
export function buildKbResponse(
  rows: KbResultRow[],
  retrieval: KbResponse["retrieval"] = "vector"
): KbResponse {
  const results = rows.filter((row) => Boolean(row.source_ref));
  if (results.length === 0) {
    return {
      results: [],
      insufficient_evidence: true,
      message: INSUFFICIENT_EVIDENCE_MESSAGE,
      retrieval,
    };
  }
  return { results, insufficient_evidence: false, message: null, retrieval };
}

/**
 * 社区专属条目优先：检索结果里属于当前社区的条目排在全局条目前面。
 * 排序是稳定的，因此同一优先级内仍保留原有相关度 / 时间顺序。
 */
export function prioritizeCommunityRows<T extends { community_id?: string | null }>(
  rows: T[],
  communityId: string
): T[] {
  return [...rows].sort(
    (a, b) =>
      Number(b.community_id === communityId) - Number(a.community_id === communityId)
  );
}

/** 把社区专属命中合并进主检索结果，并去重、置顶；社区条目在前，其余保持原顺序。 */
export function mergeKbRows<T extends { id: string; community_id?: string | null }>(
  primary: T[],
  communityRows: T[],
  communityId: string
): T[] {
  const merged = new Map<string, T>();
  for (const row of [...communityRows, ...primary]) {
    if (!merged.has(row.id)) merged.set(row.id, row);
  }
  return prioritizeCommunityRows([...merged.values()], communityId);
}
