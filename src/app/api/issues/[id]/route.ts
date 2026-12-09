import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { loadIssueContext } from "@/lib/server/issue-context";
import { getJoinPolicy, listPendingJoinRequests } from "@/lib/server/join-governance";
import { maybeNudgePositioning } from "@/lib/server/host-messages";
import { maybeRemindOverdueTasks } from "@/lib/server/task-reminders";
import { loadAvatarMap } from "@/lib/server/avatars";
import { getIssueScope, getUserBuilding } from "@/lib/server/grid-store";
import type { Issue } from "@/lib/types/db";

/** 议见厅初始化：返回议题全貌与当前用户在本议题中的身份，供前端决定是否显示“加入议题 / 复制邀请链接” */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const context = await loadIssueContext(id);
  if (!context) {
    return NextResponse.json({ error: "UNAUTHORIZED_OR_NOT_FOUND" }, { status: 401 });
  }

  const admin = createAdminClient();
  // 第一批并发：议题全貌、成员、身份、暂停报告、加入策略、楼栋范围、逾期任务提醒互不依赖
  const [
    { data: issue },
    { data: members },
    { data: membership },
    { data: lastPause },
    joinPolicy,
    scope,
    userBuilding,
  ] = await Promise.all([
    admin.from("issues").select("*").eq("id", id).maybeSingle(),
    admin.from("issue_members").select("user_id, stakeholder_type").eq("issue_id", id),
    admin
      .from("issue_members")
      .select("stakeholder_type")
      .eq("issue_id", id)
      .eq("user_id", context.userId)
      .maybeSingle(),
    admin
      .from("pause_reports")
      .select("id, trigger_reason, reached_consensus, unresolved, missing_info, minority_opinions, created_at")
      .eq("issue_id", id)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    getJoinPolicy(admin, id),
    getIssueScope(admin, id),
    getUserBuilding(admin, context.userId),
    maybeRemindOverdueTasks(admin, id, context.userId),
  ]);

  if (!issue) {
    return NextResponse.json({ error: "ISSUE_NOT_FOUND" }, { status: 404 });
  }

  const memberList = members ?? [];
  const canManage = context.isHost || context.role === "facilitator" || context.role === "admin";

  // 第二批并发：依赖成员列表的头像、依赖议题状态的小议催办、待审批加入申请
  const [hostNudge, avatarMap, pendingRequests] = await Promise.all([
    maybeNudgePositioning(
      admin,
      id,
      (issue.created_by as string | null) ?? null,
      issue.current_stage as string
    ),
    loadAvatarMap(
      admin,
      memberList.map((member) => member.user_id as string)
    ),
    membership ? Promise.resolve([]) : listPendingJoinRequests(admin, id),
  ]);

  const scopeBlocked =
    scope.scope === "building" &&
    !context.isHost &&
    !canManage &&
    (issue.created_by as string | null) !== context.userId &&
    !membership &&
    !scope.buildings.includes(userBuilding);
  const pendingApproval = pendingRequests.some((item) => item.user_id === context.userId);

  return NextResponse.json({
    issue: issue as Issue,
    is_member: Boolean(membership),
    is_host: context.isHost,
    can_manage: canManage,
    member_count: memberList.length,
    members: memberList.map((member) => ({
      user_id: member.user_id as string,
      stakeholder_type: member.stakeholder_type as string,
    })),
    stakeholder_type: (membership?.stakeholder_type as string | undefined) ?? null,
    avatars: avatarMap,
    join_policy: joinPolicy,
    pending_approval: pendingApproval,
    scope: scope.scope,
    buildings: scope.buildings,
    user_building: userBuilding,
    scope_blocked: scopeBlocked,
    last_pause_report: lastPause ?? null,
    host_nudge: hostNudge ?? null,
  });
}
