import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { DEFAULT_COMMUNITY_ID } from "@/lib/community";
import { getUserCommunity } from "@/lib/server/community-store";
import { mergeKbRows, prioritizeCommunityRows, type KbLayer } from "@/lib/kb";
import { embedQuery } from "@/lib/embeddings";
import { guardAiRequest } from "@/lib/server/ai-quota";

const LAYERS: KbLayer[] = ["normative", "case", "procedural"];
const COLUMNS = "id, layer, title, content, source_ref, community_id, created_at";

interface KbEntryRow {
  id: string;
  layer: KbLayer;
  title: string;
  content: string;
  source_ref: string;
  community_id: string | null;
  created_at?: string;
  similarity?: number | null;
}

function sanitizePattern(query: string): string {
  return query.replace(/[%_(),]/g, " ").trim();
}

/**
 * 智库浏览与搜索：不绑定议题，普通居民也能直接查。
 * 数据分层：全局条目（community_id 为空）+ 当前社区专属条目；社区条目始终排在前面。
 */
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const id = searchParams.get("id") ?? "";
  const layerParam = searchParams.get("layer");
  const layer = LAYERS.includes(layerParam as KbLayer) ? (layerParam as KbLayer) : null;
  const query = (searchParams.get("q") ?? "").trim();

  const admin = createAdminClient();
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const communityId = user ? await getUserCommunity(admin, user.id) : DEFAULT_COMMUNITY_ID;

  if (id) {
    const { data, error } = await admin
      .from("kb_entries")
      .select(COLUMNS)
      .eq("id", id)
      .eq("approved", true)
      .maybeSingle();
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    if (!data) return NextResponse.json({ error: "KB_ENTRY_NOT_FOUND" }, { status: 404 });
    return NextResponse.json({ entry: data, community_id: communityId });
  }

  const pattern = sanitizePattern(query);
  let builder = admin
    .from("kb_entries")
    .select(COLUMNS)
    .eq("approved", true)
    .order("created_at", { ascending: false })
    .limit(60);
  if (layer) builder = builder.eq("layer", layer);
  if (pattern) builder = builder.or(`title.ilike.%${pattern}%,content.ilike.%${pattern}%`);
  // 只展示全局条目与本社区条目，其他社区的内容不可见
  builder = builder.or(`community_id.is.null,community_id.eq.${communityId}`);

  const { data, error } = await builder;
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  let rows = (data ?? []) as KbEntryRow[];
  let retrieval: "keyword" | "mixed" = "keyword";

  if (pattern && rows.length < 5) {
    // 只有需要走向量检索时才消耗 AI 额度；纯关键词命中不计数
    if (user) {
      const limited = await guardAiRequest(user.id);
      if (limited) return limited;
    }
    const embedding = await embedQuery(query, communityId);
    if (embedding) {
      const { data: vectorData, error: vectorError } = await admin.rpc("match_kb_entries", {
        query_embedding: `[${embedding.join(",")}]`,
        target_layer: layer,
        match_threshold: 0.65,
        match_count: 20,
      });
      if (!vectorError && Array.isArray(vectorData)) {
        const allowed = (vectorData as KbEntryRow[]).filter(
          (row) => row.community_id == null || row.community_id === communityId
        );
        rows = mergeKbRows(rows, allowed, communityId);
        retrieval = "mixed";
      }
    }
  }

  rows = prioritizeCommunityRows(rows, communityId);

  return NextResponse.json({ entries: rows, community_id: communityId, retrieval });
}
