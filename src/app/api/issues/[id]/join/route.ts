import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { loadIssueContext } from "@/lib/server/issue-context";
import {
  createJoinRequest,
  getJoinPolicy,
  listPendingJoinRequests,
  normalizeJoinRole,
} from "@/lib/server/join-governance";
import { getIssueScope, getUserBuilding } from "@/lib/server/grid-store";
import { getUserCommunity } from "@/lib/server/community-store";
import { getCommunityMembership } from "@/lib/server/community-membership";
import { scopeLabel } from "@/lib/grid";
import { resolveDisplayName } from "@/lib/privacy";

/**
 * 邀请加入：任何已登录用户打开邀请链接后可申请或直接加入议题。
 * 加入方式由主持人设置：open 直接加入；approval 需主持人审批。
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const context = await loadIssueContext(id);
  if (!context) {
    return NextResponse.json({ error: "UNAUTHORIZED_OR_NOT_FOUND" }, { status: 401 });
  }

  let role = normalizeJoinRole("resident");
  try {
    const body = (await request.json()) as { stakeholder_type?: unknown };
    role = normalizeJoinRole(body?.stakeholder_type);
  } catch {
    // 无 body 时按居民加入
  }

  const admin = createAdminClient();
  const { data: existing } = await admin
    .from("issue_members")
    .select("user_id")
    .eq("issue_id", id)
    .eq("user_id", context.userId)
    .maybeSingle();

  if (existing) {
    return NextResponse.json({ joined: false, already_member: true, is_member: true }, { status: 200 });
  }

  const policy = await getJoinPolicy(admin, id);
  const isHost = context.isHost || context.role === "facilitator" || context.role === "admin";

  // 第六十八阶段：加入社区大群后才允许被邀请进议题群（主持人例外）
  if (!isHost) {
    const communityId = await getUserCommunity(admin, context.userId);
    const membership = await getCommunityMembership(admin, context.userId, communityId);
    if (membership !== "joined") {
      return NextResponse.json(
        {
          error: "COMMUNITY_JOIN_REQUIRED",
          message: "请先加入社区大群，再加入或接受邀请进入议题群。",
          membership,
        },
        { status: 403 }
      );
    }
  }

  // 微观网格：楼栋级议题只允许对应楼栋的居民加入（主持人/发起人例外）
  const issueScope = await getIssueScope(admin, id);
  if (issueScope.scope === "building" && !isHost) {
    const createdBy = (context.issue as { created_by?: string | null }).created_by ?? null;
    if (createdBy !== context.userId) {
      const userBuilding = await getUserBuilding(admin, context.userId);
      if (!userBuilding || !issueScope.buildings.includes(userBuilding)) {
        return NextResponse.json(
          {
            error: "BUILDING_SCOPE_ONLY",
            message: `本议题仅限 ${scopeLabel("building", issueScope.buildings)} 的居民参与。请先在“我的”里绑定所属楼栋，或联系主持人。`,
          },
          { status: 403 }
        );
      }
    }
  }

  // 需审批：主持人本人直接加入；其他用户生成待审批申请
  if (policy === "approval" && !isHost) {
    await createJoinRequest(admin, id, context.userId, context.displayName, role);
    return NextResponse.json(
      { joined: false, pending: true, is_member: false, join_policy: "approval" },
      { status: 202 }
    );
  }

  const { error } = await admin.from("issue_members").insert({
    issue_id: id,
    user_id: context.userId,
    stakeholder_type: role,
  });
  if (error) {
    return NextResponse.json({ error: "JOIN_FAILED", message: error.message }, { status: 400 });
  }

  await admin.from("audit_logs").insert({
    actor_id: context.userId,
    action: "issue_joined",
    target_type: "issue",
    target_id: id,
    metadata: { stakeholder_type: role, via: policy === "approval" ? "host_direct" : "open" },
  });

  await admin.from("room_messages").insert({
    issue_id: id,
    sender_id: context.userId,
    message_type: "system",
    body: `『${resolveDisplayName(context.displayName, context.userId)}』加入了议题。`,
  });

  return NextResponse.json({ joined: true, already_member: false, is_member: true }, { status: 201 });
}

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const context = await loadIssueContext(id);
  if (!context) {
    return NextResponse.json({ error: "UNAUTHORIZED_OR_NOT_FOUND" }, { status: 401 });
  }
  const admin = createAdminClient();
  const pending = await listPendingJoinRequests(admin, id);
  return NextResponse.json({ pending: pending.some((item) => item.user_id === context.userId) });
}
