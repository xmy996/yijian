import { createAdminClient } from "../supabase/admin.ts";
import { encrypt, decrypt, maskKey } from "../encryption.ts";
import { buildConfigPatch, type ModelConfigInput } from "../model-config-pure.ts";

export type { ModelConfigInput };

/**
 * 社区级 BYOK 配置读写。
 * 安全边界：
 *  - getMaskedModelConfig：只返回 has_xxx_key + xxx_key_masked，绝不明文。
 *  - getDecryptedModelConfig：仅服务端内部（llm.ts / test 接口）调用，返回明文 key。
 *  - upsertModelConfig：空字符串/未传字段不覆盖旧值；掩码形态拒绝写入。
 */

const SELECT_COLS =
  "community_id, llm_base_url, llm_api_key, llm_model, embedding_base_url, embedding_api_key, embedding_model, updated_at";

export interface DecryptedModelConfig {
  community_id: string;
  llm_base_url: string | null;
  llm_api_key: string | null;
  llm_model: string | null;
  embedding_base_url: string | null;
  embedding_api_key: string | null;
  embedding_model: string | null;
}

export interface MaskedModelConfig {
  community_id: string;
  llm_base_url: string | null;
  llm_model: string | null;
  has_llm_key: boolean;
  llm_key_masked: string | null;
  embedding_base_url: string | null;
  embedding_model: string | null;
  has_embedding_key: boolean;
  embedding_key_masked: string | null;
  updated_at: string | null;
}

type RawRow = {
  community_id: string;
  llm_base_url: string | null;
  llm_api_key: string | null;
  llm_model: string | null;
  embedding_base_url: string | null;
  embedding_api_key: string | null;
  embedding_model: string | null;
  updated_at: string | null;
};

// 解密配置短时缓存（60s）：同一请求多次 LLM 调用不重复查库；更新后主动失效。
const decryptedCache = new Map<string, { value: DecryptedModelConfig | null; expires: number }>();
const CACHE_TTL_MS = 60_000;

export function clearModelConfigCache(communityId?: string): void {
  if (communityId) decryptedCache.delete(communityId);
  else decryptedCache.clear();
}

async function fetchRawRow(communityId: string): Promise<RawRow | null> {
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("community_model_configs")
    .select(SELECT_COLS)
    .eq("community_id", communityId)
    .maybeSingle();
  if (error || !data) return null;
  return data as RawRow;
}

function rowToDecrypted(row: RawRow | null): DecryptedModelConfig | null {
  if (!row) return null;
  return {
    community_id: row.community_id,
    llm_base_url: row.llm_base_url ?? null,
    llm_api_key: row.llm_api_key ? decrypt(row.llm_api_key) : null,
    llm_model: row.llm_model ?? null,
    embedding_base_url: row.embedding_base_url ?? null,
    embedding_api_key: row.embedding_api_key ? decrypt(row.embedding_api_key) : null,
    embedding_model: row.embedding_model ?? null,
  };
}

export async function getDecryptedModelConfig(communityId: string): Promise<DecryptedModelConfig | null> {
  const cached = decryptedCache.get(communityId);
  if (cached && cached.expires > Date.now()) return cached.value;
  const value = rowToDecrypted(await fetchRawRow(communityId));
  decryptedCache.set(communityId, { value, expires: Date.now() + CACHE_TTL_MS });
  return value;
}

export async function getMaskedModelConfig(communityId: string): Promise<MaskedModelConfig> {
  const row = await fetchRawRow(communityId);
  const empty: MaskedModelConfig = {
    community_id: communityId,
    llm_base_url: null,
    llm_model: null,
    has_llm_key: false,
    llm_key_masked: null,
    embedding_base_url: null,
    embedding_model: null,
    has_embedding_key: false,
    embedding_key_masked: null,
    updated_at: null,
  };
  if (!row) return empty;
  const llmKey = row.llm_api_key ? decrypt(row.llm_api_key) : null;
  const embKey = row.embedding_api_key ? decrypt(row.embedding_api_key) : null;
  return {
    community_id: communityId,
    llm_base_url: row.llm_base_url ?? null,
    llm_model: row.llm_model ?? null,
    has_llm_key: Boolean(llmKey),
    llm_key_masked: llmKey ? maskKey(llmKey) : null,
    embedding_base_url: row.embedding_base_url ?? null,
    embedding_model: row.embedding_model ?? null,
    has_embedding_key: Boolean(embKey),
    embedding_key_masked: embKey ? maskKey(embKey) : null,
    updated_at: row.updated_at ?? null,
  };
}

