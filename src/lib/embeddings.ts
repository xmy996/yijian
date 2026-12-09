/**
 * Embedding 客户端：与生成模型完全独立（不同 base_url / key）。
 * 当前供应商为硅基流动 BAAI/bge-m3，1024 维，对应迁移 0005。
 */
export function embeddingConfigured(): boolean {
  return Boolean(process.env.EMBEDDING_API_BASE_URL && process.env.EMBEDDING_API_KEY && process.env.EMBEDDING_MODEL);
}

export async function embedQuery(text: string): Promise<number[] | null> {
  const base = process.env.EMBEDDING_API_BASE_URL;
  const key = process.env.EMBEDDING_API_KEY;
  const model = process.env.EMBEDDING_MODEL;
  const dimensions = Number(process.env.EMBEDDING_DIMENSIONS ?? 1024);
  if (!base || !key || !model) return null;

  try {
    const response = await fetch(`${base.replace(/\/$/, "")}/embeddings`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
      body: JSON.stringify({ model, input: text, encoding_format: "float" }),
    });
    if (!response.ok) return null;
    const payload = (await response.json()) as { data?: Array<{ embedding?: number[] }> };
    const embedding = payload.data?.[0]?.embedding;
    return Array.isArray(embedding) && embedding.length === dimensions ? embedding : null;
  } catch {
    return null;
  }
}
