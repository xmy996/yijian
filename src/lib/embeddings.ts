import { getDecryptedModelConfig, type DecryptedModelConfig } from "./server/model-config.ts";
import { selectEmbeddingConfig } from "./llm-routing.ts";

/**
 * Embedding 客户端：与生成模型完全独立（不同 base_url / key）。
 * 默认供应商为硅基流动 BAAI/bge-m3，1024 维，对应迁移 0005。
 *
 * BYOK 路由：传入 communityId 后优先用社区自带的 embedding 配置，否则降级平台默认。
 * 维度校验固定为 1024（与 kb_entries.embedding 列一致）：
 * 若社区模型输出维度不符，返回 null —— 知识库检索降级但不写坏向量、不崩溃。
 */
export function embeddingConfigured(): boolean {
  return Boolean(
    process.env.EMBEDDING_API_BASE_URL && process.env.EMBEDDING_API_KEY && process.env.EMBEDDING_MODEL
  );
}

export async function embedQuery(text: string, communityId?: string): Promise<number[] | null> {
  let community: DecryptedModelConfig | null = null;
  if (communityId) {
    try {
      community = await getDecryptedModelConfig(communityId);
    } catch {
      community = null;
    }
  }
  const resolved = selectEmbeddingConfig(community);
  if (!resolved) return null;

  const dimensions = Number(process.env.EMBEDDING_DIMENSIONS ?? 1024);

  try {
    const response = await fetch(`${resolved.base.replace(/\/$/, "")}/embeddings`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${resolved.key}` },
      body: JSON.stringify({ model: resolved.model, input: text, encoding_format: "float" }),
    });
    if (!response.ok) return null;
    const payload = (await response.json()) as { data?: Array<{ embedding?: number[] }> };
    const embedding = payload.data?.[0]?.embedding;
    return Array.isArray(embedding) && embedding.length === dimensions ? embedding : null;
  } catch {
    return null;
  }
}
