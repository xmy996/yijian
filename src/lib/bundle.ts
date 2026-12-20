import { chatJsonDetailed } from "./llm.ts";

export interface BundleCardInput {
  id: string;
  author_name: string;
  boundaries: string[];
}

export interface BundleBasisEntry {
  id: string;
  title?: string;
}

export interface BundleItem {
  card_id: string;
  condition: string;
}

export interface BundleBasisItem {
  entry_id: string;
  title?: string;
}

export interface BundleDraft {
  bundle_label: string;
  satisfies: BundleItem[];
  unmet: BundleItem[];
  basis: BundleBasisItem[];
}

export interface BundleComposeResult {
  ok: boolean;
  bundles: BundleDraft[];
  reason: string;
  note: string;
}

export interface BundleLlmResult {
  ok: boolean;
  bundles: BundleDraft[];
  source: "llm" | "rule_fallback";
  fallback_reason: string | null;
  note: string;
}

const FORBIDDEN_BUNDLE_KEYS = new Set([
  "priority",
  "rank",
  "key",
  "recommended",
  "recommendation",
  "importance",
  "order",
  "score",
  "best",
]);

export function normalizeCondition(value: string): string {
  return value.trim().replace(/\s+/g, " ").toLowerCase();
}

export function conditionKey(cardId: string, condition: string): string {
  return `${cardId}::${normalizeCondition(condition)}`;
}

export function containsForbiddenBundleKey(value: unknown): boolean {
  if (Array.isArray(value)) return value.some((item) => containsForbiddenBundleKey(item));
  if (!value || typeof value !== "object") return false;
  const record = value as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    if (FORBIDDEN_BUNDLE_KEYS.has(key)) return true;
    if (containsForbiddenBundleKey(record[key])) return true;
  }
  return false;
}

/**
 * agent_bundle_composer 的结构化实现：
 * 只从已发布立场卡的 acceptable_boundaries 中抽取条件，组合成 2-4 个可溯源方案包。
 * 不评价好坏、不推荐、不排序；标签字母只是展示顺序。
 */
export function composeBundles(input: {
  cards: BundleCardInput[];
  entries: BundleBasisEntry[];
}): BundleComposeResult {
  interface ConditionEntry {
    text: string;
    cardId: string;
    authors: string[];
  }

  const conditionMap = new Map<string, ConditionEntry>();
  for (const card of input.cards) {
    for (const boundary of card.boundaries) {
      const text = boundary.trim();
      if (!text) continue;
      const key = normalizeCondition(text);
      const existing = conditionMap.get(key);
      if (existing) {
        if (!existing.authors.includes(card.author_name)) existing.authors.push(card.author_name);
      } else {
        conditionMap.set(key, { text, cardId: card.id, authors: [card.author_name] });
      }
    }
  }

  const conditions = [...conditionMap.values()];
  if (conditions.length < 2) {
    return {
      ok: false,
      bundles: [],
      reason: "已发布立场卡中的可交换条件不足 2 条，无法组合出至少两个可溯源方案包",
      note: "需要相关方先补充可接受的条件边界，系统不会凭空生成条件。",
    };
  }

  const shared = conditions.filter((item) => item.authors.length >= 2);
  const single = conditions.filter((item) => item.authors.length === 1);

  type Candidate = ConditionEntry[];
  const candidates: Candidate[] = [];

  if (shared.length > 0) {
    candidates.push([...shared]);
    for (const omitted of shared.slice(0, 3)) {
      const subset = shared.filter((item) => item !== omitted);
      if (subset.length > 0) candidates.push(subset);
    }
    for (const extra of single.slice(0, 3)) {
      if (candidates.length >= 4) break;
      candidates.push([...shared, extra]);
    }
  } else {
    for (const item of single.slice(0, 4)) {
      candidates.push([item]);
    }
  }

  const toItem = (entry: ConditionEntry): BundleItem => ({ card_id: entry.cardId, condition: entry.text });

  const seen = new Set<string>();
  const bundles: BundleDraft[] = [];
  const basis = input.entries.slice(0, 3).map((entry) => ({
    entry_id: entry.id,
    ...(entry.title ? { title: entry.title } : {}),
  }));

  for (const candidate of candidates) {
    if (bundles.length >= 4) break;
    const satisfiedKeys = new Set(candidate.map((item) => normalizeCondition(item.text)));
    const satisfies = candidate.map(toItem);
    const unmet = conditions.filter((item) => !satisfiedKeys.has(normalizeCondition(item.text))).map(toItem);

    if (satisfies.length === 0) continue;

    const signature = JSON.stringify(
      satisfies.map((item) => normalizeCondition(item.condition)).sort()
    );
    if (seen.has(signature)) continue;
    seen.add(signature);

    bundles.push({
      bundle_label: `方案包 ${String.fromCharCode(65 + bundles.length)}`,
      satisfies,
      unmet,
      basis,
    });
  }

  if (bundles.length < 2) {
    return {
      ok: false,
      bundles,
      reason: "条件组合只能形成 1 个有区分度的方案包，不足以进行盲评",
      note: "需要更多相关方补充不同条件，系统不会为凑数量制造空方案。",
    };
  }

  return {
    ok: true,
    bundles,
    reason: "",
    note: "方案包只列出满足了哪些条件、未满足哪些条件，以及依据的立场卡与知识条目；顺序不代表推荐程度。",
  };
}

