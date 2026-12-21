import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getUserCommunityAccess } from "@/lib/server/community-store";
import { isManagementRole } from "@/lib/roles";
import { canIssuePunishment, PUNISHMENT_LABEL } from "@/lib/content-safety";
import {
  APPEAL_ACTION,
  MODERATION_DECISION_ACTION,
  MODERATION_QUEUE_ACTION,
  PUNISHMENT_ACTION,
  REPORT_ACTION,
  loadModerationDecisions,
} from "@/lib/server/content-safety-server";

async function requireManager() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 }) };
  const admin = createAdminClient();
  const { data: profile } = await admin.from("profiles").select("role").eq("id", user.id).maybeSingle();
  if (!isManagementRole(profile?.role as string | undefined)) {
    return { error: NextResponse.json({ error: "FORBIDDEN", message: "只有主持人可以处理内容审核" }, { status: 403 }) };
  }
  const access = await getUserCommunityAccess(admin, user.id);
  if (!access.communityId) return { error: NextResponse.json({ error: "NEEDS_COMMUNITY" }, { status: 403 }) };
  return { admin, userId: user.id, communityId: access.communityId };
}

export async function GET() {
  const ctx = await requireManager();
  if ("error" in ctx) return ctx.error;
  const { admin, communityId } = ctx;
  const [queueRes, reportRes, appealRes, punishRes] = await Promise.all([
    admin.from("audit_logs").select("id, actor_id, metadata, created_at").eq("action", MODERATION_QUEUE_ACTION).order("created_at", { ascending: false }).limit(120),
    admin.from("audit_logs").select("id, actor_id, metadata, created_at").eq("action", REPORT_ACTION).order("created_at", { ascending: false }).limit(80),
    admin.from("audit_logs").select("id, actor_id, metadata, created_at").eq("action", APPEAL_ACTION).order("created_at", { ascending: false }).limit(80),
    admin.from("audit_logs").select("id, actor_id, metadata, created_at").eq("action", PUNISHMENT_ACTION).order("created_at", { ascending: false }).limit(80),
  ]);
  const queueRows = (queueRes.data ?? []).filter((row) => ((row.metadata ?? {}) as Record<string, unknown>).community_id === communityId);
  const decisions = await loadModerationDecisions(admin, queueRows.map((row) => row.id as string));
  const pending = queueRows
    .filter((row) => !decisions.has(row.id as string))
    .map((row) => {
      const meta = (row.metadata ?? {}) as Record<string, unknown>;
      return {
        id: row.id as string,
        user_id: meta.user_id ?? row.actor_id,
        author_name: meta.author_name ?? "邻居",
        body: meta.body ?? "",
        kind: meta.kind ?? "message",
        surface: meta.surface ?? "community_group",
        category: meta.category ?? "medium",
        category_label: meta.category_label ?? "需人工确认",
        reason: meta.reason ?? "",
        created_at: row.created_at as string,
      };
    });
  const reports = (reportRes.data ?? [])
    .filter((row) => ((row.metadata ?? {}) as Record<string, unknown>).community_id === communityId)
    .map((row) => {
      const meta = (row.metadata ?? {}) as Record<string, unknown>;
      return {
        id: row.id as string,
        reporter_id: meta.reporter_id ?? row.actor_id,
        target_type: meta.target_type ?? "message",
        target_id: meta.target_id ?? null,
        content: meta.content ?? "",
        reason: meta.reason ?? "",
        ai_level: meta.ai_level ?? "low",
        ai_category: meta.ai_category ?? "none",
        created_at: row.created_at as string,
      };
    });
  const appeals = (appealRes.data ?? [])
    .filter((row) => ((row.metadata ?? {}) as Record<string, unknown>).community_id === communityId)
    .map((row) => {
      const meta = (row.metadata ?? {}) as Record<string, unknown>;
      return {
        id: row.id as string,
        user_id: meta.user_id ?? row.actor_id,
        reason: meta.reason ?? "",
        message: meta.message ?? "",
        status: meta.status ?? "pending",
        created_at: row.created_at as string,
      };
    });
  const punishments = (punishRes.data ?? [])
    .filter((row) => ((row.metadata ?? {}) as Record<string, unknown>).community_id === communityId)
    .map((row) => {
      const meta = (row.metadata ?? {}) as Record<string, unknown>;
      return {
        id: row.id as string,
        user_id: row.actor_id,
        type: meta.type ?? "warning",
        label: PUNISHMENT_LABEL[(meta.type as keyof typeof PUNISHMENT_LABEL) ?? "warning"] ?? "警告",
        reason: meta.reason ?? "",
        revoked: meta.revoked === true,
        expires_at: meta.expires_at ?? null,
        created_at: row.created_at as string,
      };
    });

  return NextResponse.json({
    community_id: communityId,
    pending_queue: pending,
    reports,
    appeals,
    punishments,
  });
}

