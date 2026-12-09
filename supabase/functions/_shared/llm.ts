/**
 * Edge Functions 共享 LLM 客户端。
 * 生成模型与 Embedding 模型是两条独立配置，禁止混用同一个 base_url / key。
 */

export async function chatJson(system: string, user: string): Promise<Record<string, unknown> | null> {
  const base = Deno.env.get("LLM_API_BASE_URL");
  const key = Deno.env.get("LLM_API_KEY");
  const model = Deno.env.get("LLM_MODEL");
  if (!base || !key || !model) return null;

  const response = await fetch(`${base.replace(/\/$/, "")}/chat/completions`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
    body: JSON.stringify({
      model,
      temperature: 0,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
    }),
  });
  if (!response.ok) return null;

  const payload = (await response.json()) as { choices?: Array<{ message?: { content?: string } }> };
  const content = payload.choices?.[0]?.message?.content;
  if (!content) return null;
  try {
    return JSON.parse(content) as Record<string, unknown>;
  } catch {
    return null;
  }
}

export async function embed(text: string): Promise<number[] | null> {
  const base = Deno.env.get("EMBEDDING_API_BASE_URL");
  const key = Deno.env.get("EMBEDDING_API_KEY");
  const model = Deno.env.get("EMBEDDING_MODEL");
  const dimensions = Number(Deno.env.get("EMBEDDING_DIMENSIONS") ?? 1024);
  if (!base || !key || !model) return null;

  try {
    const response = await fetch(`${base.replace(/\/$/, "")}/embeddings`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
      body: JSON.stringify({ model, input: text, encoding_format: "float" }),
    });
    if (!response.ok) return null;
    const payload = (await response.json()) as { data?: Array<{ embedding?: number[] }> };
    const vector = payload.data?.[0]?.embedding;
    return Array.isArray(vector) && vector.length === dimensions ? vector : null;
  } catch {
    return null;
  }
}