const BUNDLE_SYSTEM = `你是“议见”平台的方案组合智能体 agent_bundle_composer。
你的唯一任务：基于已发布立场卡中各方写明的“可接受条件边界”，组合出 2-4 个方案包，供相关方盲评。
输出严格 JSON 对象：{"bundles":[{"bundle_label":"方案包 A","satisfies":[{"card_id":"...","condition":"..."}],"unmet":[{"card_id":"...","condition":"..."}],"basis":[{"entry_id":"...","title":"..."}]}]}

硬性规则（违反则整体作废，由系统回退到规则组合）：
1. satisfies / unmet 里的 condition 必须逐字复制输入中某张立场卡的某条 acceptable_boundaries 原文，card_id 必须是该立场卡的 id。不得改写、不得翻译、不得凭空生成条件。
2. basis 里的 entry_id 只能从输入提供的 kb_entries 列表中选取，title 可沿用。basis 可以为空数组。
3. 每个方案包至少满足一条条件；bundle_label 用“方案包 A/B/C/D”，标签只表示展示顺序，不代表推荐程度。
4. 不得评价方案好坏、不得推荐“最佳方案”、不得暗示投票倾向、不得预测结果。
5. 严禁出现 priority / rank / key / recommended / recommendation / importance / order / score / best 等推荐、评分、排序字段。
6. 方案包数量 2-4 个。`;

/**
 * 调用 DeepSeek 生成方案包，再用 validateBundleDrafts 强制校验：
 * 条件必须精确匹配已发布立场卡原文、basis 必须命中真实知识库条目、禁止推荐字段。
 * 校验不通过或 AI 不可用时，回退到规则组合并标注 fallback_reason，绝不把不可信方案写入数据库。
 */
export async function composeBundlesWithLLm(
  input: {
    cards: BundleCardInput[];
    entries: BundleBasisEntry[];
  },
  communityId?: string
): Promise<BundleLlmResult> {
  const allowedConditionKeys = new Set<string>();
  for (const card of input.cards) {
    for (const boundary of card.boundaries) {
      if (boundary.trim()) allowedConditionKeys.add(conditionKey(card.id, boundary));
    }
  }
  const allowedEntryIds = new Set(input.entries.map((entry) => entry.id));

  const rule = composeBundles(input);
  if (!rule.ok) {
    return { ok: false, bundles: [], source: "rule_fallback", fallback_reason: rule.reason, note: rule.note };
  }

  const result = await chatJsonDetailed(
    BUNDLE_SYSTEM,
    JSON.stringify({
      cards: input.cards.map((card) => ({
        card_id: card.id,
        author_name: card.author_name,
        acceptable_boundaries: card.boundaries,
      })),
      kb_entries: input.entries.map((entry) => ({ entry_id: entry.id, title: entry.title ?? "" })),
    }),
    undefined,
    communityId
  );

  if (result.data) {
    const raw = (result.data as Record<string, unknown>).bundles;
    const validation = validateBundleDrafts(raw, allowedConditionKeys, allowedEntryIds);
    if (validation.ok && validation.bundles.length >= 2) {
      return {
        ok: true,
        bundles: validation.bundles,
        source: "llm",
        fallback_reason: null,
        note: "方案包由 AI 依据已发布立场卡的条件边界组合而成，只列满足 / 未满足条件，不推荐、不排序、不评分。",
      };
    }
    return {
      ok: rule.ok,
      bundles: rule.bundles,
      source: "rule_fallback",
      fallback_reason:
        validation.errors.length > 0
          ? `AI 方案包未通过校验：${validation.errors.join("；")}，已改用规则组合`
          : "AI 未生成足够数量的方案包，已改用规则组合",
      note: rule.note,
    };
  }

  return {
    ok: rule.ok,
    bundles: rule.bundles,
    source: "rule_fallback",
    fallback_reason: result.notice ?? result.error ?? "生成模型不可用，已改用规则组合",
    note: rule.note,
  };
}

