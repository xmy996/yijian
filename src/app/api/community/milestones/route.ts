import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getUserCommunity, getIssueCommunityMap, resolveIssueCommunity } from "@/lib/server/community-store";
import { communityName } from "@/lib/community";
import { computeMilestones } from "@/lib/community-milestones";

/** 社区里程碑：全部基于本社区真实结案、休会、任务与参与人数实时计算。 */
export async function GET() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });

  const admin = createAdminClient();
  const communityId = await getUserCommunity(admin, user.id);
  const { data: issueRows } = await admin
    .from("issues")
    .select("id, current_stage, closure_type, created_at")
    .order("created_at", { ascending: true })
    .limit(1000);

  const map = await getIssueCommunityMap(
    admin,
    (issueRows ?? []).map((row) => row.id as string)
  );
  const communityIssues = (issueRows ?? []).filter(
    (row) => resolveIssueCommunity(row.id as string, map) === communityId
  );
  const issueIds = communityIssues.map((row) => row.id as string);
  const consensusIds = communityIssues
    .filter((row) => row.current_stage === "CLOSED" && row.closure_type === "closed_with_consensus")
    .map((row) => row.id as string);

  let pauseIssueIds = new Set<string>();
  let tasksCompleted = 0;
  let activeMembers = 0;

  if (issueIds.length > 0) {
    const [{ data: pauseRows }, { data: taskRows }, { data: memberRows }] = await Promise.all([
      admin.from("pause_reports").select("issue_id").in("issue_id", issueIds),
      admin.from("tasks").select("issue_id, status").in("issue_id", issueIds),
      admin.from("issue_members").select("user_id").in("issue_id", issueIds),
    ]);
    pauseIssueIds = new Set((pauseRows ?? []).map((row) => row.issue_id as string));
    tasksCompleted = (taskRows ?? []).filter((row) => row.status === "done").length;
    activeMembers = new Set((memberRows ?? []).map((row) => row.user_id as string)).size;
  }

  const disputesResolved = consensusIds.filter((id) => pauseIssueIds.has(id)).length;
  const firstCreatedAt = communityIssues[0]?.created_at as string | undefined;
  const daysSinceFirst = firstCreatedAt
    ? Math.max(1, Math.ceil((Date.now() - new Date(firstCreatedAt).getTime()) / 86400000))
    : null;

  const milestones = computeMilestones({
    community_name: communityName(communityId),
    consensus_closed: consensusIds.length,
    disputes_resolved: disputesResolved,
    tasks_completed: tasksCompleted,
    active_members: activeMembers,
  });

  return NextResponse.json({
    community_id: communityId,
    community_name: communityName(communityId),
    ...milestones,
    stats: { ...milestones.stats, days_since_first: daysSinceFirst },
  });
}
