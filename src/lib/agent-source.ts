/**
 * 第七十/七十一阶段：智能体回复来源与兜底提示（纯函数，客户端/服务端/单测共用）。
 * 目标：用户能一眼分辨这条回复是真实模型生成、规则版兜底还是确定性模板，
 * 并知道本次调用用的是社区自带 BYOK 还是平台默认模型；失败归因必须与真实原因一致。
 */

export type AgentReplySource = "ai" | "rule_fallback" | "template";
export type AgentReplyProvider = "community" | "platform" | "rule" | "template";
export type StrongIntent = "kb_query" | "precedent_lookup" | "fidelity_check" | null;

/** 分支①：未配置 BYOK（走平台默认）且平台默认失败 / 未配置 */
export const BYOK_REQUIRED_MESSAGE = "平台默认模型不可用，建议社区管理员在系统设置配置 BYOK。";
/** 分支②：已配置 BYOK，但 BYOK 鉴权失败 / 超时 / 不可达，而平台默认仍有配置 */
export const COMMUNITY_BYOK_FAILED_MESSAGE =
  "本社区配置的模型不可用，请检查 API Key / Base URL / 网络；可临时切回平台默认。";
/** 分支③：已配置 BYOK 且 BYOK 失败，同时平台默认也不可用 */
export const BOTH_MODELS_FAILED_MESSAGE =
  "本社区配置的模型与平台默认模型均不可用：请检查本社区 BYOK 的 API Key / Base URL / 网络，并联系平台管理员检查默认模型额度与配置。";

export function providerLabel(provider?: string | null): string {
  switch (provider) {
    case "community":
      return "本社区模型";
    case "platform":
      return "平台默认模型";
    case "template":
      return "模板";
    default:
      return "规则兜底";
  }
}

/** 回复气泡小字：第一行告诉用户“AI 生成 / 规则版兜底 / 模板”，并标注费用归属 */
export function sourceLabel(
  source?: AgentReplySource | null,
  provider?: AgentReplyProvider | string | null
): string {
  if (source === "ai") return `AI 生成 · ${providerLabel(provider)}`;
  if (source === "rule_fallback") return "规则版兜底 · 可能不够贴合";
  return "模板 · 确定性结构";
}

/** 兼容 companion / 翻译官等已有 source 命名（llm / rule_fallback / community_memory） */
export function sourceDescriptor(
  result: { source?: string | null; provider?: string | null } | null | undefined
): string {
  const src = result?.source;
  if (src === "ai" || src === "llm") return `AI 生成 · ${providerLabel(result?.provider)}`;
  if (src === "community_memory") return "模板 · 本社区真实归档";
  if (src === "rule_fallback") return "规则版兜底 · 可能不够贴合";
  return "模板 · 确定性结构";
}

/**
 * 只有明确的强意图才允许跳过 LLM 直接用确定性数据回答（查依据 / 看判例 / 我的履约）。
 * 其余自由输入一律把原文 + 当前上下文交给 LLM，不能被关键词路由提前截断。
 */
export function strongIntentOf(message: string): StrongIntent {
  const text = (message ?? "").trim();
  if (!text) return null;
  if (/(看判例|查判例|找判例|相似判例|本小区判例|判例)/.test(text)) return "precedent_lookup";
  if (/(查依据|政策依据|查政策|查法规|查条例|政策规定|法规规定|什么规定|依据是什么|有没有依据|条文)/.test(text)) {
    return "kb_query";
  }
  if (/(我的履约|履约情况|履约进度|承诺履约|我的承诺|我答应|我的任务进度|我的任务|兑现率)/.test(text)) {
    return "fidelity_check";
  }
  return null;
}

export interface LlmFailureLike {
  configured?: boolean;
  error?: string | null;
  errorCode?: string | null;
  /** 实际尝试的配置来源：community = 已配置 BYOK 且本次走 BYOK；platform / unconfigured = 走平台默认或未配置 */
  source?: string | null;
}

export interface FailureNoticeOptions {
  /** 平台默认模型是否仍可用（.env 配置齐全） */
  platformConfigured?: boolean;
}

/**
 * 三分支失败归因（第七十一阶段修正）：
 * 1) 未配置 BYOK + 平台默认失败 → 平台默认不可用，建议配置 BYOK；
 * 2) 已配置 BYOK + BYOK 失败 → 本社区配置的模型不可用，检查 Key / Base URL / 网络；
 * 3) 已配置 BYOK + BYOK 失败 + 平台默认也不可用 → 明确列出两者都失败。
 */
export function failureNotice(result: LlmFailureLike, options: FailureNoticeOptions = {}): string {
  const code = result.errorCode ?? "";
  const transportFailure =
    result.configured === false ||
    code === "AI_NOT_CONFIGURED" ||
    code === "AI_UNAUTHORIZED" ||
    code === "AI_INSUFFICIENT_BALANCE" ||
    code === "AI_RATE_LIMITED" ||
    code === "AI_UNAVAILABLE";
  if (!transportFailure) {
    return result.error ? `AI 生成失败：${result.error}` : "AI 暂时不可用";
  }
  if (result.source === "community") {
    if (options.platformConfigured === false) return BOTH_MODELS_FAILED_MESSAGE;
    return COMMUNITY_BYOK_FAILED_MESSAGE;
  }
  return BYOK_REQUIRED_MESSAGE;
}

export function fallbackPrefix(notice: string): string {
  return `${notice}当前是规则版兜底，可能不够贴合。`;
}

export function providerFromOutcome(source: string | null | undefined): AgentReplyProvider {
  if (source === "community") return "community";
  if (source === "platform") return "platform";
  return "rule";
}