// buildConfigPatch / ModelConfigInput 已抽至 @/lib/model-config-pure（纯函数，可单测），此处通过 import 复用。

export interface UpsertResult {
  changed_fields: string[];
  has_new_llm_key: boolean;
  has_new_embedding_key: boolean;
}

export async function upsertModelConfig(
  admin: ReturnType<typeof createAdminClient>,
  communityId: string,
  actorId: string,
  input: ModelConfigInput
): Promise<UpsertResult> {
  const patch = buildConfigPatch(input);
  const changedFields = Object.keys(patch);

  // 加密密钥字段
  const row: Record<string, unknown> = { community_id: communityId, updated_at: new Date().toISOString() };
  let hasNewLlmKey = false;
  let hasNewEmbeddingKey = false;
  for (const [key, value] of Object.entries(patch)) {
    if (key === "llm_api_key") {
      row.llm_api_key = encrypt(value);
      hasNewLlmKey = true;
    } else if (key === "embedding_api_key") {
      row.embedding_api_key = encrypt(value);
      hasNewEmbeddingKey = true;
    } else {
      row[key] = value;
    }
  }

  if (changedFields.length > 0) {
    const { error } = await admin
      .from("community_model_configs")
      .upsert(row, { onConflict: "community_id" });
    if (error) throw error;
    clearModelConfigCache(communityId);
  }

  // 留痕：只记录改了哪些字段 + 是否换了密钥，绝不记录密钥值或 base_url 之外的敏感信息
  await admin.from("audit_logs").insert({
    actor_id: actorId,
    action: "model_config_updated",
    target_type: "community",
    target_id: communityId,
    metadata: {
      community_id: communityId,
      changed_fields: changedFields,
      has_new_llm_key: hasNewLlmKey,
      has_new_embedding_key: hasNewEmbeddingKey,
    },
  });

  return {
    changed_fields: changedFields,
    has_new_llm_key: hasNewLlmKey,
    has_new_embedding_key: hasNewEmbeddingKey,
  };
}

/** 清空本社区 BYOK 配置，回到平台默认模型（用于清理失效/测试配置）。 */
export async function clearModelConfig(
  admin: ReturnType<typeof createAdminClient>,
  communityId: string,
  actorId: string
): Promise<void> {
  const { error } = await admin.from("community_model_configs").delete().eq("community_id", communityId);
  if (error) throw error;
  clearModelConfigCache(communityId);
  await admin.from("audit_logs").insert({
    actor_id: actorId,
    action: "model_config_cleared",
    target_type: "community",
    // audit_logs.target_id 是 uuid；社区 id 可能不是 uuid，放 metadata
    target_id: null,
    metadata: { community_id: communityId },
  });
}

export interface ConnectionTestResult {
  ok: boolean;
  status: number | null;
  error: string | null;
  model: string | null;
  latency_ms: number | null;
}

/** 用给定配置发一个最小请求，验证 Key 与 Base URL 是否有效（不写库）。 */
export async function testModelConnection(input: {
  base_url: string;
  api_key: string;
  model: string;
}): Promise<ConnectionTestResult> {
  const base = input.base_url.trim().replace(/\/$/, "");
  const key = input.api_key.trim();
  const model = input.model.trim();
  if (!base || !key || !model) {
    return { ok: false, status: null, error: "Base URL / API Key / Model 三项都不能为空", model: model || null, latency_ms: null };
  }
  const started = Date.now();
  try {
    const response = await fetch(`${base}/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
      body: JSON.stringify({
        model,
        messages: [{ role: "user", content: "hi" }],
        max_tokens: 5,
        temperature: 0,
      }),
    });
    const latency = Date.now() - started;
    if (!response.ok) {
      let detail = "";
      try {
        detail = await response.text();
      } catch {
        detail = "";
      }
      const short = detail.slice(0, 200);
      let error = `请求失败（HTTP ${response.status}）`;
      if (response.status === 401) error = "API Key 无效或已过期（401 Unauthorized）";
      else if (response.status === 402) error = "账户余额不足或未开通（402）";
      else if (response.status === 404) error = `Base URL 或模型名有误（404）：${base}/chat/completions`;
      else if (response.status === 429) error = "触发限流（429），请稍后再试";
      if (short) error += `：${short}`;
      return { ok: false, status: response.status, error, model, latency_ms: latency };
    }
    return { ok: true, status: response.status, error: null, model, latency_ms: latency };
  } catch (error) {
    return {
      ok: false,
      status: null,
      error: `无法连接到 ${base}：${error instanceof Error ? error.message : String(error)}`,
      model,
      latency_ms: Date.now() - started,
    };
  }
}
