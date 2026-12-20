import { chatJsonDetailed } from "../llm.ts";
import { validatePositionCard } from "../position-card.ts";

export interface TranslatorDraft {
  position: string;
  reasons: string;
  acceptable_boundaries: string[];
  missing_fields: string[];
  needs_user_confirmation: true;
  source: "rule_based" | "llm";
  note: string;
}

export interface TranslatorResult {
  draft: TranslatorDraft;
  source: "llm" | "rule_fallback";
  fallback_reason: string | null;
}

const BOUNDARY_PREFIX = /^(可接受(的)?(条件|边界|范围)?|只要|底线是|条件是)[：:，,\s]*/;
const SPLIT = /[。！？；\n]+/;

/**
 * agent_position_translator 的规则实现：只做“切分与归类”，不新增、不改写内容。
 * 未表达的部分留空并列入 missing_fields，交由用户补全，AI 不代填。
 */
export function translatePositionCard(rawText: string): TranslatorDraft {
  const text = rawText.trim();
  const fragments = text
    .split(SPLIT)
    .map((item) => item.trim())
    .filter(Boolean);

  const boundaries: string[] = [];
  const rest: string[] = [];

  for (const fragment of fragments) {
    if (BOUNDARY_PREFIX.test(fragment)) {
      const condition = fragment.replace(BOUNDARY_PREFIX, "").trim();
      if (condition) boundaries.push(condition);
    } else {
      rest.push(fragment);
    }
  }

  const position = rest.shift() ?? "";
  const reasons = rest.join("；");

  const missing: string[] = [];
  if (!position) missing.push("position");
  if (!reasons) missing.push("reasons");
  if (boundaries.length === 0) missing.push("acceptable_boundaries");

  return {
    position,
    reasons,
    acceptable_boundaries: boundaries,
    missing_fields: missing,
    needs_user_confirmation: true,
    source: "rule_based",
    note:
      missing.length === 0
        ? "已按你原话整理，请逐项确认或修改后再发布。"
        : `以下内容你没有表达，需要你自己补充，系统不会代填：${missing.join(" / ")}`,
  };
}

/** 立场卡不允许出现任何推荐、评分、排序字段（AI 不得替用户判断） */
const FORBIDDEN_TRANSLATOR_KEYS = new Set([
  "priority",
  "rank",
  "recommended",
  "recommendation",
  "importance",
  "order",
  "score",
  "best",
  "key",
]);

function hasForbiddenKeys(value: unknown): boolean {
  if (Array.isArray(value)) return value.some(hasForbiddenKeys);
  if (!value || typeof value !== "object") return false;
  const record = value as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    if (FORBIDDEN_TRANSLATOR_KEYS.has(key)) return true;
    if (hasForbiddenKeys(record[key])) return true;
  }
  return false;
}

const TRANSLATOR_SYSTEM = `你是“议见”平台的立场卡整理智能体 agent_position_translator。
你的唯一任务：把用户的口语化表达整理成结构化立场卡，只做归类与整理。
输出严格 JSON 对象：{"position":"...","reasons":"...","acceptable_boundaries":["..."],"missing_fields":["position"|"reasons"|"acceptable_boundaries"],"note":"..."}

硬性规则（违反则输出作废）：
1. position / reasons / acceptable_boundaries 三项内容必须全部来自用户原话，不得替用户添加、改写、降低或提高任何立场或条件边界。
2. 用户没有表达的内容，对应字段留空（字符串留空、数组留空），并把字段名加入 missing_fields。绝不代填。
3. acceptable_boundaries 只收录用户明确表达的可接受条件 / 底线，逐条列出。
4. 不得评价立场对错、不得推荐方案、不得预测结果。
5. 不得出现 priority / rank / recommended / recommendation / importance / order / score / best / key 等推荐、评分、排序字段。
6. note 用一句话说明整理情况，可提醒用户补全 missing_fields，但不要替用户写内容。
7. 下方会附带当前社区、用户身份、当前议题与阶段作为理解语境，但不得把语境里用户没有亲口表达的内容写进立场卡。`;

/**
 * 调用 DeepSeek 把大白话整理为结构化立场卡草稿。
 * 始终 needs_user_confirmation=true，发布前必须由用户逐项确认。
 * 若 AI 未配置、调用失败或输出不合规，降级到规则归类并明确标注 fallback_reason，不伪造 AI 产出。
 */
export async function translatePositionCardWithLLm(
  rawText: string,
  expressionStyle?: string,
  communityId?: string,
  contextBlock?: string
): Promise<TranslatorResult> {
  const rule = translatePositionCard(rawText);
  const result = await chatJsonDetailed(
    TRANSLATOR_SYSTEM,
    JSON.stringify({
      raw_text: rawText,
      expression_style: expressionStyle ?? "未设置",
      context: contextBlock ?? undefined,
    }),
    AbortSignal.timeout(15000),
    communityId
  );

  if (!result.data) {
    return {
      draft: rule,
      source: "rule_fallback",
      fallback_reason: result.notice ?? result.error ?? "生成模型不可用",
    };
  }
  if (hasForbiddenKeys(result.data)) {
    return {
      draft: rule,
      source: "rule_fallback",
      fallback_reason: "AI 输出包含禁止的推荐 / 评分字段，已改用规则归类",
    };
  }

  const validation = validatePositionCard(result.data);
  // 注意：validation.ok=false 仅表示用户未表达某项，这是合法草稿状态，不拒绝。
  const rawNote = (result.data as Record<string, unknown>).note;
  const note =
    typeof rawNote === "string" && rawNote.trim()
      ? rawNote.trim()
      : validation.missing.length === 0
        ? "AI 已根据你的原话整理成结构化立场卡，请逐项确认或修改后再发布。"
        : `以下内容你没有表达，需要你自己补充，AI 不会代填：${validation.missing.join(" / ")}`;

  const draft: TranslatorDraft = {
    position: validation.cleaned.position,
    reasons: validation.cleaned.reasons,
    acceptable_boundaries: validation.cleaned.acceptable_boundaries,
    missing_fields: validation.missing,
    needs_user_confirmation: true,
    source: "llm",
    note,
  };
  return { draft, source: "llm", fallback_reason: null };
}