export interface BundleValidation {
  ok: boolean;
  errors: string[];
  bundles: BundleDraft[];
}

/**
 * 对任何来源（含 LLM）的方案包做校验：
 * - satisfies / unmet 每一条都必须精确对应某张立场卡的某条条件原文；
 * - basis 必须指向检索到的知识库条目；
 * - 任何推荐、评分、排序字段直接拒绝。
 */
export function validateBundleDrafts(
  raw: unknown,
  allowedConditionKeys: Set<string>,
  allowedEntryIds: Set<string>
): BundleValidation {
  const errors: string[] = [];
  const bundles: BundleDraft[] = [];

  if (!Array.isArray(raw)) {
    return { ok: false, errors: ["方案包必须是数组"], bundles: [] };
  }
  if (raw.length < 2 || raw.length > 4) {
    errors.push("方案包数量必须在 2 到 4 个之间");
  }

  raw.forEach((item, index) => {
    const label = `第 ${index + 1} 个方案包`;
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      errors.push(`${label}不是对象`);
      return;
    }
    if (containsForbiddenBundleKey(item)) {
      errors.push(`${label}出现推荐 / 评分 / 排序字段`);
    }
    const record = item as Record<string, unknown>;

    const bundleLabel = typeof record.bundle_label === "string" ? record.bundle_label.trim() : "";
    if (!bundleLabel) errors.push(`${label}缺少 bundle_label`);
    if (/推荐|最佳|最优|首选|建议优先/.test(bundleLabel)) {
      errors.push(`${label}的标签不得包含推荐或排序含义`);
    }

    const parseItems = (value: unknown, field: "satisfies" | "unmet"): BundleItem[] => {
      if (!Array.isArray(value)) {
        errors.push(`${label}的 ${field} 必须是数组`);
        return [];
      }
      const out: BundleItem[] = [];
      value.forEach((rawItem) => {
        const entry = rawItem && typeof rawItem === "object" ? (rawItem as Record<string, unknown>) : null;
        const cardId = typeof entry?.card_id === "string" ? entry.card_id : "";
        const condition = typeof entry?.condition === "string" ? entry.condition.trim() : "";
        if (!cardId || !condition) {
          errors.push(`${label}的 ${field} 存在缺少 card_id 或 condition 的条目`);
          return;
        }
        if (!allowedConditionKeys.has(conditionKey(cardId, condition))) {
          errors.push(`${label}的 ${field} 引用了不存在的立场卡条件：${cardId} / ${condition}`);
          return;
        }
        out.push({ card_id: cardId, condition });
      });
      return out;
    };

    const satisfies = parseItems(record.satisfies, "satisfies");
    const unmet = parseItems(record.unmet, "unmet");

    const basisRaw = record.basis;
    const basis: BundleBasisItem[] = [];
    if (basisRaw !== undefined) {
      if (!Array.isArray(basisRaw)) {
        errors.push(`${label}的 basis 必须是数组`);
      } else {
        basisRaw.forEach((rawBasis) => {
          const entry = rawBasis && typeof rawBasis === "object" ? (rawBasis as Record<string, unknown>) : null;
          const entryId = typeof entry?.entry_id === "string" ? entry.entry_id : "";
          if (!entryId || !allowedEntryIds.has(entryId)) {
            errors.push(`${label}的 basis 引用了不存在的知识库条目`);
            return;
          }
          basis.push({
            entry_id: entryId,
            ...(typeof entry?.title === "string" ? { title: entry.title } : {}),
          });
        });
      }
    }

    if (bundleLabel && satisfies.length === 0) {
      errors.push(`${label}必须至少满足一条可追溯条件`);
    }

    bundles.push({ bundle_label: bundleLabel, satisfies, unmet, basis });
  });

  return { ok: errors.length === 0, errors, bundles };
}
