import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { isManagementRole } from "@/lib/roles";
import {
  getIssueCommunityMap,
  getUserCommunity,
  resolveIssueCommunity,
} from "@/lib/server/community-store";
import { communityName } from "@/lib/community";
import { metricsForTemplate, type InterestMetric } from "@/lib/interest-metrics";
import {
  buildPracticePack,
  maskPracticeText,
  validatePracticePack,
  type PracticePack,
} from "@/lib/practice-library";

const PUBLISH_ACTION = "practice_published";

type Admin = ReturnType<typeof createAdminClient>;

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function packFromMetadata(id: string, metadata: unknown, createdAt: string) {
  const parsed = validatePracticePack(record(metadata));
  if (!parsed.ok) return null;
  return {
    ...parsed.pack,
    id,
    published_at: createdAt,
    community_id: typeof record(metadata).community_id === "string" ? record(metadata).community_id : null,
  };
}

export async function GET(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });

  const url = new URL(request.url);
  const query = (url.searchParams.get("q") ?? "").trim().toLowerCase();
  const templateFilter = url.searchParams.get("template_type") ?? "";

  const admin = createAdminClient();
  const [{ data: rows }, communityId, { data: profile }] = await Promise.all([
    admin
      .from("audit_logs")
      .select("id, metadata, created_at")
      .eq("action", PUBLISH_ACTION)
      .order("created_at", { ascending: false })
      .limit(300),
    getUserCommunity(admin, user.id),
    admin.from("profiles").select("role").eq("id", user.id).maybeSingle(),
  ]);

  const latest = new Map<string, NonNullable<ReturnType<typeof packFromMetadata>>>();
  for (const row of rows ?? []) {
    const pack = packFromMetadata(row.id as string, row.metadata, row.created_at as string);
    if (!pack) continue;
    const key = pack.source_issue_id || pack.id || "";
    if (!key || latest.has(key)) continue;
    latest.set(key, pack);
  }

  const publishedIssueIds = new Set(
    Array.from(latest.values())
      .map((pack) => pack.source_issue_id)
      .filter((id): id is string => Boolean(id))
  );

  const practices = Array.from(latest.values())
    .filter((pack) => {
      // 极简表决没有可复用的协商阶段与谈拢卡结构，不进入抄作业库
      if (pack.template_type === "quick_poll") return false;
      if (templateFilter && pack.template_type !== templateFilter) return false;
      if (!query) return true;
      const haystack = `${pack.title} ${pack.summary} ${pack.framework} ${pack.tags.join(" ")}`.toLowerCase();
      return haystack.includes(query);
    })
    .map((pack) => ({
      id: pack.id,
      title: pack.title,
      summary: pack.summary,
      template_type: pack.template_type,
      tags: pack.tags,
      community_label: pack.community_label,
      published_at: pack.published_at,
      consensus_threshold: pack.consensus_threshold,
      framework: pack.framework,
      metrics: pack.metrics,
      stage_playbook: pack.stage_playbook,
      consensus_skeleton: pack.consensus_skeleton,
      stats: pack.stats,
    }));

  let candidates: Array<{
    id: string;
    title: string;
    template_type: string;
    closed_at: string | null;
    published: boolean;
  }> = [];

  if (isManagementRole(profile?.role as string | undefined)) {
    const { data: closedIssues } = await admin
      .from("issues")
      .select("id, title, template_type, closed_at, created_by")
      .eq("current_stage", "CLOSED")
      .eq("closure_type", "closed_with_consensus")
      .order("closed_at", { ascending: false })
      .limit(200);
    const map = await getIssueCommunityMap(
      admin,
      (closedIssues ?? []).map((issue) => issue.id as string)
    );
    candidates = (closedIssues ?? [])
      .filter((issue) => issue.template_type !== "quick_poll")
      .filter((issue) => resolveIssueCommunity(issue.id as string, map) === communityId)
      .map((issue) => ({
        id: issue.id as string,
        title: maskPracticeText((issue.title as string) ?? "", communityName(communityId)).slice(0, 60),
        template_type: (issue.template_type as string) ?? "resource_allocation",
        closed_at: (issue.closed_at as string | null) ?? null,
        published: publishedIssueIds.has(issue.id as string),
      }));
  }

  return NextResponse.json({
    practices,
    candidates,
    community_id: communityId,
    community_name: communityName(communityId),
    can_publish: isManagementRole(profile?.role as string | undefined),
  });
}

async function loadMetrics(admin: Admin, issueId: string, templateType: string, title: string): Promise<InterestMetric[]> {
  const { data } = await admin
    .from("room_messages")
    .select("payload, created_at")
    .eq("issue_id", issueId)
    .eq("message_type", "system")
    .order("created_at", { ascending: false })
    .limit(50);
  for (const row of data ?? []) {
    const payload = record(row.payload);
    if (payload.kind !== "interest_metrics" || !Array.isArray(payload.metrics)) continue;
    const metrics = (payload.metrics as unknown[]).filter(
      (item): item is InterestMetric =>
        Boolean(item) &&
        typeof item === "object" &&
        typeof (item as InterestMetric).id === "string" &&
        typeof (item as InterestMetric).label === "string"
    );
    if (metrics.length > 0) return metrics;
  }
  return metricsForTemplate(templateType, title);
}

