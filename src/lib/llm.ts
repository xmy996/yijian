import { hardenSystemPrompt, hasVerdictLanguage, stripControlTokens } from "./ai-guard.ts";
import { getDecryptedModelConfig, type DecryptedModelConfig } from "./server/model-config.ts";
import {
  AI_UNAVAILABLE_MESSAGE,
  selectLlmConfig,
  isAiUnavailable,
  errorCodeForStatus,
  platformChatConfigured,
  type AiErrorCode,
  type ResolvedLlmConfig,
} from "./llm-routing.ts";
import { failureNotice } from "./agent-source.ts";

/** 生成模型（OpenAI 兼容格式）客户端：仅服务端使用，密钥不下发前端 */
export type ChatContent =
  | string
  | Array<
      | { type: "text"; text: string }
      | { type: "image_url"; image_url: { url: string } }
    >;

export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: ChatContent;
}

export { AI_UNAVAILABLE_MESSAGE, isAiUnavailable };
export type { AiErrorCode };

/** 平台默认配置是否齐全（无社区配置时的降级判断） */
export function chatConfigured(): boolean {
  return platformChatConfigured();
}

export interface ChatJsonResult {
  configured: boolean;
  data: Record<string, unknown> | null;
  /** 不含密钥的可读错误原因，可安全返回前端用于提示 */
  error: string | null;
  httpStatus: number | null;
  /** 传输/鉴权/额度类错误码；内容类错误（JSON 不合法、裁决措辞）为 null */
  errorCode: AiErrorCode | null;
  /** 实际使用的配置来源，便于排查走的是社区自带还是平台默认 */
  source: "community" | "platform" | "unconfigured";
  /** 第七十一阶段：统一的三分支失败提示（BYOK 失败不再误报成平台默认不可用） */
  notice?: string | null;
}

/**
 * 调用生成模型并解析 JSON 对象。
 * 失败时返回可读原因 + 错误码，便于前端明确告知“AI 未配置 / 调用失败”。
 *
 * @param communityId 传入后，会先查该社区有无自带模型配置（BYOK）；无则降级平台默认。
 */
export async function chatJsonDetailed(
  system: string,
  user: string,
  signal?: AbortSignal,
  communityId?: string,
  /** 可选的图片 URL 列表：用于签字表等视觉识别场景；为空时与纯文本调用完全一致 */
  imageUrls?: string[]
): Promise<ChatJsonResult> {
  // 1. 动态路由：社区自带优先，平台默认兜底
  let community: DecryptedModelConfig | null = null;
  if (communityId) {
    try {
      community = await getDecryptedModelConfig(communityId);
    } catch {
      community = null;
    }
  }
  const resolved: ResolvedLlmConfig | null = selectLlmConfig(community);
  if (!resolved) {
    const error = "未找到可用的模型配置（本社区未配置 BYOK，平台默认模型也不可用）";
    return {
      configured: false,
      data: null,
      error,
      httpStatus: null,
      errorCode: "AI_NOT_CONFIGURED",
      source: "unconfigured",
      notice: failureNotice(
        { configured: false, error, errorCode: "AI_NOT_CONFIGURED", source: community ? "community" : "unconfigured" },
        { platformConfigured: platformChatConfigured() }
      ),
    };
  }

  let response: Response;
  try {
    response = await fetch(`${resolved.base.replace(/\/$/, "")}/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${resolved.key}` },
      body: JSON.stringify({
        model: resolved.model,
        temperature: 0,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: hardenSystemPrompt(system) },
          {
            role: "user",
            content:
              imageUrls && imageUrls.length > 0
                ? [
                    { type: "text" as const, text: stripControlTokens(user) },
                    ...imageUrls.slice(0, 4).map((url) => ({
                      type: "image_url" as const,
                      image_url: { url },
                    })),
                  ]
                : stripControlTokens(user),
          },
        ] satisfies ChatMessage[],
      }),
      signal,
    });
  } catch (error) {
    const failureText = `生成模型调用异常：${error instanceof Error ? error.message : String(error)}`;
    return {
      configured: true,
      data: null,
      error: failureText,
      httpStatus: null,
      errorCode: "AI_UNAVAILABLE",
      source: resolved.source,
      notice: failureNotice(
        { configured: true, error: failureText, errorCode: "AI_UNAVAILABLE", source: resolved.source },
        { platformConfigured: platformChatConfigured() }
      ),
    };
  }

  if (!response.ok) {
    let detail = "";
    try {
      detail = await response.text();
    } catch {
      detail = "";
    }
    const errorCode = errorCodeForStatus(response.status);
    const failureText =
      errorCode === "AI_UNAUTHORIZED"
        ? `API Key 无效或已过期（HTTP ${response.status}）`
        : errorCode === "AI_INSUFFICIENT_BALANCE"
          ? `模型账户额度不足（HTTP ${response.status}）`
          : errorCode === "AI_RATE_LIMITED"
            ? `模型请求过于频繁（HTTP ${response.status}）`
            : `生成模型请求失败（HTTP ${response.status}）${detail ? `：${detail.slice(0, 240)}` : ""}`;
    return {
      configured: true,
      data: null,
      error: failureText,
      httpStatus: response.status,
      errorCode,
      source: resolved.source,
      notice: failureNotice(
        { configured: true, error: failureText, errorCode, source: resolved.source },
        { platformConfigured: platformChatConfigured() }
      ),
    };
  }

  const payload = (await response.json()) as { choices?: Array<{ message?: { content?: string } }> };
  const content = payload.choices?.[0]?.message?.content;
  if (!content) {
    const failureText = "生成模型未返回内容";
    return {
      configured: true,
      data: null,
      error: failureText,
      httpStatus: response.status,
      errorCode: null,
      source: resolved.source,
      notice: failureNotice(
        { configured: true, error: failureText, errorCode: null, source: resolved.source },
        { platformConfigured: platformChatConfigured() }
      ),
    };
  }
  try {
    const data = JSON.parse(content) as Record<string, unknown>;
    const verdict = Object.values(data).some((value) =>
      typeof value === "string"
        ? hasVerdictLanguage(value)
        : Array.isArray(value)
          ? value.some((item) => hasVerdictLanguage(item))
          : false
    );
    if (verdict) {
      const failureText = "模型输出包含裁决性措辞，已被平台安全护栏拦截";
      return {
        configured: true,
        data: null,
        error: failureText,
        httpStatus: response.status,
        errorCode: null,
        source: resolved.source,
        notice: failureNotice(
          { configured: true, error: failureText, errorCode: null, source: resolved.source },
          { platformConfigured: platformChatConfigured() }
        ),
      };
    }
    return { configured: true, data, error: null, httpStatus: response.status, errorCode: null, source: resolved.source, notice: null };
  } catch {
    const failureText = `生成模型返回的不是合法 JSON：${content.slice(0, 160)}`;
    return {
      configured: true,
      data: null,
      error: failureText,
      httpStatus: response.status,
      errorCode: null,
      source: resolved.source,
      notice: failureNotice(
        { configured: true, error: failureText, errorCode: null, source: resolved.source },
        { platformConfigured: platformChatConfigured() }
      ),
    };
  }
}

/** 兼容旧调用方：成功返回对象，失败返回 null */
export async function chatJson(
  system: string,
  user: string,
  signal?: AbortSignal,
  communityId?: string
): Promise<Record<string, unknown> | null> {
  const result = await chatJsonDetailed(system, user, signal, communityId);
  return result.data;
}
