import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { isManagementRole } from "@/lib/roles";
import { getUserCommunity, getIssueCommunityMap, resolveIssueCommunity } from "@/lib/server/community-store";
import { communityName } from "@/lib/community";
import { detectCrossCommunityRequest, routeMasterIntent } from "@/lib/intent-router";
import { sourceLabel } from "@/lib/agent-source";
import { loadCareRadar } from "@/lib/server/care-radar";
import {
  buildProactiveCards,
  buildReply,
  greeting,
  parseIntent,
  type GovernanceBriefing,
} from "@/lib/governance-command";

const ACTIVE_STAGES = ["DRAFT", "FRAMING", "POSITIONING", "HYBRIDIZING", "CONSOLIDATING", "PAUSED", "PAUSED_REPORT"];

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

async function loadBriefing(admin: ReturnType<typeof createAdminClient>, communityId: string): Promise<GovernanceBriefing> {
  const { data: issueRows } = await admin
    .from("issues")
    .select("id, title, current_stage, created_at, closed_at, closure_type")
    .order("created_at", { ascending: false })
    .limit(600);
  const map = await getIssueCommunityMap(admin, (issueRows ?? []).map((row) => row.id as string));
  const issues = (issueRows ?? []).filter(
    (row) => resolveIssueCommunity(row.id as string, map) === communityId
  );
  const issueIds = issues.map((row) => row.id as string);

  const monthStart = new Date();
  monthStart.setDate(1);
  monthStart.setHours(0, 0, 0, 0);

  const [{ data: messageRows }, { count: pendingKb }, { data: consensusRows }, { data: pointLogs }, { count: pendingTasks }] =
    await Promise.all([
      issueIds.length > 0
        ? admin
            .from("room_messages")
            .select("issue_id, created_at")
            .in("issue_id", issueIds)
            .order("created_at", { ascending: false })
            .limit(3000)
        : Promise.resolve({ data: [] as Array<{ issue_id: string; created_at: string }> }),
      admin
        .from("kb_entries")
        .select("id", { count: "exact", head: true })
        .eq("approved", false)
        .eq("community_id", communityId),
      issueIds.length > 0
        ? admin.from("consensus_cards").select("issue_id, status").in("issue_id", issueIds).eq("status", "draft")
        : Promise.resolve({ data: [] as Array<{ issue_id: string; status: string }> }),
      admin
        .from("audit_logs")
        .select("action, metadata, created_at")
        .in("action", [
          "points_redemption_created",
          "points_redemption_verified",
          "points_redemption_cancelled",
        ])
        .order("created_at", { ascending: true })
        .limit(1200),
      issueIds.length > 0
        ? admin
            .from("tasks")
            .select("id", { count: "exact", head: true })
            .in("issue_id", issueIds)
            .neq("status", "done")
        : Promise.resolve({ count: 0 }),
    ]);

  const lastMessageAt = new Map<string, string>();
  for (const row of messageRows ?? []) {
    if (!lastMessageAt.has(row.issue_id as string)) lastMessageAt.set(row.issue_id as string, row.created_at as string);
  }

  const now = Date.now();
  const dying = issues
    .filter((row) => ACTIVE_STAGES.includes(row.current_stage as string))
    .map((row) => {
      const last = lastMessageAt.get(row.id as string) ?? (row.created_at as string);
      const hours = Math.max(0, Math.round((now - new Date(last).getTime()) / 3600000));
      return { id: row.id as string, title: (row.title as string) ?? "未命名议题", hours };
    })
    .filter((issue) => issue.hours >= 72)
    .sort((a, b) => b.hours - a.hours)
    .slice(0, 8);

  // 以核销码为键重算每笔兑换的当前状态，避免把已核销的仍然算作待办
  const redemptionState = new Map<string, "pending" | "verified" | "cancelled">();
  for (const row of pointLogs ?? []) {
    const metadata = record(row.metadata);
    if (metadata.community_id !== communityId) continue;
    const code = typeof metadata.code === "string" ? metadata.code : "";
    if (!code) continue;
    if (row.action === "points_redemption_created") {
      redemptionState.set(code, "pending");
    } else if (redemptionState.has(code)) {
      redemptionState.set(code, row.action === "points_redemption_verified" ? "verified" : "cancelled");
    }
  }
  const pendingRedemptions = Array.from(redemptionState.values()).filter((state) => state === "pending").length;

  const closedIssues = issues.filter((row) => row.current_stage === "CLOSED");
  const monthClosed = closedIssues.filter(
    (row) => row.closed_at && new Date(row.closed_at as string).getTime() >= monthStart.getTime()
  );
  const monthConsensus = monthClosed.filter((row) => row.closure_type === "closed_with_consensus").length;
  const monthRate = monthClosed.length > 0 ? Math.round((monthConsensus / monthClosed.length) * 100) : 0;
  const monthMessages = (messageRows ?? []).filter(
    (row) => new Date(row.created_at as string).getTime() >= monthStart.getTime()
  ).length;

  const radar = await loadCareRadar(admin, communityId);

  return {
    community_name: communityName(communityId),
    active_issues: issues.filter((row) => ACTIVE_STAGES.includes(row.current_stage as string)).length,
    dying_issues: dying,
    pending_kb: pendingKb ?? 0,
    pending_redemptions: pendingRedemptions,
    pending_reviews: (consensusRows ?? []).length,
    care_count: radar.summary.total,
    closed_consensus: closedIssues.filter((row) => row.closure_type === "closed_with_consensus").length,
    closed_total: closedIssues.length,
    month_consensus_rate: monthRate,
    month_messages: monthMessages,
    pending_tasks: pendingTasks ?? 0,
  };
}