export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });

  let body: { issue_id?: unknown } = {};
  try {
    body = (await request.json()) as { issue_id?: unknown };
  } catch {
    return NextResponse.json({ error: "INVALID_JSON" }, { status: 400 });
  }
  const issueId = typeof body.issue_id === "string" ? body.issue_id.trim() : "";
  if (!issueId) return NextResponse.json({ error: "ISSUE_ID_REQUIRED" }, { status: 400 });

  const admin = createAdminClient();
  const [{ data: issue }, { data: profile }] = await Promise.all([
    admin
      .from("issues")
      .select(
        "id, title, description, template_type, consensus_threshold, positioning_round, current_stage, closure_type, closed_at, created_at, created_by"
      )
      .eq("id", issueId)
      .maybeSingle(),
    admin.from("profiles").select("role").eq("id", user.id).maybeSingle(),
  ]);
  if (!issue) return NextResponse.json({ error: "ISSUE_NOT_FOUND" }, { status: 404 });

  const canPublish = issue.created_by === user.id || isManagementRole(profile?.role as string | undefined);
  if (!canPublish) {
    return NextResponse.json(
      { error: "FORBIDDEN", message: "只有议题发起人、居委会或物业可以公开结案案例" },
      { status: 403 }
    );
  }
  if (issue.current_stage !== "CLOSED" || issue.closure_type !== "closed_with_consensus") {
    return NextResponse.json(
      { error: "PRACTICE_REQUIRES_CONSENSUS", message: "只有「有共识结案」的议题才能进入公开案例库" },
      { status: 409 }
    );
  }
  if (issue.template_type === "quick_poll") {
    return NextResponse.json(
      {
        error: "PRACTICE_TYPE_UNSUPPORTED",
        message: "极简表决没有可复用的协商阶段与谈拢卡结构，暂不支持公开为抄作业案例",
      },
      { status: 409 }
    );
  }

  // 同一议题重复公开时，追加一条最新的脱敏包；案例库按来源议题取最新版本。

  const [{ data: memberRows }, { data: pauseRows }, { data: taskRows }, { data: consensusRow }, { data: stageLogs }, communityId] =
    await Promise.all([
      admin.from("issue_members").select("user_id").eq("issue_id", issueId),
      admin.from("pause_reports").select("trigger_reason").eq("issue_id", issueId),
      admin.from("tasks").select("description").eq("issue_id", issueId),
      admin
        .from("consensus_cards")
        .select("content")
        .eq("issue_id", issueId)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle(),
      admin
        .from("audit_logs")
        .select("metadata, created_at")
        .eq("action", "stage_transition")
        .eq("target_type", "issue")
        .eq("target_id", issueId)
        .order("created_at", { ascending: true }),
      getUserCommunity(admin, user.id),
    ]);

  const metrics = await loadMetrics(admin, issueId, issue.template_type as string, issue.title as string);
  const stageTransitions = (stageLogs ?? [])
    .map((row) => record(row.metadata))
    .map((metadata) => ({ from: String(metadata.from ?? ""), to: String(metadata.to ?? "") }))
    .filter((item) => item.from && item.to);

  const pack = buildPracticePack({
    issue: {
      id: issue.id as string,
      title: issue.title as string,
      description: (issue.description as string | null) ?? null,
      template_type: (issue.template_type as string) ?? "resource_allocation",
      consensus_threshold: Number(issue.consensus_threshold ?? 0.7),
      positioning_round: Number(issue.positioning_round ?? 1),
      created_at: issue.created_at as string,
      closed_at: (issue.closed_at as string | null) ?? null,
    },
    communityName: communityName(communityId),
    metrics,
    pauses: (pauseRows ?? []).map((row) => ({ trigger_reason: (row.trigger_reason as string) ?? "" })),
    tasks: (taskRows ?? []).map((row) => ({ description: (row.description as string) ?? "" })),
    consensus: consensusRow ? { content: record(consensusRow.content) } : null,
    stageTransitions,
    memberCount: (memberRows ?? []).length,
  });

  const validation = validatePracticePack(pack);
  if (!validation.ok) {
    return NextResponse.json(
      { error: "PRACTICE_PACK_INVALID", message: validation.errors.join("；") },
      { status: 422 }
    );
  }

  const { data: inserted, error } = await admin
    .from("audit_logs")
    .insert({
      actor_id: user.id,
      action: PUBLISH_ACTION,
      target_type: "practice",
      target_id: issueId,
      metadata: {
        ...validation.pack,
        community_id: communityId,
        published_by: user.id,
        published_at: new Date().toISOString(),
      },
    })
    .select("id, created_at")
    .single();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  return NextResponse.json(
    {
      practice: {
        ...validation.pack,
        id: inserted.id as string,
        published_at: inserted.created_at as string,
      },
    },
    { status: 201 }
  );
}
