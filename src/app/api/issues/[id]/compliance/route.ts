import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { loadIssueContext } from "@/lib/server/issue-context";
import { isManagementRole } from "@/lib/roles";
import {
  buildComplianceReport,
  complianceDigestCore,
  formatChecksum,
  sha256Hex,
  type ComplianceSource,
  type OfflineRecordInput,
} from "@/lib/compliance-trace";

const ISSUE_ACTION = "compliance_report_issued";
const OFFLINE_ACTION = "offline_session_recorded";
const ATTACHMENT_BUCKET = "room-attachments";

type Admin = ReturnType<typeof createAdminClient>;

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function asText(value: unknown, fallback = ""): string {
  return typeof value === "string" && value.trim() ? value.trim() : fallback;
}

function asCount(value: unknown): number {
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? Math.round(parsed) : 0;
}

function offlineFromLog(row: {
  id: string;
  created_at: string;
  metadata: unknown;
}): OfflineRecordInput {
  const metadata = record(row.metadata);
  return {
    id: row.id,
    held_at: asText(metadata.held_at) || null,
    signed_count: asCount(metadata.signed_count),
    photos: Array.isArray(metadata.photos)
      ? (metadata.photos as unknown[]).filter((item): item is string => typeof item === "string")
      : [],
    notes: asText(metadata.notes) || null,
    recorder_name: asText(metadata.recorder_name) || null,
    created_at: row.created_at,
    ai_scanned: metadata.ai_scanned === true,
  };
}