async function requireManager() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 }) } as const;
  const admin = createAdminClient();
  const [{ data: profile }, communityId] = await Promise.all([
    admin.from("profiles").select("role, display_name").eq("id", user.id).maybeSingle(),
    getUserCommunity(admin, user.id),
  ]);
  if (!isManagementRole(profile?.role as string | undefined)) {
    return {
      error: NextResponse.json(
        { error: "FORBIDDEN", message: "只有居委会 / 物业可以使用主任助手" },
        { status: 403 }
      ),
    } as const;
  }
  return {
    admin,
    communityId,
    displayName: (profile?.display_name as string) ?? "主任",
  } as const;
}

export async function GET() {
  const context = await requireManager();
  if ("error" in context) return context.error;
  const briefing = await loadBriefing(context.admin, context.communityId);
  return NextResponse.json({
    briefing,
    greeting: greeting(briefing),
    cards: buildProactiveCards(briefing),
    suggestions: [
      "今天有什么要我处理的？",
      "哪些议题快沉了？",
      "帮我准备交接报告",
      "这个月共识率怎么样？",
    ],
    display_name: context.displayName,
  });
}

export async function POST(request: Request) {
  const context = await requireManager();
  if ("error" in context) return context.error;

  let body: { message?: unknown } = {};
  try {
    body = (await request.json()) as { message?: unknown };
  } catch {
    return NextResponse.json({ error: "INVALID_JSON" }, { status: 400 });
  }
  const message = typeof body.message === "string" ? body.message.slice(0, 200) : "";
  const briefing = await loadBriefing(context.admin, context.communityId);

  if (!message.trim()) {
    return NextResponse.json({
      reply: { text: greeting(briefing), cards: buildProactiveCards(briefing).slice(0, 3), suggestions: [] },
      intent: "help",
      briefing,
    });
  }

  const master = routeMasterIntent({ text: message, side: "management" });
  const currentName = communityName(context.communityId);
  const cross = detectCrossCommunityRequest(message, context.communityId, currentName);
  if (cross) {
    return NextResponse.json(
      {
        error: "CROSS_COMMUNITY",
        message: `不能跨小区查看或操作「${cross.communityName}」，请先切换到当前小区（${currentName}）。`,
        routing: {
          intent: "cross_community_rejected",
          intent_label: "跨社区拒绝",
          community_id: context.communityId,
          community_name: currentName,
          context: "主任台",
          source: "rule",
          source_label: sourceLabel("template", "template"),
        },
      },
      { status: 403 }
    );
  }
  const intent = parseIntent(message);
  const reply = buildReply(intent, briefing);
  return NextResponse.json({
    reply,
    intent,
    briefing,
    routing: {
      intent: master.intent,
      intent_label: master.label,
      agent: master.agent,
      scene: master.scene,
      community_id: context.communityId,
      community_name: currentName,
      context: "主任台",
      source: "rule",
      source_type: "template",
      source_label: sourceLabel("template", "template"),
      requires_confirmation: master.requires_confirmation,
    },
  });
}
