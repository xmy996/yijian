import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getIssueCommunityMap, getUserCommunity, resolveCommunityName, resolveIssueCommunity } from "@/lib/server/community-store";

/**
 * 社区治理战报：给居委会生成朋友圈长图用的真实数据。
 * 只统计本社区：讨论议题数、达成共识数、已办结的实事。
 */
export async function GET() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });

  const admin = createAdminClient();
  const { data: profile } = await admin.from("profiles").select("role").eq("id", user.id).maybeSingle();
  if (!profile || !["facilitator", "admin"].includes(profile.role)) {
    return NextResponse.json({ error: "FORBIDDEN", message: "仅居委会主任或物业协管员可生成战报" }, { status: 403 });
  }

  const communityId = await getUserCommunity(admin, user.id);
  const communityName = await resolveCommunityName(admin, communityId);

  const { data: issueRows, error } = await admin
    .from("issues")
    .select("id, title, current_stage, closure_type, closed_at, created_at")
    .order("updated_at", { ascending: false })
    .limit(300);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const rows = issueRows ?? [];
  const communityMap = await getIssueCommunityMap(admin, rows.map((row) => row.id as string));
  const communityIssues = rows.filter(
    (row) => resolveIssueCommunity(row.id as string, communityMap) === communityId
  );
  const issueIds = communityIssues.map((row) => row.id as string);

  const consensusIssues = communityIssues.filter(
    (row) => row.current_stage === "CLOSED" && row.closure_type === "closed_with_consensus"
  );
  const closedIssues = communityIssues.filter((row) => row.current_stage === "CLOSED");

  let facts: string[] = [];
  if (issueIds.length > 0) {
    const { data: taskRows } = await admin
      .from("tasks")
      .select("description, assignee, due_date")
      .in("issue_id", issueIds)
      .eq("status", "done")
      .order("due_date", { ascending: false })
      .limit(6);
    facts = (taskRows ?? [])
      .map((row) => (row.description as string | null)?.trim() ?? "")
      .filter(Boolean)
      .slice(0, 5);
  }

  const now = new Date();
  const monthLabel = `${now.getFullYear()} 年 ${now.getMonth() + 1} 月`;

  return NextResponse.json({
    community_id: communityId,
    community_name: communityName,
    month_label: monthLabel,
    stats: {
      total_issues: communityIssues.length,
      consensus_count: consensusIssues.length,
      closed_count: closedIssues.length,
    },
    // 实事优先用系统里已完成的谈拢卡任务；没有则用最近达成共识的议题标题兜底
    facts:
      facts.length > 0
        ? facts
        : consensusIssues.slice(0, 3).map((row) => `就「${row.title as string}」达成共识并开始执行`),
    community_url: "/community",
    generated_at: now.toISOString(),
  });
}
