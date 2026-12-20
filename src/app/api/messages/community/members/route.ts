import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getUserCommunityAccess } from "@/lib/server/community-store";
import { isManagementRole } from "@/lib/roles";
import {
  getCommunityMembership,
  getPendingJoinRequests,
  listCommunityMembers,
} from "@/lib/server/community-membership";

/**
 * 第六十八阶段：社区大群 · 群成员列表（只对已加入成员开放）。
 * - 成员只含已加入者，角色显示真实身份：主持人 / 物业 / 普通居民 / 租户
 * - 主持人额外拿到待审批加入申请与可发公告标记
 */
export async function GET() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });

  const admin = createAdminClient();
  const access = await getUserCommunityAccess(admin, user.id);
  if (!access.communityId) {
    return NextResponse.json(
      {
        error: "NEEDS_COMMUNITY",
        message: "请先选择 / 申请加入小区，通过后才能查看成员与发起私聊",
        membership: "none",
        needs_community: true,
        members: [],
        total: 0,
        pending_requests: [],
      },
      { status: 403 }
    );
  }
  const communityId = access.communityId;
  const status = await getCommunityMembership(admin, user.id, communityId);
  if (status !== "joined") {
    return NextResponse.json(
      {
        error: "NOT_JOINED",
        message: "加入社区大群后才能查看成员与发起私聊",
        membership: status,
        members: [],
        total: 0,
        pending_requests: [],
      },
      { status: 403 }
    );
  }

  const [{ data: meProfile }, members] = await Promise.all([
    admin.from("profiles").select("role").eq("id", user.id).maybeSingle(),
    listCommunityMembers(admin, communityId),
  ]);
  const myRole = (meProfile?.role as string | undefined) ?? "resident";
  const canBroadcast = isManagementRole(myRole);
  const pendingRequests = canBroadcast ? await getPendingJoinRequests(admin, communityId) : [];
  const joinedRows = members.map((member) => ({ ...member, is_self: member.id === user.id, pending: false }));
  // 待审批只对主持人/管理员可见，并作为成员列表里的“待审批”角色展示
  const pendingRows = pendingRequests.map((request) => ({
    id: request.user_id,
    display_name: request.display_name,
    role: "pending",
    role_label: "待审批",
    building: request.building,
    ownership: null,
    is_official: false,
    joined_at: request.created_at,
    is_self: request.user_id === user.id,
    pending: true,
  }));

  return NextResponse.json({
    community_id: communityId,
    membership: status,
    total: members.length,
    can_broadcast: canBroadcast,
    members: canBroadcast ? [...joinedRows, ...pendingRows] : joinedRows,
    pending_requests: pendingRequests,
  });
}
