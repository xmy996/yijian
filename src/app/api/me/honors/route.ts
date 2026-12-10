import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getIssueCommunityMap, getUserCommunity, resolveIssueCommunity } from "@/lib/server/community-store";
import { computeHonors, type HonorConsensus, type HonorPosition, type HonorTrade } from "@/lib/honors";

function parseContent(value: unknown): Record<string, unknown> {
  if (typeof value === "string") {
    try {
      return JSON.parse(value) as Record<string, unknown>;
    } catch {
      return {};
    }
  }
  return (value ?? {}) as Record<string, unknown>;
}

/**
 * 社区高光档案：从真实议事记录派生徽章（破冰先锋 / 妥协大师 / 社区诸葛）。
 * 全部限定在本社区内，且只认已确认的谈拢卡与有效的让步记录。
 */
export async function GET() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });

  const admin = createAdminClient();
  const [profileResult, communityId] = await Promise.all([
    admin.from("profiles").select("display_name").eq("id", user.id).maybeSingle(),
    getUserCommunity(admin, user.id),
  ]);
  const displayName =
    (profileResult.data?.display_name as string | null) ?? user.email?.split("@")[0] ?? "居民";

  const { data: issueRows, error } = await admin
    .from("issues")
    .select("id, title")
    .order("updated_at", { ascending: false })
    .limit(300);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const rows = issueRows ?? [];
  const communityMap = await getIssueCommunityMap(admin, rows.map((row) => row.id as string));
  const communityIssues = rows.filter(
    (row) => resolveIssueCommunity(row.id as string, communityMap) === communityId
  );
  const issueIds = communityIssues.map((row) => row.id as string);
  const issueTitles: Record<string, string> = {};
  for (const issue of communityIssues) issueTitles[issue.id as string] = (issue.title as string) ?? "议题";

  if (issueIds.length === 0) return NextResponse.json({ badges: [] });

  const [tradesResult, consensusResult, positionsResult] = await Promise.all([
    admin
      .from("trade_records")
      .select("issue_id, from_user, concession, exchange, status, created_at")
      .in("issue_id", issueIds)
      .eq("from_user", user.id)
      .limit(200),
    admin
      .from("consensus_cards")
      .select("issue_id, content, status, confirmed_at, created_at")
      .in("issue_id", issueIds)
      .limit(200),
    admin
      .from("position_cards")
      .select("issue_id, user_id, position, created_at")
      .in("issue_id", issueIds)
      .eq("user_id", user.id)
      .eq("status", "published")
      .limit(200),
  ]);

  const trades: HonorTrade[] = (tradesResult.data ?? []).map((row) => ({
    issue_id: row.issue_id as string,
    from_user: row.from_user as string,
    concession: (row.concession as string | null) ?? null,
    exchange: (row.exchange as string | null) ?? null,
    status: (row.status as string | null) ?? null,
    created_at: (row.created_at as string | null) ?? null,
  }));

  const consensus: HonorConsensus[] = (consensusResult.data ?? []).map((row) => {
    const content = parseContent(row.content);
    const parties = Array.isArray(content.agreeing_parties)
      ? (content.agreeing_parties as unknown[]).filter((item): item is string => typeof item === "string")
      : [];
    return {
      issue_id: row.issue_id as string,
      agreeing_parties: parties,
      status: (row.status as string | null) ?? null,
      created_at: ((row.confirmed_at as string | null) ?? (row.created_at as string | null)) ?? null,
    };
  });

  const positions: HonorPosition[] = (positionsResult.data ?? []).map((row) => ({
    issue_id: row.issue_id as string,
    user_id: row.user_id as string,
    position: (row.position as string | null) ?? null,
    created_at: (row.created_at as string | null) ?? null,
  }));

  const badges = computeHonors({
    user_id: user.id,
    display_name: displayName,
    issue_titles: issueTitles,
    trades,
    consensus,
    positions,
  });

  return NextResponse.json({ badges });
}
