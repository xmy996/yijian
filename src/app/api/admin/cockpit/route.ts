import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getUserCommunity } from "@/lib/server/community-store";
import { getCommunityStats } from "@/lib/server/community-stats";
import { analyzeTopics, buildConsensusFunnel, buildEmotionHeatmap, type CockpitData } from "@/lib/cockpit";
import { countWords } from "@/lib/sentiment";

const LOOKBACK_DAYS = 45;

/** 社区健康驾驶舱：话题词频、情绪热力图、矛盾化解漏斗（供居委会向街道要资源时直接引用） */
export async function GET() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });

  const admin = createAdminClient();
  const { data: profile } = await admin.from("profiles").select("role").eq("id", user.id).maybeSingle();
  if (!profile || !["facilitator", "admin"].includes(profile.role)) {
    return NextResponse.json({ error: "FORBIDDEN", message: "仅主持人或管理员可以查看健康驾驶舱" }, { status: 403 });
  }

  const communityId = await getUserCommunity(admin, user.id);
  const canonical = await getCommunityStats(admin, communityId);
  const issues = canonical.issues;
  const issueIds = issues.map((row) => row.id);

  const since = new Date(Date.now() - LOOKBACK_DAYS * 86400000).toISOString();
  let messageRows: Array<{ body: string | null; created_at: string }> = [];
  if (issueIds.length > 0) {
    const { data, error } = await admin
      .from("room_messages")
      .select("body, created_at, payload")
      .in("issue_id", issueIds)
      .gte("created_at", since)
      .order("created_at", { ascending: false })
      .limit(4000);
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    messageRows = (data ?? [])
      .filter((row) => {
        const payload = (row.payload ?? {}) as Record<string, unknown>;
        return payload.author_name !== "小议" && payload.host_ai !== true;
      })
      .map((row) => ({ body: (row.body as string | null) ?? null, created_at: row.created_at as string }));
  }

  const now = new Date();
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
  const monthMessages = messageRows.filter((row) => new Date(row.created_at).getTime() >= monthStart);
  const monthExtreme = monthMessages.reduce((sum, row) => sum + countWords(row.body).extreme, 0);

  const topics = analyzeTopics([
    ...issues.map((row) => row.title as string),
    ...monthMessages.map((row) => row.body),
  ]);

  const data: CockpitData = {
    community_name: canonical.community_name,
    scope_label: canonical.scope_label,
    generated_at: now.toISOString(),
    topics,
    heatmap: buildEmotionHeatmap(messageRows, now, 28),
    funnel: buildConsensusFunnel(issues.map((row) => row.current_stage)),
    summary: {
      total_issues: canonical.total_issues,
      active_issues: canonical.active_issues,
      closed_with_consensus: canonical.closed_with_consensus,
      month_messages: monthMessages.length,
      month_extreme_words: monthExtreme,
    },
  };

  return NextResponse.json(data);
}