export async function POST(request: Request) {
  const ctx = await requireManager();
  if ("error" in ctx) return ctx.error;
  const { admin, userId, communityId } = ctx;
  let body: {
    action?: unknown;
    queue_id?: unknown;
    decision?: unknown;
    user_id?: unknown;
    type?: unknown;
    reason?: unknown;
    manual_review?: unknown;
    expires_at?: unknown;
    appeal_id?: unknown;
  };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "INVALID_JSON" }, { status: 400 });
  }
  const action = typeof body.action === "string" ? body.action : "";

  if (action === "review_queue") {
    const queueId = typeof body.queue_id === "string" ? body.queue_id : "";
    if (!/^[0-9a-fA-F-]{36}$/.test(queueId)) return NextResponse.json({ error: "INVALID_QUEUE" }, { status: 400 });
    const decision = body.decision === "reject" ? "rejected" : "approved";
    const { data: queueRow } = await admin
      .from("audit_logs")
      .select("id, actor_id, metadata")
      .eq("action", MODERATION_QUEUE_ACTION)
      .eq("id", queueId)
      .maybeSingle();
    if (!queueRow) return NextResponse.json({ error: "QUEUE_NOT_FOUND" }, { status: 404 });
    const meta = (queueRow.metadata ?? {}) as Record<string, unknown>;
    if (meta.community_id !== communityId) return NextResponse.json({ error: "CROSS_COMMUNITY" }, { status: 403 });
    await admin.from("audit_logs").insert({
      actor_id: userId,
      action: MODERATION_DECISION_ACTION,
      target_type: "content",
      target_id: null,
      metadata: { queue_id: queueId, decision, reviewed_by: userId, community_id: communityId },
    });
    if (decision === "approved" && meta.kind === "message" && meta.surface === "community_group") {
      await admin.from("audit_logs").insert({
        actor_id: (meta.user_id as string) ?? (queueRow.actor_id as string),
        action: "community_group_message",
        target_type: "community_group",
        target_id: null,
        metadata: {
          community_id: communityId,
          body: meta.body,
          author_id: meta.user_id ?? queueRow.actor_id,
          author_name: meta.author_name ?? "邻居",
          author_role: "resident",
          moderation_approved: true,
        },
      });
    }
    if (decision === "approved" && (meta.kind === "suggestion_card" || meta.kind === "demand_card")) {
      await admin.from("audit_logs").insert({
        actor_id: (meta.user_id as string) ?? (queueRow.actor_id as string),
        action: "waiting_room_moderation_note",
        target_type: "waiting_room",
        target_id: null,
        metadata: { queue_id: queueId, decision, community_id: communityId },
      });
    }
    return NextResponse.json({ ok: true, queue_id: queueId, decision });
  }

  if (action === "punish") {
    const targetUserId = typeof body.user_id === "string" ? body.user_id : "";
    if (!/^[0-9a-fA-F-]{36}$/.test(targetUserId)) return NextResponse.json({ error: "INVALID_USER" }, { status: 400 });
    const type = typeof body.type === "string" ? body.type : "";
    const check = canIssuePunishment(type, body.manual_review === true);
    if (!check.ok) return NextResponse.json({ error: "MANUAL_REVIEW_REQUIRED", message: check.message }, { status: 400 });
    const reason = typeof body.reason === "string" && body.reason.trim() ? body.reason.trim().slice(0, 200) : "违反社区内容规范";
    const expiresAt =
      type === "mute" && typeof body.expires_at === "string" && body.expires_at
        ? body.expires_at
        : type === "mute"
          ? new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString()
          : null;
    await admin.from("audit_logs").insert({
      actor_id: targetUserId,
      action: PUNISHMENT_ACTION,
      target_type: "content",
      target_id: null,
      metadata: {
        community_id: communityId,
        type,
        label: PUNISHMENT_LABEL[type as keyof typeof PUNISHMENT_LABEL],
        reason,
        issued_by: userId,
        manual_review: body.manual_review === true,
        expires_at: expiresAt,
      },
    });
    return NextResponse.json({ ok: true, type, manual_review: body.manual_review === true });
  }

  if (action === "resolve_appeal") {
    const appealId = typeof body.appeal_id === "string" ? body.appeal_id : "";
    if (!/^[0-9a-fA-F-]{36}$/.test(appealId)) return NextResponse.json({ error: "INVALID_APPEAL" }, { status: 400 });
    const { data: appealRow } = await admin
      .from("audit_logs")
      .select("id, actor_id, metadata")
      .eq("action", APPEAL_ACTION)
      .eq("id", appealId)
      .maybeSingle();
    if (!appealRow) return NextResponse.json({ error: "APPEAL_NOT_FOUND" }, { status: 404 });
    const meta = (appealRow.metadata ?? {}) as Record<string, unknown>;
    if (meta.community_id !== communityId) return NextResponse.json({ error: "CROSS_COMMUNITY" }, { status: 403 });
    const decision = body.decision === "reject" ? "rejected" : "approved";
    await admin.from("audit_logs").insert([
      {
        actor_id: userId,
        action: "content_appeal_resolved",
        target_type: "content",
        target_id: null,
        metadata: { appeal_id: appealId, decision, resolved_by: userId, community_id: communityId },
      },
      ...(decision === "approved"
        ? [
            {
              actor_id: (meta.user_id as string) ?? (appealRow.actor_id as string),
              action: PUNISHMENT_ACTION,
              target_type: "content",
              target_id: null,
              metadata: { community_id: communityId, revoked: true, reason: "申诉通过，撤销处罚", issued_by: userId },
            },
          ]
        : []),
    ]);
    return NextResponse.json({ ok: true, appeal_id: appealId, decision });
  }

  return NextResponse.json({ error: "UNKNOWN_ACTION" }, { status: 400 });
}
