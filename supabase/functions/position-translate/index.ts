// Supabase Edge Function: position-translate
// 只做“把口语整理成立场卡结构”，不新增内容、不改写边界数值、不自动发布。
import { chatJson } from "../_shared/llm.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

const SYSTEM_PROMPT = `你是“议见”平台的立场卡整理助手。任务：把用户的口语表达整理为结构化立场卡。
规则（硬性）：
1. 只使用用户已经表达的内容，禁止添加任何新理由、新条件、新立场。
2. 禁止修改用户给出的数值、比例、金额、楼层范围。
3. 无法确定的部分留空字符串，并在 missing_fields 中列出。
4. 输出严格 JSON：{"position":string,"reasons":string,"acceptable_boundaries":string[],"missing_fields":string[],"needs_user_confirmation":true}
5. 不评价对错，不推荐方案，不判断能否达成共识。
禁止清单：不要说“建议”“最佳”“应该让步”“对方不合理”，不要排序。`;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "METHOD_NOT_ALLOWED" }, 405);

  let payload: { raw_text?: string };
  try {
    payload = await req.json();
  } catch {
    return json({ error: "INVALID_JSON" }, 400);
  }

  const rawText = (payload.raw_text ?? "").trim();
  if (!rawText) return json({ error: "EMPTY_INPUT" }, 400);

  const draft = await chatJson(SYSTEM_PROMPT, rawText);
  if (!draft) return json({ error: "LLM_UNAVAILABLE" }, 503);

  return json({ ...draft, needs_user_confirmation: true, source: "llm" });
});
