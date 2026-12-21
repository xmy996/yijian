import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getUserCommunityAccess, resolveCommunityName } from "@/lib/server/community-store";
import {
  getPendingJoinRequests,
  reviewCommunityJoin,
} from "@/lib/server/community-membership";
import {
  isWhitelistAutoApproveEnabled,
  loadWhitelistEntries,
  setWhitelistAutoApprove,
} from "@/lib/server/community-whitelist";
import { isManagementRole } from "@/lib/roles";

async function requireManager() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 }) };
  const admin = createAdminClient();
  const { data: profile } = await admin.from("profiles").select("role").eq("id", user.id).maybeSingle();
  if (!isManagementRole(profile?.role as string | undefined)) {
    return { error: NextResponse.json({ error: "FORBIDDEN", message: "只有主持人可以管理加入审批" }, { status: 403 }) };
  }
  const access = await getUserCommunityAccess(admin, user.id);
  if (!access.communityId) {
    return { error: NextResponse.json({ error: "NEEDS_COMMUNITY", message: "请先选择小区" }, { status: 403 }) };
  }
  return { admin, userId: user.id, communityId: access.communityId };
}

export async function GET() {
  const ctx = await requireManager();
  if ("error" in ctx) return ctx.error;
  const { admin, communityId } = ctx;
  const [pending, autoApprove, entries, communityName] = await Promise.all([
    getPendingJoinRequests(admin, communityId),
    isWhitelistAutoApproveEnabled(admin, communityId),
    loadWhitelistEntries(admin, communityId),
    resolveCommunityName(admin, communityId),
  ]);
  return NextResponse.json({
    community_id: communityId,
    community_name: communityName,
    auto_approve_whitelist: autoApprove,
    whitelist_count: entries.length,
    pending,
  });
}

export async function POST(request: Request) {
  const ctx = await requireManager();
  if ("error" in ctx) return ctx.error;
  const { admin, userId, communityId } = ctx;
  let body: { action?: unknown; auto_approve?: unknown; user_id?: unknown; decision?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "INVALID_JSON" }, { status: 400 });
  }

  if (body.action === "set_auto") {
    const autoApprove = body.auto_approve === true;
    await setWhitelistAutoApprove(admin, userId, communityId, autoApprove);
    return NextResponse.json({ ok: true, auto_approve_whitelist: autoApprove });
  }

  if (body.action === "review") {
    const targetUserId = typeof body.user_id === "string" ? body.user_id : "";
    if (!/^[0-9a-fA-F-]{36}$/.test(targetUserId)) {
      return NextResponse.json({ error: "INVALID_USER" }, { status: 400 });
    }
    const decision = body.decision === "reject" ? "reject" : "approve";
    const status = await reviewCommunityJoin(admin, userId, communityId, targetUserId, decision);
    await admin.from("audit_logs").insert({
      actor_id: userId,
      action: "community_join_reviewed",
      target_type: "community",
      target_id: null,
      metadata: { community_id: communityId, target_user_id: targetUserId, decision },
    });
    return NextResponse.json({ ok: true, user_id: targetUserId, status });
  }

  return NextResponse.json({ error: "UNKNOWN_ACTION" }, { status: 400 });
}
