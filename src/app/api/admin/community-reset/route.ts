import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { createCustomCommunityId, communityName } from "@/lib/community";
import {
  getIssueCommunityMap,
  getUserCommunity,
  resolveIssueCommunity,
  setUserCommunity,
} from "@/lib/server/community-store";

/**
 * 初始化全新社区：只清理操作者当前社区的议题与其级联消息、该社区专属知识，
 * 以及演示用的楼栋绑定；全局政策/程序知识和其他社区议题不动。
 *
 * mode = "blank" 时保留当前社区名称与 ID，只清空测试数据（议题、消息、任务、
 * 社区专属案例与楼栋绑定），用于当面演示前恢复一个空白社区。
 * 两种模式都不删除 auth 用户，避免误伤真实账号。
 */
export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });

  const admin = createAdminClient();
  const { data: profile } = await admin.from("profiles").select("role").eq("id", user.id).maybeSingle();
  if (!profile || !["facilitator", "admin"].includes(profile.role)) {
    return NextResponse.json(
      { error: "FORBIDDEN", message: "只有居委会主持人或管理员可以初始化社区" },
      { status: 403 }
    );
  }

  let body: { name?: unknown; mode?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "INVALID_JSON" }, { status: 400 });
  }
  const mode = body.mode === "blank" ? "blank" : "create";
  const name = typeof body.name === "string" ? body.name.trim().slice(0, 30) : "";
  if (mode === "create" && name.length < 2) {
    return NextResponse.json(
      { error: "INVALID_COMMUNITY_NAME", message: "请填写至少 2 个字的新社区名称。" },
      { status: 400 }
    );
  }

  const previousCommunityId = await getUserCommunity(admin, user.id);
  const { data: issueRows, error: issueError } = await admin.from("issues").select("id").limit(1000);
  if (issueError) {
    return NextResponse.json({ error: "RESET_READ_FAILED", message: issueError.message }, { status: 500 });
  }
  const issueIds = (issueRows ?? []).map((row) => row.id as string);
  const communityMap = await getIssueCommunityMap(admin, issueIds);
  const removedIds = issueIds.filter(
    (issueId) => resolveIssueCommunity(issueId, communityMap) === previousCommunityId
  );

  if (removedIds.length > 0) {
    const { error: auditError } = await admin
      .from("audit_logs")
      .delete()
      .eq("target_type", "issue")
      .in("target_id", removedIds);
    if (auditError) {
      return NextResponse.json({ error: "RESET_AUDIT_FAILED", message: auditError.message }, { status: 500 });
    }
    // issues 的房间、消息、成员、立场卡、方案与任务均由外键级联删除
    const { error: deleteError } = await admin.from("issues").delete().in("id", removedIds);
    if (deleteError) {
      return NextResponse.json({ error: "RESET_ISSUES_FAILED", message: deleteError.message }, { status: 500 });
    }
  }

  const [{ error: kbError }, { error: buildingError }] = await Promise.all([
    admin.from("kb_entries").delete().eq("community_id", previousCommunityId),
    admin.from("audit_logs").delete().eq("action", "user_building"),
  ]);
  if (kbError || buildingError) {
    return NextResponse.json(
      { error: "RESET_BINDINGS_FAILED", message: (kbError ?? buildingError)?.message ?? "清理失败" },
      { status: 500 }
    );
  }

  if (mode === "blank") {
    const keptName = communityName(previousCommunityId);
    const { error: blankError } = await admin.from("audit_logs").insert([
      {
        actor_id: user.id,
        action: "community_profile_updated",
        target_type: "community",
        target_id: null,
        metadata: { community_id: previousCommunityId, description: "", tags: [] },
      },
      {
        actor_id: user.id,
        action: "community_blank_reset",
        target_type: "community",
        target_id: null,
        metadata: {
          community_id: previousCommunityId,
          removed_issues: removedIds.length,
          kept_auth_users: true,
          scope: "issues,messages,messages_payload,tasks,kb_entries,building_bindings",
        },
      },
    ]);
    if (blankError) {
      return NextResponse.json({ error: "RESET_AUDIT_FAILED", message: blankError.message }, { status: 500 });
    }
    return NextResponse.json({
      community_id: previousCommunityId,
      name: keptName,
      removed_issues: removedIds.length,
      empty: true,
      mode: "blank",
      kept_auth_users: true,
    });
  }

  const communityId = createCustomCommunityId(name);
  await setUserCommunity(admin, user.id, communityId);
  const { error: profileError } = await admin.from("audit_logs").insert([
    {
      actor_id: user.id,
      action: "community_created",
      target_type: "community",
      target_id: null,
      metadata: { community_id: communityId, name },
    },
    {
      actor_id: user.id,
      action: "community_profile_updated",
      target_type: "community",
      target_id: null,
      metadata: { community_id: communityId, description: "", tags: [] },
    },
    {
      actor_id: user.id,
      action: "community_reset",
      target_type: "community",
      target_id: null,
      metadata: {
        previous_community_id: previousCommunityId,
        community_id: communityId,
        removed_issues: removedIds.length,
      },
    },
  ]);
  if (profileError) {
    return NextResponse.json({ error: "COMMUNITY_CREATE_FAILED", message: profileError.message }, { status: 500 });
  }

  return NextResponse.json({
    community_id: communityId,
    name,
    removed_issues: removedIds.length,
    empty: true,
  });
}
