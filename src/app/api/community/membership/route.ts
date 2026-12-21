import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { communityName } from "@/lib/community";
import { cleanCommunityName, communityNameCheck } from "@/lib/onboarding";
import { getUserCommunityAccess, resolveCommunityName, setUserCommunity } from "@/lib/server/community-store";
import {
  applyCommunityJoin,
  ensureAutoJoined,
  getCommunityJoinState,
  reviewCommunityJoin,
} from "@/lib/server/community-membership";
import { createCommunityRecord, findCommunityByName } from "@/lib/server/community-directory";
import { setUserBuilding } from "@/lib/server/grid-store";
import { isCommunityId } from "@/lib/community";
import { isManagementRole } from "@/lib/roles";

/** 社区大群加入状态：joined / pending / none + 真实成员数 + 小区名 */
export async function GET() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  const admin = createAdminClient();
  // 第七十一阶段：未选小区的新用户不再默认落入阳光花园，返回 needs_community 供前端显示引导
  const access = await getUserCommunityAccess(admin, user.id);
  if (!access.communityId) {
    return NextResponse.json({
      community_id: null,
      community_name: null,
      status: "none",
      member_count: 0,
      needs_community: true,
    });
  }
  const communityId = access.communityId;
  const state = await getCommunityJoinState(admin, user.id, communityId);
  return NextResponse.json({
    community_id: communityId,
    community_name: await resolveCommunityName(admin, communityId),
    status: state.status,
    member_count: state.member_count,
    needs_community: false,
  });
}

/**
 * 第六十九阶段：加入小区机制重做——选择 + 审批，不再默认加入阳光花园。
 * - action=apply：选择已存在小区 → 记录所属小区并提交加入申请 → pending
 * - action=create：申请创建新小区 → 创建者成为首任管理员并直接加入新小区
 * - action=review：主持人/管理员审批加入申请
 * 旧的自动加入已关闭（auto_join 返回提示，要求走申请或创建）。
 */
export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });

  let body: {
    action?: unknown;
    community_id?: unknown;
    name?: unknown;
    province?: unknown;
    city?: unknown;
    district?: unknown;
    building?: unknown;
    user_id?: unknown;
    decision?: unknown;
  };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "INVALID_JSON" }, { status: 400 });
  }

  const admin = createAdminClient();
  const action = typeof body.action === "string" ? body.action : "";
  const building =
    typeof body.building === "string" && /^[1-6]号楼$/.test(body.building) ? body.building : null;

  if (action === "apply") {
    const targetCommunity = typeof body.community_id === "string" && isCommunityId(body.community_id) ? body.community_id : "";
    if (!targetCommunity) {
      return NextResponse.json({ error: "COMMUNITY_REQUIRED", message: "请先选择要加入的小区。" }, { status: 400 });
    }
    await setUserCommunity(admin, user.id, targetCommunity);
    const status = await applyCommunityJoin(admin, user.id, targetCommunity);
    if (building) {
      try {
        await setUserBuilding(admin, user.id, building);
      } catch {
        // 楼栋写入失败不阻断申请
      }
    }
    const state = await getCommunityJoinState(admin, user.id, targetCommunity);
    return NextResponse.json({
      community_id: targetCommunity,
      community_name: communityName(targetCommunity),
      status,
      member_count: state.member_count,
    });
  }

  if (action === "create") {
    const name = cleanCommunityName(typeof body.name === "string" ? body.name : "");
    const check = communityNameCheck(name);
    if (!check.ok) return NextResponse.json({ error: "INVALID_COMMUNITY_NAME", message: check.message }, { status: 400 });
    const existing = await findCommunityByName(admin, name);
    if (existing) {
      return NextResponse.json(
        {
          error: "COMMUNITY_EXISTS",
          message: `已有同名小区「${existing.name}」，可以直接申请加入它。`,
          community_id: existing.id,
        },
        { status: 409 }
      );
    }
    const created = await createCommunityRecord(admin, user.id, {
      name,
      province: typeof body.province === "string" ? body.province : "",
      city: typeof body.city === "string" ? body.city : "",
      district: typeof body.district === "string" ? body.district : "",
    });
    await setUserCommunity(admin, user.id, created.id);
    const { data: profile } = await admin.from("profiles").select("role").eq("id", user.id).maybeSingle();
    if (!isManagementRole(profile?.role as string | undefined)) {
      await admin.from("profiles").update({ role: "admin" }).eq("id", user.id);
    }
    // 创建者即首任管理员，直接成为新小区成员（不会再加入阳光花园）
    await ensureAutoJoined(admin, user.id, created.id, "community_creator");
    if (building) {
      try {
        await setUserBuilding(admin, user.id, building);
      } catch {
        // ignore
      }
    }
    const state = await getCommunityJoinState(admin, user.id, created.id);
    return NextResponse.json({
      ok: true,
      community_id: created.id,
      community_name: created.name,
      status: "joined",
      role: "admin",
      created: true,
      member_count: state.member_count,
    });
  }

  if (action === "cancel") {
    const access = await getUserCommunityAccess(admin, user.id);
    const targetCommunity =
      typeof body.community_id === "string" && isCommunityId(body.community_id) ? body.community_id : access.communityId;
    if (!targetCommunity) return NextResponse.json({ error: "NEEDS_COMMUNITY" }, { status: 400 });
    await admin.from("audit_logs").insert({
      actor_id: user.id,
      action: "community_left",
      target_type: "community",
      target_id: null,
      metadata: { community_id: targetCommunity, source: "user_cancelled_application", status: "cancelled" },
    });
    return NextResponse.json({ ok: true, status: "none", community_id: targetCommunity });
  }

  if (action === "review") {
    const { data: profile } = await admin.from("profiles").select("role").eq("id", user.id).maybeSingle();
    if (!isManagementRole(profile?.role as string | undefined)) {
      return NextResponse.json({ error: "FORBIDDEN", message: "只有主持人可以审批加入申请" }, { status: 403 });
    }
    const targetUserId = typeof body.user_id === "string" ? body.user_id : "";
    const decision = body.decision === "reject" ? "reject" : "approve";
    if (!/^[0-9a-fA-F-]{36}$/.test(targetUserId)) {
      return NextResponse.json({ error: "INVALID_USER" }, { status: 400 });
    }
    const access = await getUserCommunityAccess(admin, user.id);
    if (!access.communityId) {
      return NextResponse.json(
        { error: "NEEDS_COMMUNITY", message: "请先选择 / 申请加入小区后再审批" },
        { status: 403 }
      );
    }
    const status = await reviewCommunityJoin(admin, user.id, access.communityId, targetUserId, decision);
    return NextResponse.json({ ok: true, user_id: targetUserId, status });
  }

  return NextResponse.json(
    {
      error: action === "auto_join" ? "AUTO_JOIN_DISABLED" : "UNKNOWN_ACTION",
      message:
        action === "auto_join"
          ? "已取消自动加入，请选择小区并提交加入申请，或申请创建新小区。"
          : "未知操作",
    },
    { status: action === "auto_join" ? 400 : 400 }
  );
}
