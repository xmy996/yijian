import type { DivergenceNode, DivergenceType } from "./framing.ts";
import { chatJsonDetailed } from "../llm.ts";

export type ConvergenceLabel = "principle_conflict" | "exchangeable" | "info_gap";

export interface ConvergenceCardInput {
  id: string;
  author_name: string;
  position: string;
  boundaries: string[];
}

export interface ConvergenceSignal {
  description: string;
  divergence_type: DivergenceType;
  signal: ConvergenceLabel;
  rationale: string;
}

export interface ConvergenceSummary {
  total: number;
  principle_conflict: number;
  exchangeable: number;
  info_gap: number;
}

export interface ConvergenceResult {
  signals: ConvergenceSignal[];
  summary: ConvergenceSummary;
  note: string;
}

/**
 * agent_convergence_evaluator：给出分歧的“结构标签”，不评分、不排序、不建议谁让步。
 * 标签含义：
 * - principle_conflict：原则性分歧，需相关方说明底线来源
 * - exchangeable：分配性分歧且已出现多条条件边界，存在条件交换空间
 * - info_gap：信息缺失或条件不足，补齐前难以推进
 */
export function evaluateConvergence(input: {
  nodes: Array<Pick<DivergenceNode, "description" | "divergence_type">>;
  cards: ConvergenceCardInput[];
}): ConvergenceResult {
  const conditionCount = new Set(
    input.cards.flatMap((card) => card.boundaries.map((item) => item.trim()).filter(Boolean))
  ).size;

  const signals: ConvergenceSignal[] = input.nodes.map((node) => {
    if (node.divergence_type === "principle") {
      return {
        description: node.description,
        divergence_type: node.divergence_type,
        signal: "principle_conflict",
        rationale: "该分歧属于原则性问题，需要相关方说明底线来源，不能由系统代为裁决。",
      };
    }
    if (node.divergence_type === "missing_info") {
      return {
        description: node.description,
        divergence_type: node.divergence_type,
        signal: "info_gap",
        rationale: "关键事实尚未核实，补齐信息前难以继续推进。",
      };
    }
    if (conditionCount >= 2) {
      return {
        description: node.description,
        divergence_type: node.divergence_type,
        signal: "exchangeable",
        rationale: `已出现 ${conditionCount} 条不同的条件边界，存在条件交换的讨论空间。`,
      };
    }
    return {
      description: node.description,
      divergence_type: node.divergence_type,
      signal: "info_gap",
      rationale: "可交换的条件边界不足，暂时无法判断是否存在交换空间。",
    };
  });

  const summary: ConvergenceSummary = {
    total: signals.length,
    principle_conflict: signals.filter((item) => item.signal === "principle_conflict").length,
    exchangeable: signals.filter((item) => item.signal === "exchangeable").length,
    info_gap: signals.filter((item) => item.signal === "info_gap").length,
  };

  return {
    signals,
    summary,
    note: "以上只是分歧结构与可讨论性的标签，不评价任何一方立场，不排序，不建议谁让步，也不代表系统已作出判断。",
  };
}

export interface StressQuestion {
  focus: string;
  question: string;
}

export interface StressTestResult {
  disclaimer: string;
  questions: StressQuestion[];
  conditions: string[];
  note: string;
}

/**
 * “压力测试”：帮用户检查自己的立场是否可被追问，而不是判定立场对错。
 * 输出全部是问题，不给结论、不给建议、不比较参与者。
 */
export function buildStressTest(input: {
  card: ConvergenceCardInput;
  signals: ConvergenceSignal[];
}): StressTestResult {
  const questions: StressQuestion[] = [];

  for (const signal of input.signals.slice(0, 4)) {
    if (signal.signal === "principle_conflict") {
      questions.push({
        focus: signal.description,
        question: `如果其他相关方从原则上不接受「${signal.description}」，你希望用哪些事实或规则继续讨论？`,
      });
    } else if (signal.signal === "exchangeable") {
      questions.push({
        focus: signal.description,
        question: `在「${signal.description}」上，你的条件是否写清了可接受区间？如果对方要求调整，你的上下限分别是什么？`,
      });
    } else {
      questions.push({
        focus: signal.description,
        question: `关于「${signal.description}」，目前最缺哪一条关键事实？由谁可以提供并核实？`,
      });
    }
  }

  for (const boundary of input.card.boundaries.slice(0, 2)) {
    questions.push({
      focus: boundary,
      question: `你的条件「${boundary}」是否可以被量化或验证？如果没有达成，你希望怎样记录分歧？`,
    });
  }

  return {
    disclaimer: "以下问题只用于检查你自己的立场是否经得起追问，不代表系统对错判断，也不代表系统建议你让步。",
    questions: questions.slice(0, 6),
    conditions: input.card.boundaries,
    note: "你可以选择回答、修改立场卡，或保持原样。是否调整完全由你决定。",
  };
}

/** 当前用户的议见分身偏好，用于让追问更有针对性 */
export interface StressProfileInput {
  value_tags: string[];
  concern_domains: string[];
  expression_style: string;
}

