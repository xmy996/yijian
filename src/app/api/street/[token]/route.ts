import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { communityName } from "@/lib/community";
import { buildStreetSnapshot, confirmEmergencyFiling, getStreetGrant } from "@/lib/server/street-store";
import { streetStats } from "@/lib/street-access";

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

export async function GET(_request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const admin = createAdminClient();
  const grant = await getStreetGrant(admin, token);
  if (!grant) return NextResponse.json({ error: "NOT_FOUND", message: "只读链接不存在" }, { status: 404 });
  if (!grant.active) {
    return NextResponse.json({ error: "EXPIRED", message: "只读链接已过期，请联系社区重新授权" }, { status: 410 });
  }

  const snapshot = await buildStreetSnapshot(admin, grant.community_id);
  const stats = streetStats(snapshot.issues, snapshot.redlines, snapshot.emergencies);
  return NextResponse.json({
    community_id: grant.community_id,
    community_name: communityName(grant.community_id),
    note: grant.note,
    created_at: grant.created_at,
    expires_at: grant.expires_at,
    stats,
    redlines: snapshot.redlines.slice(0, 12),
    emergencies: snapshot.emergencies.slice(0, 12),
    stage_buckets: stats.stage_buckets,
    readonly_notice: "上级监督视图：只能查看与备案，不能替居民发言、表态或投票。",
  });
}

export async function POST(request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  let body: { action?: unknown; issue_id?: unknown; note?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "INVALID_JSON" }, { status: 400 });
  }
  if (body.action !== "confirm_filing") {
    return NextResponse.json(
      { error: "READONLY", message: "街道办只读视图不能发言或投票，仅支持紧急事项备案确认。" },
      { status: 403 }
    );
  }
  const issueId = text(body.issue_id);
  if (!issueId) return NextResponse.json({ error: "MISSING_ISSUE" }, { status: 400 });

  const admin = createAdminClient();
  const grant = await getStreetGrant(admin, token);
  if (!grant || !grant.active) {
    return NextResponse.json({ error: "INVALID_TOKEN", message: "只读链接无效或已过期" }, { status: 403 });
  }

  const snapshot = await buildStreetSnapshot(admin, grant.community_id);
  const target = snapshot.emergencies.find((item) => item.issue_id === issueId);
  if (!target) {
    return NextResponse.json({ error: "NOT_ARCHIVED", message: "该议题没有已归档的紧急处置记录" }, { status: 400 });
  }

  const result = await confirmEmergencyFiling(admin, {
    token,
    communityId: grant.community_id,
    issueId,
    issueTitle: target.issue_title,
    actorId: null,
    note: text(body.note) || null,
  });
  if (!result.ok) {
    return NextResponse.json({ error: result.reason ?? "FILING_FAILED" }, { status: 400 });
  }
  return NextResponse.json({ ok: true, issue_id: issueId, filed_at: new Date().toISOString() });
}
