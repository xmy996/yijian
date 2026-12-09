// Supabase Edge Function: kb-retrieve
// 三层检索：只返回 approved 条目；无结果返回 insufficient_evidence，绝不编造依据。
import { createClient } from "npm:@supabase/supabase-js@2";
import { embed } from "../_shared/llm.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const INSUFFICIENT = "未找到可溯源依据，建议人工核实";
const LAYERS = new Set(["normative", "case", "procedural"]);

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "METHOD_NOT_ALLOWED" }, 405);

  const url = Deno.env.get("SUPABASE_URL");
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) return json({ error: "MISSING_ENV" }, 500);

  let body: { query?: string; layer?: string; issue_id?: string; message_id?: string };
  try {
    body = await req.json();
  } catch {
    return json({ error: "INVALID_JSON" }, 400);
  }

  const query = (body.query ?? "").trim();
  if (query.length < 2) return json({ error: "INVALID_QUERY", message: "请至少输入两个字的检索内容" }, 400);

  const layer = body.layer && LAYERS.has(body.layer) ? body.layer : null;
  const admin = createClient(url, key, { auth: { persistSession: false } });

  const embedding = await embed(query);
  if (!embedding) {
    return json({ results: [], insufficient_evidence: true, message: INSUFFICIENT, retrieval: "unavailable" });
  }

  const { data, error } = await admin.rpc("match_kb_entries", {
    query_embedding: `[${embedding.join(",")}]`,
    target_layer: layer,
    match_threshold: 0.7,
    match_count: 8,
  });

  if (error || !Array.isArray(data) || data.length === 0) {
    return json({ results: [], insufficient_evidence: true, message: INSUFFICIENT, retrieval: "vector" });
  }

  // 引用精度：优先消息粒度（第三阶段起），否则退回议题粒度
  if (body.message_id) {
    await admin.from("kb_citations").insert(
      data.map((row: { id: string }) => ({
        entry_id: row.id,
        cited_in_type: "message",
        cited_in_id: body.message_id,
      }))
    );
  } else if (body.issue_id) {
    await admin.from("kb_citations").insert(
      data.map((row: { id: string }) => ({
        entry_id: row.id,
        cited_in_type: "chat",
        cited_in_id: body.issue_id,
      }))
    );
  }

  return json({ results: data, insufficient_evidence: false, message: null, retrieval: "vector" });
});