/** 读取议题全链路真实记录，交给纯函数生成报告；不在此处做任何推断。 */
async function loadSource(admin: Admin, issueId: string): Promise<ComplianceSource | null> {
  const { data: issue } = await admin
    .from("issues")
    .select(
      "id, title, description, template_type, created_by, current_stage, consensus_threshold, positioning_round, created_at, updated_at, closed_at, closure_type"
    )
    .eq("id", issueId)
    .maybeSingle();
  if (!issue) return null;

  const [
    { data: memberRows },
    { data: messageRows },
    { data: cardRows },
    { data: pauseRows },
    { data: bundleRows },
    { data: consensusRow },
    { data: taskRows },
    { data: auditRows },
  ] = await Promise.all([
    admin
      .from("issue_members")
      .select("user_id, stakeholder_type, joined_at")
      .eq("issue_id", issueId)
      .order("joined_at", { ascending: true }),
    admin
      .from("room_messages")
      .select("id, sender_id, message_type, body, payload, created_at")
      .eq("issue_id", issueId)
      .order("created_at", { ascending: true })
      .limit(2000),
    admin
      .from("position_cards")
      .select("user_id, position, round_number, status, created_at")
      .eq("issue_id", issueId)
      .order("created_at", { ascending: true }),
    admin
      .from("pause_reports")
      .select("trigger_reason, reached_consensus, unresolved, missing_info, minority_opinions, created_at")
      .eq("issue_id", issueId)
      .order("created_at", { ascending: true }),
    admin
      .from("proposal_bundles")
      .select("id, bundle_label, satisfies, unmet, created_at")
      .eq("issue_id", issueId)
      .order("created_at", { ascending: true }),
    admin
      .from("consensus_cards")
      .select("status, content, confirmed_at, created_at")
      .eq("issue_id", issueId)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    admin
      .from("tasks")
      .select("description, assignee_type, due_date, status, created_at")
      .eq("issue_id", issueId)
      .order("created_at", { ascending: true }),
    admin
      .from("audit_logs")
      .select("id, actor_id, action, metadata, created_at")
      .eq("target_type", "issue")
      .eq("target_id", issueId)
      .order("created_at", { ascending: true })
      .limit(800),
  ]);

  const bundleIds = (bundleRows ?? []).map((row) => row.id as string);
  const { data: evaluationRows } = bundleIds.length
    ? await admin.from("bundle_evaluations").select("bundle_id, evaluation, created_at").in("bundle_id", bundleIds)
    : { data: [] as Array<{ bundle_id: string; evaluation: string; created_at: string | null }> };

  const profileIds = Array.from(
    new Set(
      [
        issue.created_by as string | null,
        ...(memberRows ?? []).map((row) => row.user_id as string),
        ...(messageRows ?? []).map((row) => row.sender_id as string),
        ...(cardRows ?? []).map((row) => row.user_id as string),
        ...(auditRows ?? []).map((row) => row.actor_id as string | null),
      ].filter((id): id is string => Boolean(id))
    )
  );
  const { data: profiles } = profileIds.length
    ? await admin.from("profiles").select("id, display_name").in("id", profileIds)
    : { data: [] as Array<{ id: string; display_name: string }> };
  const nameOf = new Map((profiles ?? []).map((row) => [row.id as string, (row.display_name as string) || "居民"]));

  const offline = (auditRows ?? [])
    .filter((row) => row.action === OFFLINE_ACTION)
    .map((row) => offlineFromLog({ id: row.id as string, created_at: row.created_at as string, metadata: row.metadata }))
    .sort((a, b) => (a.held_at ?? a.created_at).localeCompare(b.held_at ?? b.created_at));

  // 出具报告本身也会写一条审计日志；它不属于议题事实，必须排除，否则校验码会因“出具动作”而自我变化。
  const issueAuditRows = (auditRows ?? []).filter((row) => row.action !== ISSUE_ACTION);

  return {
    issue: {
      id: issue.id as string,
      title: (issue.title as string) ?? "未命名议题",
      template_type: (issue.template_type as string) ?? "resource_allocation",
      description: (issue.description as string | null) ?? null,
      created_by: (issue.created_by as string | null) ?? null,
      created_by_name: nameOf.get(issue.created_by as string) ?? "发起人",
      current_stage: (issue.current_stage as string) ?? "DRAFT",
      consensus_threshold: Number(issue.consensus_threshold ?? 0.7),
      positioning_round: Number(issue.positioning_round ?? 1),
      created_at: issue.created_at as string,
      updated_at: issue.updated_at as string,
      closed_at: (issue.closed_at as string | null) ?? null,
      closure_type: (issue.closure_type as string | null) ?? null,
    },
    members: (memberRows ?? []).map((row) => ({
      user_id: row.user_id as string,
      display_name: nameOf.get(row.user_id as string) ?? "居民",
      stakeholder_type: (row.stakeholder_type as string) ?? "resident",
      joined_at: row.joined_at as string,
    })),
    messages: (messageRows ?? []).map((row) => ({
      id: row.id as string,
      sender_id: row.sender_id as string,
      sender_name: nameOf.get(row.sender_id as string) ?? "居民",
      message_type: (row.message_type as string) ?? "text",
      body: (row.body as string) ?? "",
      payload: record(row.payload),
      created_at: row.created_at as string,
    })),
    positionCards: (cardRows ?? []).map((row) => ({
      user_id: row.user_id as string,
      display_name: nameOf.get(row.user_id as string) ?? "居民",
      position: (row.position as string) ?? "",
      round_number: Number(row.round_number ?? 1),
      status: (row.status as string) ?? "draft",
      created_at: row.created_at as string,
    })),
    pauses: (pauseRows ?? []).map((row) => ({
      trigger_reason: (row.trigger_reason as string) ?? "",
      reached_consensus: row.reached_consensus,
      unresolved: row.unresolved,
      missing_info: (row.missing_info as string | null) ?? null,
      minority_opinions: row.minority_opinions,
      created_at: row.created_at as string,
    })),
    bundles: (bundleRows ?? []).map((row) => ({
      id: row.id as string,
      bundle_label: (row.bundle_label as string) ?? "方案包",
      satisfies: row.satisfies,
      unmet: row.unmet,
      created_at: row.created_at as string,
    })),
    evaluations: (evaluationRows ?? []).map((row) => ({
      bundle_id: row.bundle_id as string,
      evaluation: row.evaluation as string,
      created_at: (row.created_at as string | null) ?? null,
    })),
    consensus: consensusRow
      ? {
          status: (consensusRow.status as string) ?? "draft",
          content: record(consensusRow.content),
          confirmed_at: (consensusRow.confirmed_at as string | null) ?? null,
          created_at: consensusRow.created_at as string,
        }
      : null,
    tasks: (taskRows ?? []).map((row) => ({
      description: (row.description as string) ?? "",
      assignee_type: (row.assignee_type as string | null) ?? null,
      due_date: (row.due_date as string | null) ?? null,
      status: (row.status as string) ?? "pending",
      created_at: row.created_at as string,
    })),
    offline,
    auditLogs: issueAuditRows.map((row) => ({
      action: row.action as string,
      actor_name: row.actor_id ? nameOf.get(row.actor_id as string) ?? "系统" : "系统",
      metadata: record(row.metadata),
      created_at: row.created_at as string,
    })),
  };
}

