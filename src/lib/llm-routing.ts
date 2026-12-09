/**
 * 纯路由逻辑：根据社区自带配置 / 平台默认配置，选择实际生效的 LLM / Embedding 端点。
 * 零运行时依赖（无 @/ 导入），可在 node --test 中直接单测。
 */

/** AI 不可用时前端展示的统一提示（用户指定文案） */
export const AI_UNAVAILABLE_MESSAGE =
  "当前社区未配置有效的 AI 模型，或平台额度已耗尽。请主持人前往治理台配置自带的 API Key。";

export type AiErrorCode =
  | "AI_NOT_CONFIGURED"
  | "AI_UNAUTHORIZED"
  | "AI_INSUFFICIENT_BALANCE"
  | "AI_RATE_LIMITED"
  | "AI_UNAVAILABLE";

export interface DecryptedModelConfigLike {
  llm_base_url: string | null;
  llm_api_key: string | null;
  llm_model: string | null;
  embedding_base_url: string | null;
  embedding_api_key: string | null;
  embedding_model: string | null;
}

export interface ResolvedLlmConfig {
  base: string;
  key: string;
  model: string;
  source: "community" | "platform";
}

/** 平台默认配置是否齐全 */
export function platformChatConfigured(): boolean {
  return Boolean(process.env.LLM_API_BASE_URL && process.env.LLM_API_KEY && process.env.LLM_MODEL);
}

/**
 * 社区三项（base_url / api_key / model）齐全 → 用社区自带；否则降级平台默认；都没有 → null。
 * 纯函数（依赖 process.env）。
 */
export function selectLlmConfig(
  community: DecryptedModelConfigLike | null
): ResolvedLlmConfig | null {
  if (community && community.llm_base_url && community.llm_api_key && community.llm_model) {
    return {
      base: community.llm_base_url,
      key: community.llm_api_key,
      model: community.llm_model,
      source: "community",
    };
  }
  const base = process.env.LLM_API_BASE_URL;
  const key = process.env.LLM_API_KEY;
  const model = process.env.LLM_MODEL;
  if (!base || !key || !model) return null;
  return { base, key, model, source: "platform" };
}

export function selectEmbeddingConfig(
  community: DecryptedModelConfigLike | null
): ResolvedLlmConfig | null {
  if (
    community &&
    community.embedding_base_url &&
    community.embedding_api_key &&
    community.embedding_model
  ) {
    return {
      base: community.embedding_base_url,
      key: community.embedding_api_key,
      model: community.embedding_model,
      source: "community",
    };
  }
  const base = process.env.EMBEDDING_API_BASE_URL;
  const key = process.env.EMBEDDING_API_KEY;
  const model = process.env.EMBEDDING_MODEL;
  if (!base || !key || !model) return null;
  return { base, key, model, source: "platform" };
}

export function errorCodeForStatus(status: number): AiErrorCode {
  if (status === 401) return "AI_UNAUTHORIZED";
  if (status === 402) return "AI_INSUFFICIENT_BALANCE";
  if (status === 429) return "AI_RATE_LIMITED";
  return "AI_UNAVAILABLE";
}

export interface ChatResultLike {
  configured: boolean;
  errorCode: AiErrorCode | null;
}

/** 判断结果是否属于“AI 不可用”，供上层决定是否展示统一提示 */
export function isAiUnavailable(result: ChatResultLike): boolean {
  return (
    result.errorCode === "AI_NOT_CONFIGURED" ||
    result.errorCode === "AI_UNAUTHORIZED" ||
    result.errorCode === "AI_INSUFFICIENT_BALANCE" ||
    result.errorCode === "AI_RATE_LIMITED" ||
    (result.errorCode === "AI_UNAVAILABLE" && !result.configured)
  );
}
