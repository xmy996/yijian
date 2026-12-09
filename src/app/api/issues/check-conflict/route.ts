import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import {
  getUserCommunity,
  getIssueCommunityMap,
  resolveIssueCommunity,
} from "@/lib/server/community-store";
import { getCommunityPool, getIssueBudgets } from "@/lib/server/resource-store";
import { detectConflicts, type ConflictOngoingIssue } from "@/lib/issue-conflict";

/**
 * 创建议题前的资源冲突预检：比对本社区正在进行的议题，
 * 看是否争同一笔公共预算或同一块场地。只提示、不阻止，由用户确认后再创建。
 */
export async function GET(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });

  const { searchParams } = new URL(request.url);
  const title = searchParams.get("title") ?? "";
  const description = searchParams.get("description") ?? "";
  const budgetRaw = searchParams.get("budget");
  const budget = budgetRaw ? Number(budgetRaw) : undefined;

  const admin = createAdminClient();
  const communityId = await getUserCommunity(admin, user.id);

  // 拉取本社区所有未结案议题（含标题/描述/模板/阶段），逐一比对
  const { data: rows } = await admin
    .from("issues")
    .select("id, title, description, template_type, current_stage")
    .neq("current_stage", "CLOSED");

  const allIssues = (rows ?? []) as Array<{
    id: string;
    title: string;
    description: string | null;
    template_type: string | null;
    current_stage: string;
  }>;
  const issueIds = allIssues.map((issue) => issue.id);
  const communityMap = await getIssueCommunityMap(admin, issueIds);
  const budgetMap = await getIssueBudgets(admin, issueIds);
  const pool = await getCommunityPool(admin, communityId);

  const ongoing: ConflictOngoingIssue[] = allIssues
    .filter((issue) => resolveIssueCommunity(issue.id, communityMap) === communityId)
    .map((issue) => ({
      id: issue.id,
      title: issue.title,
      description: issue.description,
      template_type: issue.template_type,
      current_stage: issue.current_stage,
      budget: budgetMap.get(issue.id) ?? null,
    }));

  const result = detectConflicts({ title, description, budget }, ongoing, pool.total);

  return NextResponse.json({
    community_id: communityId,
    pool_total: result.pool_total,
    allocated: result.allocated,
    new_budget: result.new_budget,
    budget_exceeded: result.budget_exceeded,
    pool_warning: result.pool_warning,
    conflicts: result.conflicts,
  });
}
