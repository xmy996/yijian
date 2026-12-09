import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { loadIssueContext } from "@/lib/server/issue-context";
import { getUserCommunity } from "@/lib/server/community-store";
import { buildKbResponse, mergeKbRows, type KbLayer, type KbResultRow } from "@/lib/kb";
import { embedQuery } from "@/lib/embeddings";

const LAYERS: KbLayer[] = ["normative", "case", "procedural"];

function sanitizePattern(query: string): string {
  return query.replace(/[%_(),]/g, " ").trim();
}

export async function POST(request: Request) {
  let body: { issue_id?: unknown; query?: unknown; layer?: unknown; message_id?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "INVALID_JSON" }, { status: 400 });
  }

  const issueId = typeof body.issue_id === "string" ? body.issue_id : "";
  const query = typeof body.query === "string" ? body.query.trim() : "";
  const layer = LAYERS.includes(body.layer as KbLayer) ? (body.layer as KbLayer) : null;
  const messageId = typeof body.message_id === "string" ? body.message_id : null;

  if (!issueId || query.length < 2) {
    return NextResponse.json({ error: "INVALID_QUERY", message: "请至少输入两个字的检索内容" }, { status: 400 });
  }

  const context = await loadIssueContext(issueId);
  if (!context) {
    return NextResponse.json({ error: "UNAUTHORIZED_OR_NOT_FOUND" }, { status: 401 });
  }
  if (!context.isMember && !context.isHost) {
    return NextResponse.json({ error: "NOT_ISSUE_MEMBER", message: "你不是该议题成员，无法检索议题依据" }, { status: 403 });
  }

  const admin = createAdminClient();
  let rows: KbResultRow[] = [];
  let retrieval: "vector" | "keyword_fallback" = "keyword_fallback";

  const [communityId, embedding] = await Promise.all([
    getUserCommunity(admin, context.userId),
    embedQuery(query),
  ]);
  if (embedding) {
    const { data, error } = await admin.rpc("match_kb_entries", {
      query_embedding: `[${embedding.join(",")}]`,
      target_layer: layer,
      match_threshold: 0.7,
      match_count: 8,
    });
    if (!error && Array.isArray(data)) {
      rows = data as KbResultRow[];
      retrieval = "vector";
    }
  }

  if (retrieval === "keyword_fallback") {
    const pattern = sanitizePattern(query);
    let builder = admin
      .from("kb_entries")
      .select("id, layer, title, content, source_ref, community_id")
      .eq("approved", true)
      .limit(8);
    if (layer) builder = builder.eq("layer", layer);
    if (pattern) builder = builder.or(`title.ilike.%${pattern}%,content.ilike.%${pattern}%`);
    const { data } = await builder;
    rows = ((data ?? []) as KbResultRow[]).map((row) => ({ ...row, similarity: null }));
  }

  // 社区专属知识优先：即使向量检索没命中，也补一次本社区的关键词检索并置顶
  const communityPattern = sanitizePattern(query);
  let communityRows: KbResultRow[] = [];
  if (communityPattern) {
    let builder = admin
      .from("kb_entries")
      .select("id, layer, title, content, source_ref, community_id")
      .eq("approved", true)
      .eq("community_id", communityId)
      .or(`title.ilike.%${communityPattern}%,content.ilike.%${communityPattern}%`)
      .limit(4);
    if (layer) builder = builder.eq("layer", layer);
    const { data } = await builder;
    communityRows = ((data ?? []) as KbResultRow[]).map((row) => ({ ...row, similarity: null }));
  }
  rows = mergeKbRows(rows, communityRows, communityId);

  // 未经居委会核实的 AI 经验卡片：仍可被检索到，但必须明确标注“仅供参考”，不得当作正式依据
  let unverifiedRows: KbResultRow[] = [];
  if (communityPattern && (!layer || layer === "case")) {
    const { data } = await admin
      .from("kb_entries")
      .select("id, layer, title, content, source_ref, community_id")
      .eq("layer", "case")
      .eq("approved", false)
      .eq("community_id", communityId)
      .ilike("title", "【AI复盘】%")
      .or(`title.ilike.%${communityPattern}%,content.ilike.%${communityPattern}%`)
      .limit(3);
    unverifiedRows = ((data ?? []) as KbResultRow[]).map((row) => ({
      ...row,
      similarity: null,
      ai_generated: true,
      verified: false,
    }));
  }
  rows = mergeKbRows(rows, unverifiedRows, communityId);
  // 已批准的 AI 复盘卡片：标记为“已核实”，前端据此不再显示黄色警示
  rows = rows.map((row) =>
    row.title.startsWith("【AI复盘】") ? { ...row, ai_generated: true, verified: row.verified !== false } : row
  );

  const response = buildKbResponse(rows, retrieval);

  if (response.results.length > 0) {
    // 第三阶段起按消息粒度记录；没有 message_id 时退回议题粒度（历史行为）
    const citedInType = messageId ? "message" : "chat";
    const citedInId = messageId ?? issueId;
    await admin.from("kb_citations").insert(
      response.results.map((row) => ({
        entry_id: row.id,
        cited_in_type: citedInType,
        cited_in_id: citedInId,
      }))
    );
  }

  return NextResponse.json(response);
}
