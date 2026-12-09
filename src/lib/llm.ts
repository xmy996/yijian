import { hardenSystemPrompt, hasVerdictLanguage, stripControlTokens } from "./ai-guard.ts";

/** 生成模型（DeepSeek）客户端：仅服务端使用，密钥不下发前端 */
export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export function chatConfigured(): boolean {
  return Boolean(process.env.LLM_API_BASE_URL && process.env.LLM_API_KEY && process.env.LLM_MODEL);
}

export interface ChatJsonResult {
  configured: boolean;
  data: Record<string, unknown> | null;
  /** 不含密钥的可读错误原因，可安全返回前端用于提示 */
  error: string | null;
  httpStatus: number | null;
}

/**
 * 调用生成模型并解析 JSON 对象。
 * 与旧版 chatJson 的区别：失败时返回可读原因，而不是静默 null，便于前端明确告知“AI 未配置 / 调用失败”。
 */
export async function chatJsonDetailed(
  system: string,
  user: string,
  signal?: AbortSignal
): Promise<ChatJsonResult> {
  const base = process.env.LLM_API_BASE_URL;
  const key = process.env.LLM_API_KEY;
  const model = process.env.LLM_MODEL;
  if (!base || !key || !model) {
    return {
      configured: false,
      data: null,
      error: "生成模型未配置：请在服务端环境变量中设置 LLM_API_BASE_URL / LLM_API_KEY / LLM_MODEL",
      httpStatus: null,
    };
  }

  let response: Response;
  try {
    response = await fetch(`${base.replace(/\/$/, "")}/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
      body: JSON.stringify({
        model,
        temperature: 0,
        response_format: { type: "json_object" },
        // 安全护栏：系统提示词追加不可覆盖的平台铁律；用户素材剥离伪造的对话控制标记。
        messages: [
          { role: "system", content: hardenSystemPrompt(system) },
          { role: "user", content: stripControlTokens(user) },
        ] satisfies ChatMessage[],
      }),
      signal,
    });
  } catch (error) {
    return {
      configured: true,
      data: null,
      error: `生成模型调用异常：${error instanceof Error ? error.message : String(error)}`,
      httpStatus: null,
    };
  }

  if (!response.ok) {
    let detail = "";
    try {
      detail = await response.text();
    } catch {
      detail = "";
    }
    return {
      configured: true,
      data: null,
      error: `生成模型请求失败（HTTP ${response.status}）${detail ? `：${detail.slice(0, 240)}` : ""}`,
      httpStatus: response.status,
    };
  }

  const payload = (await response.json()) as { choices?: Array<{ message?: { content?: string } }> };
  const content = payload.choices?.[0]?.message?.content;
  if (!content) {
    return { configured: true, data: null, error: "生成模型未返回内容", httpStatus: response.status };
  }
  try {
    const data = JSON.parse(content) as Record<string, unknown>;
    // 输出兜底：即使被诱导，也不允许出现“谁赢谁输 / 谁对谁错”的裁决性措辞。
    const verdict = Object.values(data).some((value) =>
      typeof value === "string"
        ? hasVerdictLanguage(value)
        : Array.isArray(value)
          ? value.some((item) => hasVerdictLanguage(item))
          : false
    );
    if (verdict) {
      return {
        configured: true,
        data: null,
        error: "模型输出包含裁决性措辞，已被平台安全护栏拦截",
        httpStatus: response.status,
      };
    }
    return { configured: true, data, error: null, httpStatus: response.status };
  } catch {
    return {
      configured: true,
      data: null,
      error: `生成模型返回的不是合法 JSON：${content.slice(0, 160)}`,
      httpStatus: response.status,
    };
  }
}

/** 兼容旧调用方：成功返回对象，失败返回 null */
export async function chatJson(
  system: string,
  user: string,
  signal?: AbortSignal
): Promise<Record<string, unknown> | null> {
  const result = await chatJsonDetailed(system, user, signal);
  return result.data;
}
