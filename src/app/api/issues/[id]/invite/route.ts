import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getUserCommunityAccess } from "@/lib/server/community-store";
import { issueBelongsToCommunity } from "@/lib/server/community-scope";
import {
  createIssueInvites,
  getIssueInviteOverview,
} from "@/lib/server/issue-invites";

/** 议题群 · 邀请邻居：发起人/主持人按楼栋与角色选人发出站内邀请。 */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  const admin = createAdminClient();
  const access = await getUserCommunityAccess(admin, user.id);
  if (!access.communityId) {
    return NextResponse.json({ error: "NEEDS_COMMUNITY", message: "请先选择小区并加入后再邀请邻居。" }, { status: 403 });
  }
  if (!(await issueBelongsToCommunity(admin, id, access.communityId))) {
    return NextResponse.json({ error: "CROSS_COMMUNITY", message: "不能跨小区查看或邀请其他议题的邻居。" }, { status: 403 });
  }
  const overview = await getIssueInviteOverview(admin, id, user.id);
  if (!overview) return NextResponse.json({ error: "NOT_FOUND" }, { status: 404 });
  return NextResponse.json(overview);
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });

  let body: { user_ids?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "INVALID_JSON" }, { status: 400 });
  }
  const targetUserIds = Array.isArray(body.user_ids)
    ? body.user_ids.filter((item): item is string => typeof item === "string")
    : [];
  if (targetUserIds.length === 0) {
    return NextResponse.json({ error: "NO_TARGETS", message: "请先选择要邀请的邻居。" }, { status: 400 });
  }

  const admin = createAdminClient();
  const access = await getUserCommunityAccess(admin, user.id);
  if (!access.communityId) {
    return NextResponse.json({ error: "NEEDS_COMMUNITY", message: "请先选择小区并加入后再邀请邻居。" }, { status: 403 });
  }
  if (!(await issueBelongsToCommunity(admin, id, access.communityId))) {
    return NextResponse.json({ error: "CROSS_COMMUNITY", message: "不能跨小区邀请其他议题的邻居。" }, { status: 403 });
  }
  const { data: profile } = await admin.from("profiles").select("display_name").eq("id", user.id).maybeSingle();
  const result = await createIssueInvites(admin, {
    issueId: id,
    inviterId: user.id,
    inviterName: (profile?.display_name as string | undefined) ?? "发起人",
    targetUserIds,
  });
  if (!result.ok) {
    const status = result.error === "FORBIDDEN" ? 403 : 500;
    return NextResponse.json(
      { error: result.error ?? "INVITE_FAILED", message: result.error === "FORBIDDEN" ? "只有发起人或主持人可以邀请邻居。" : "发送邀请失败，请稍后再试。" },
      { status }
    );
  }
  return NextResponse.json({ ok: true, created: result.created, skipped: result.skipped });
}