export interface StressLlmResult {
  result: StressTestResult;
  source: "llm" | "rule_fallback";
  fallback_reason: string | null;
}

const FORBIDDEN_STRESS_KEYS = new Set([
  "priority",
  "rank",
  "recommended",
  "recommendation",
  "importance",
  "order",
  "score",
  "best",
  "key",
  "conclusion",
  "verdict",
  "advice",
  "suggestion",
]);

function hasForbiddenStressKeys(value: unknown): boolean {
  if (Array.isArray(value)) return value.some(hasForbiddenStressKeys);
  if (!value || typeof value !== "object") return false;
  const record = value as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    if (FORBIDDEN_STRESS_KEYS.has(key)) return true;
    if (hasForbiddenStressKeys(record[key])) return true;
  }
  return false;
}

const STRESS_SYSTEM = `你是“议见”平台的立场压力测试助手。
你的唯一任务：针对用户自己的立场卡，生成一组追问问题，帮助用户审视自己的立场是否经得起推敲。
输出严格 JSON：{"questions":[{"focus":"分歧点或用户条件的原文","question":"具体追问"}],"disclaimer":"...","note":"..."}

硬性规则（违反则输出作废）：
1. 全部输出都必须是开放式追问，不得下结论、不得评价立场对错、不得建议用户让步或接受对方条件、不得推荐方案。
2. 生成 4-6 个问题，每个问题聚焦一个具体分歧点或用户自己的条件边界，focus 写该分歧点或条件的原文。
3. 必须结合用户的价值偏好（profile.value_tags）设计针对性问题。例如用户重视“公平优先”，可追问：若某方案导致低层住户分摊比例变高，你是否仍能接受；重视“风险谨慎”，可追问在哪些安全指标未达标时你会否决。
4. 表达风格（profile.expression_style）只影响提问措辞，不改变问题的中立性。
5. 严禁出现 priority / rank / recommended / recommendation / importance / order / score / best / key / conclusion / verdict / advice / suggestion 等判断、推荐、结论字段。
6. disclaimer 固定说明这些问题只用于自我审视，不代表系统判断；note 说明是否调整完全由用户决定。`;

/**
 * 结合用户议见分身偏好生成针对性追问。AI 不可用或输出不合规时回退到规则版 buildStressTest，
 * 并标注 fallback_reason，绝不伪造“AI 已生成”。
 */
export async function buildStressTestWithLLm(
  input: {
    card: ConvergenceCardInput;
    signals: ConvergenceSignal[];
    profile: StressProfileInput;
  },
  communityId?: string
): Promise<StressLlmResult> {
  const fallback = buildStressTest({ card: input.card, signals: input.signals });

  const result = await chatJsonDetailed(
    STRESS_SYSTEM,
    JSON.stringify({
      user_position: input.card.position,
      user_boundaries: input.card.boundaries,
      divergence_signals: input.signals.map((signal) => ({
        description: signal.description,
        divergence_type: signal.divergence_type,
        signal: signal.signal,
      })),
      profile: {
        value_tags: input.profile.value_tags,
        concern_domains: input.profile.concern_domains,
        expression_style: input.profile.expression_style,
      },
    }),
    undefined,
    communityId
  );

  if (!result.data) {
    return {
      result: fallback,
      source: "rule_fallback",
      fallback_reason: result.notice ?? result.error ?? "生成模型不可用",
    };
  }
  if (hasForbiddenStressKeys(result.data)) {
    return {
      result: fallback,
      source: "rule_fallback",
      fallback_reason: "AI 输出包含判断 / 推荐 / 结论字段，已改用规则版追问",
    };
  }

  const record = result.data as Record<string, unknown>;
  const rawQuestions = record.questions;
  if (!Array.isArray(rawQuestions) || rawQuestions.length < 4 || rawQuestions.length > 6) {
    return {
      result: fallback,
      source: "rule_fallback",
      fallback_reason: "AI 生成的问题数量不在 4-6 个之间，已改用规则版追问",
    };
  }

  const questions: StressQuestion[] = [];
  for (const item of rawQuestions) {
    const entry = item && typeof item === "object" ? (item as Record<string, unknown>) : null;
    const focus = typeof entry?.focus === "string" ? entry.focus.trim() : "";
    const question = typeof entry?.question === "string" ? entry.question.trim() : "";
    if (!focus || !question) {
      return {
        result: fallback,
        source: "rule_fallback",
        fallback_reason: "AI 生成的问题缺少 focus 或 question，已改用规则版追问",
      };
    }
    questions.push({ focus, question });
  }

  const disclaimer =
    typeof record.disclaimer === "string" && record.disclaimer.trim()
      ? record.disclaimer.trim()
      : fallback.disclaimer;
  const note = typeof record.note === "string" && record.note.trim() ? record.note.trim() : fallback.note;

  return {
    result: { disclaimer, questions, conditions: input.card.boundaries, note },
    source: "llm",
    fallback_reason: null,
  };
}
