import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getUserCommunityAccess } from "@/lib/server/community-store";
import { getCommunityMembership, listCommunityMembers } from "@/lib/server/community-membership";
import { getUserBuilding } from "@/lib/server/grid-store";
import { isManagementRole } from "@/lib/roles";
import { silentReminderText, summarizeSilentMembers } from "@/lib/silent-members";
import { DEFAULT_COMMUNITY_ID } from "@/lib/community";
import { logBelongsToCommunity } from "@/lib/community-isolation";
import { getCommunityIssueIdSet } from "@/lib/server/community-scope";

/**
 * T3 沉默者代表：只给主持人（主任台/群信息）返回“各楼栋未发声人数”，
 * 不返回任何姓名；30 天内在大群或议题群有过公开发言/快速表态视为活跃。
 */
export async function GET() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });

  const admin = createAdminClient();
  const [{ data: profile }, access] = await Promise.all([
    admin.from("profiles").select("role").eq("id", user.id).maybeSingle(),
    getUserCommunityAccess(admin, user.id),
  ]);
  if (!isManagementRole(profile?.role as string | undefined)) {
    return NextResponse.json({ error: "FORBIDDEN", message: "沉默者代表仅对主持人开放" }, { status: 403 });
  }
  if (!access.communityId) {
    return NextResponse.json(
      { error: "NEEDS_COMMUNITY", message: "请先选择 / 申请加入小区" },
      { status: 403 }
    );
  }
  const communityId = access.communityId;
  const membership = await getCommunityMembership(admin, user.id, communityId);
  if (membership !== "joined") {
    return NextResponse.json(
      { error: "NOT_JOINED", message: "加入申请通过后才能查看本小区数据" },
      { status: 403 }
    );
  }

  const since = new Date(Date.now() - 30 * 86400000).toISOString();
  const [members, communityIssueIds, { data: groupLogs }] = await Promise.all([
    listCommunityMembers(admin, communityId),
    getCommunityIssueIdSet(admin, communityId),
    admin
      .from("audit_logs")
      .select("actor_id, metadata")
      .eq("action", "community_group_message")
      .gte("created_at", since)
      .limit(2000),
  ]);
  const scopedIssueIds = [...communityIssueIds];
  const { data: roomLogs } = scopedIssueIds.length
    ? await admin
        .from("room_messages")
        .select("sender_id")
        .in("issue_id", scopedIssueIds)
        .gte("created_at", since)
        .limit(3000)
    : { data: [] as Array<{ sender_id: string | null }> };

  // 第七十阶段修复：只统计本社区大群消息与本社区议题发言，别的小区活跃不能把本社区沉默者“洗白”
  const active = new Set<string>();
  for (const row of groupLogs ?? []) {
    if (typeof row.actor_id !== "string") continue;
    if (logBelongsToCommunity(row.metadata, communityId, DEFAULT_COMMUNITY_ID)) active.add(row.actor_id);
  }
  for (const row of roomLogs ?? []) {
    if (typeof row.sender_id === "string") active.add(row.sender_id);
  }

  const summary = summarizeSilentMembers(
    members.map((member) => ({ id: member.id, building: member.building, is_official: member.is_official })),
    active
  );
  const viewerBuilding = await getUserBuilding(admin, user.id);
  const viewerBuildingCount = viewerBuilding
    ? summary.buildings.find((item) => item.building === viewerBuilding)?.count ?? 0
    : 0;
  return NextResponse.json({
    ...summary,
    reminder: silentReminderText(summary.total),
    viewer_building: viewerBuilding,
    viewer_building_count: viewerBuildingCount,
    window_days: 30,
    generated_at: new Date().toISOString(),
  });
}