async function signedPhotoUrls(admin: Admin, photos: string[]): Promise<Record<string, string>> {
  if (photos.length === 0) return {};
  const { data } = await admin.storage.from(ATTACHMENT_BUCKET).createSignedUrls(photos.slice(0, 24), 60 * 60);
  const map: Record<string, string> = {};
  for (const item of data ?? []) {
    if (item.path && item.signedUrl) map[item.path] = item.signedUrl;
  }
  return map;
}

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const context = await loadIssueContext(id);
  if (!context) {
    return NextResponse.json({ error: "UNAUTHORIZED_OR_NOT_FOUND" }, { status: 401 });
  }
  if (!context.isHost && !isManagementRole(context.role)) {
    return NextResponse.json(
      { error: "FORBIDDEN", message: "只有议题发起人、居委会或物业可以查看合规溯源报告" },
      { status: 403 }
    );
  }

  const admin = createAdminClient();
  const source = await loadSource(admin, id);
  if (!source) return NextResponse.json({ error: "ISSUE_NOT_FOUND" }, { status: 404 });

  const report = buildComplianceReport(source);
  const digest = await sha256Hex(complianceDigestCore(report));
  const checksum = formatChecksum(digest);

  const { data: issued } = await admin
    .from("audit_logs")
    .select("metadata, created_at")
    .eq("action", ISSUE_ACTION)
    .eq("target_type", "issue")
    .eq("target_id", id)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  const issuedMeta = record(issued?.metadata);

  const photoUrls = await signedPhotoUrls(
    admin,
    report.offline.flatMap((item) => item.photos)
  );

  return NextResponse.json({
    report,
    digest,
    checksum,
    photo_urls: photoUrls,
    issued: issued
      ? {
          at: issued.created_at as string,
          digest: asText(issuedMeta.digest),
          checksum: asText(issuedMeta.checksum),
          tampered: asText(issuedMeta.digest) !== digest,
        }
      : null,
  });
}

/** 生成并存档一次校验码；存档后任何记录变更都会在下次核对时被识别为“已变更”。 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const context = await loadIssueContext(id);
  if (!context) {
    return NextResponse.json({ error: "UNAUTHORIZED_OR_NOT_FOUND" }, { status: 401 });
  }
  if (!context.isHost && !isManagementRole(context.role)) {
    return NextResponse.json(
      { error: "FORBIDDEN", message: "只有议题发起人、居委会或物业可以出具合规报告" },
      { status: 403 }
    );
  }

  let body: { action?: unknown } = {};
  try {
    body = (await request.json()) as { action?: unknown };
  } catch {
    body = {};
  }
  if (body.action && body.action !== "issue") {
    return NextResponse.json({ error: "UNSUPPORTED_ACTION" }, { status: 400 });
  }

  const admin = createAdminClient();
  const source = await loadSource(admin, id);
  if (!source) return NextResponse.json({ error: "ISSUE_NOT_FOUND" }, { status: 404 });

  const report = buildComplianceReport(source);
  const digest = await sha256Hex(complianceDigestCore(report));
  const checksum = formatChecksum(digest);
  const { error } = await admin.from("audit_logs").insert({
    actor_id: context.userId,
    action: ISSUE_ACTION,
    target_type: "issue",
    target_id: id,
    metadata: {
      digest,
      checksum,
      generated_at: report.generated_at,
      stage: report.issue.current_stage,
      event_count: report.events.length,
      minority_count: report.stats.minority_count,
    },
  });
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  return NextResponse.json({ digest, checksum, issued_at: report.generated_at }, { status: 201 });
}
