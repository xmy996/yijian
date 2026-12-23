import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getUserCommunity } from "@/lib/server/community-store";
import { getCommunityStats } from "@/lib/server/community-stats";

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
  const canonical = await getCommunityStats(admin, communityId);
  const communityName = canonical.community_name;
  const communityIssues = canonical.issues;
  const issueIds = communityIssues.map((row) => row.id);

  const consensusIssues = communityIssues.filter(
    (row) => row.current_stage === "CLOSED" && row.closure_type === "closed_with_consensus"
  );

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
  const monthLabel = `累计口径 · 截至 ${now.getFullYear()} 年 ${now.getMonth() + 1} 月`;

  return NextResponse.json({
    community_id: communityId,
    community_name: communityName,
    scope_label: canonical.scope_label,
    month_label: monthLabel,
    stats: {
      total_issues: canonical.total_issues,
      consensus_count: canonical.closed_with_consensus,
      closed_count: canonical.closed_total,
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
