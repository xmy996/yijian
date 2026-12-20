import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getUserCommunityAccess } from "@/lib/server/community-store";
import { getCommunityMembership } from "@/lib/server/community-membership";
import { issueBelongsToCommunity } from "@/lib/server/community-scope";
import { relayFromBlockedAudit } from "@/lib/server/redline-relay";

const MANAGEMENT_ROLES = new Set(["admin", "facilitator", "committee"]);

/**
 * POST /api/console/redline-relay { issue_id }
 * 合规红线拦截后，由主任台触发协同接力：
 * 主任台行动卡 → 议小伴私下提醒责任人 → 小议在议题群发温和提示（全程写审计日志）。
 */
export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });

  let body: { issue_id?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "INVALID_JSON" }, { status: 400 });
  }
  const issueId = typeof body.issue_id === "string" ? body.issue_id.trim() : "";
  if (!issueId) return NextResponse.json({ error: "INVALID_ISSUE" }, { status: 400 });

  const admin = createAdminClient();
  const [{ data: profile }, access] = await Promise.all([
    admin.from("profiles").select("role").eq("id", user.id).maybeSingle(),
    getUserCommunityAccess(admin, user.id),
  ]);
  if (!MANAGEMENT_ROLES.has((profile?.role as string | undefined) ?? "")) {
    return NextResponse.json({ error: "FORBIDDEN", message: "仅主持人/管理员可触发协同接力" }, { status: 403 });
  }
  if (!access.communityId) {
    return NextResponse.json({ error: "NEEDS_COMMUNITY", message: "请先选择 / 申请加入小区" }, { status: 403 });
  }
  const membership = await getCommunityMembership(admin, user.id, access.communityId);
  if (membership !== "joined") {
    return NextResponse.json({ error: "NOT_JOINED", message: "加入申请通过后才能操作" }, { status: 403 });
  }
  // 跨社区直接拒绝
  const allowed = await issueBelongsToCommunity(admin, issueId, access.communityId);
  if (!allowed) {
    return NextResponse.json(
      { error: "CROSS_COMMUNITY", message: "不能跨小区触发协同接力" },
      { status: 403 }
    );
  }

  const result = await relayFromBlockedAudit(admin, {
    issueId,
    communityId: access.communityId,
    actorId: user.id,
  });
  if (!result.relayed && result.skipped === "NO_REDLINE") {
    return NextResponse.json({ error: "NO_REDLINE", message: "该议题没有红线拦截记录" }, { status: 404 });
  }
  return NextResponse.json({ ok: true, ...result });
}
