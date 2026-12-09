import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { communityName } from "@/lib/community";
import {
  getIssueCommunityMap,
  getUserCommunity,
  resolveIssueCommunity,
} from "@/lib/server/community-store";

export async function GET() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });

  const admin = createAdminClient();
  const [{ data: profile, error: profileError }, communityId] = await Promise.all([
    admin.from("profiles").select("role").eq("id", user.id).maybeSingle(),
    getUserCommunity(admin, user.id),
  ]);
  if (profileError) return NextResponse.json({ error: profileError.message }, { status: 500 });
  if (!profile || !["facilitator", "admin"].includes(profile.role)) {
    return NextResponse.json({ error: "FORBIDDEN", message: "仅主持人或管理员可以访问治理台" }, { status: 403 });
  }

  // 治理台同样按社区隔离：只展示当前管理员所属社区的议题与知识条目
  const [issuesResult, membersResult, entriesResult] = await Promise.all([
    admin.from("issues").select("*").order("updated_at", { ascending: false }),
    admin.from("issue_members").select("issue_id"),
    admin
      .from("kb_entries")
      .select("id, layer, title, content, source_ref, community_id, approved, review_status, created_at")
      .order("created_at", { ascending: false }),
  ]);
  const error = issuesResult.error ?? membersResult.error ?? entriesResult.error;
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const issueRows = issuesResult.data ?? [];
  const issueCommunityMap = await getIssueCommunityMap(admin, issueRows.map((row) => row.id as string));

  const issues = issueRows
    .map((issue) => ({
      ...issue,
      description: issue.description ?? "",
      member_count: (membersResult.data ?? []).filter((member) => member.issue_id === issue.id).length,
      pending_action: issue.current_stage === "CLOSED" ? "已归档" : "云端数据已同步",
      archived: issue.current_stage === "CLOSED",
      community_id: resolveIssueCommunity(issue.id as string, issueCommunityMap),
    }))
    .filter((issue) => issue.community_id === communityId);

  const entries = (entriesResult.data ?? [])
    .filter((entry) => entry.community_id == null || entry.community_id === communityId)
    .map((entry) => ({
      id: entry.id,
      layer: entry.layer,
      title: entry.title,
      content: typeof entry.content === "string" ? entry.content.slice(0, 600) : "",
      source_ref: entry.source_ref,
      community_id: entry.community_id ?? null,
      submitted_by: "云端知识库",
      submitted_at: entry.created_at,
      review_status: entry.review_status ?? (entry.approved ? "approved" : "pending"),
    }));

  return NextResponse.json({
    issues,
    entries,
    community_id: communityId,
    community_name: communityName(communityId),
  });
}
