import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { isCommunityId, communityName } from "@/lib/community";
import { getUserCommunityAccess, resolveCommunityName, setUserCommunity } from "@/lib/server/community-store";
import { applyCommunityJoin, ensureAutoJoined } from "@/lib/server/community-membership";
import { setUserBuilding } from "@/lib/server/grid-store";
import {
  countRecentWhitelistAttempts,
  isWhitelistAutoApproveEnabled,
  loadWhitelistEntries,
  logWhitelistAttempt,
} from "@/lib/server/community-whitelist";
import { matchWhitelistEntry, whitelistRoleToProfileRole } from "@/lib/whitelist";

export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });

  let body: {
    community_id?: unknown;
    name?: unknown;
    building?: unknown;
    room?: unknown;
    phone_tail?: unknown;
    invite_code?: unknown;
    confirm?: unknown;
  };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "INVALID_JSON" }, { status: 400 });
  }

  const admin = createAdminClient();
  const access = await getUserCommunityAccess(admin, user.id);
  const requested =
    typeof body.community_id === "string" && isCommunityId(body.community_id) ? body.community_id : "";
  if (access.communityId && requested && requested !== access.communityId) {
    return NextResponse.json(
      { error: "CROSS_COMMUNITY", message: "请在当前小区内完成预登记绑定；切换小区后才会校验新小区名单。" },
      { status: 403 }
    );
  }
  const targetCommunity = requested || access.communityId || null;

  const attempts = await countRecentWhitelistAttempts(admin, user.id);
  if (attempts >= 5) {
    return NextResponse.json(
      { error: "TOO_MANY_ATTEMPTS", message: "尝试次数过多，请稍后再试，或直接提交加入申请等待审批。" },
      { status: 429 }
    );
  }

  const entries = await loadWhitelistEntries(admin, targetCommunity);
  const match = matchWhitelistEntry(entries, {
    name: body.name,
    building: body.building,
    room: body.room,
    phone_tail: body.phone_tail,
    invite_code: body.invite_code,
    community_id: targetCommunity,
  });

  if (!match.matched || !match.entry) {
    await logWhitelistAttempt(admin, user.id, { matched: false, success: false, communityId: targetCommunity, reason: "no_match" });
    return NextResponse.json({
      matched: false,
      needs_application: true,
      message: "未匹配到本小区预登记信息，可直接提交加入申请，等待管理员审批。",
    });
  }

  // 不返回名单内容；命中后必须由用户显式确认绑定，才写入社区关系
  if (body.confirm !== true) {
    return NextResponse.json({
      matched: true,
      needs_confirmation: true,
      message: "信息匹配成功。请确认绑定姓名与楼栋/房号后加入，确认前不会修改你的社区归属。",
    });
  }

  const entry = match.entry;
  const communityId = entry.community_id;
  await setUserCommunity(admin, user.id, communityId);
  const profileRole = whitelistRoleToProfileRole(entry.role);
  await admin
    .from("profiles")
    .upsert({ id: user.id, display_name: entry.name, role: profileRole }, { onConflict: "id" });
  if (/^[1-6]号楼$/.test(entry.building)) {
    try {
      await setUserBuilding(admin, user.id, entry.building);
    } catch {
      // 楼栋写入失败不阻断加入
    }
  }
  if (entry.building || entry.room) {
    await admin.from("audit_logs").insert({
      actor_id: user.id,
      action: "user_room",
      target_type: "profile",
      target_id: user.id,
      metadata: {
        community_id: communityId,
        building: entry.building,
        room: entry.room,
        source: "whitelist_claim",
      },
    });
  }

  const autoApprove = await isWhitelistAutoApproveEnabled(admin, communityId);
  let status: "joined" | "pending";
  if (autoApprove) {
    status = (await ensureAutoJoined(admin, user.id, communityId, "whitelist")) as "joined" | "pending";
  } else {
    status = (await applyCommunityJoin(admin, user.id, communityId)) as "joined" | "pending";
  }
  await admin.from("audit_logs").insert({
    actor_id: user.id,
    action: "community_whitelist_claimed",
    target_type: "community",
    target_id: null,
    metadata: {
      community_id: communityId,
      factors: match.factors,
      auto_approve: autoApprove,
      status,
    },
  });
  await logWhitelistAttempt(admin, user.id, { matched: true, success: status === "joined", communityId, reason: autoApprove ? "auto_approve" : "queued_review" });

  return NextResponse.json({
    matched: true,
    joined: status === "joined",
    status,
    community_id: communityId,
    community_name: await resolveCommunityName(admin, communityId).catch(() => communityName(communityId)),
    message:
      status === "joined"
        ? "已确认绑定并自动通过，欢迎进入社区大群。"
        : "已确认绑定；管理员暂时关闭了白名单自动通过，已转入加入申请等待审批。",
  });
}
