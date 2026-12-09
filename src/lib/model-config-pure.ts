import { looksMasked } from "./encryption.ts";

/**
 * 模型配置的纯函数部分：表单清洗、补丁构造。
 * 无 @/ 依赖（仅相对导入 encryption.ts，后者只用 node:crypto），可在 node --test 直接单测。
 * DB 读写 / 加密落库在 src/lib/server/model-config.ts。
 */

export interface ModelConfigInput {
  llm_base_url?: string;
  llm_api_key?: string;
  llm_model?: string;
  embedding_base_url?: string;
  embedding_api_key?: string;
  embedding_model?: string;
}

/**
 * 把表单输入清洗成“只更新有意义字段”的补丁：
 *  - 空字符串 / 非字符串 / 纯空白 → 不纳入（不覆盖旧值）
 *  - api_key 字段若是掩码形态（含 … 或全 *）→ 忽略，防止把回显掩码当真实 key 存回去
 */
export function buildConfigPatch(input: ModelConfigInput): Record<string, string> {
  const patch: Record<string, string> = {};
  const norm = (value: unknown): string | null => {
    if (typeof value !== "string") return null;
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : null;
  };
  const fields: Array<keyof ModelConfigInput> = [
    "llm_base_url",
    "llm_api_key",
    "llm_model",
    "embedding_base_url",
    "embedding_api_key",
    "embedding_model",
  ];
  for (const field of fields) {
    const value = norm(input[field]);
    if (!value) continue;
    if ((field === "llm_api_key" || field === "embedding_api_key") && looksMasked(value)) {
      continue;
    }
    patch[field] = value;
  }
  return patch;
}
