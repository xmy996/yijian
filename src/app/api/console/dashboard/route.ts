import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { isManagementRole } from "@/lib/roles";
import { getUserCommunityAccess } from "@/lib/server/community-store";
import { getCommunityMembership } from "@/lib/server/community-membership";
import { communityName } from "@/lib/community";
import {
  buildingFor,
  buildBroadcastFallback,
  buildBuildingAlerts,
  buildBuildingBoard,
  buildOwnershipMix,
  type BuildingIssueInput,
} from "@/lib/dashboard-visual";
import { getOwnershipMap } from "@/lib/server/ownership-store";
import { getCommunityStats, isExcludedAutoReminder } from "@/lib/server/community-stats";
import { getTodayPatrol } from "@/lib/server/agent-patrol";

const ACTIVE_STAGES = ["DRAFT", "FRAMING", "POSITIONING", "HYBRIDIZING", "CONSOLIDATING", "PAUSED", "PAUSED_REPORT"];

const DASHBOARD_CACHE_TTL_MS = 30_000;
const dashboardCache = new Map<string, { payload: Record<string, unknown>; expiresAt: number }>();

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

export async function GET() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });

  const admin = createAdminClient();
  const [{ data: profile }, access] = await Promise.all([
    admin.from("profiles").select("role").eq("id", user.id).maybeSingle(),
    getUserCommunityAccess(admin, user.id),
  ]);
  // 第七十一阶段：未选小区 / 未通过审批的新用户，大屏给出明确引导而不是空数据或别区数据
  if (!access.communityId) {
    return NextResponse.json(
      { error: "NEEDS_COMMUNITY", message: "请先选择 / 申请加入小区，通过后再查看值班与汇报大屏" },
      { status: 403 }
    );
  }
  const communityId = access.communityId;
  const membership = await getCommunityMembership(admin, user.id, communityId);
  if (membership !== "joined") {
    return NextResponse.json(
      { error: "NOT_JOINED", message: "加入申请通过后才能查看值班与汇报大屏" },
      { status: 403 }
    );
  }
  if (!isManagementRole(profile?.role as string | undefined)) {
    return NextResponse.json({ error: "FORBIDDEN", message: "全息大屏仅对居委会 / 物业开放" }, { status: 403 });
  }

  const cached = dashboardCache.get(communityId);
  if (cached && cached.expiresAt > Date.now()) {
    return NextResponse.json(cached.payload);
  }

  // 主任台读取路径优先读取/触发当天巡检；巡检失败不影响大屏正常打开
  try {
    await getTodayPatrol(admin, communityId);
  } catch (reason) {
    console.error("[patrol] console dashboard patrol failed", reason);
  }

  const [canonical, warmResult] = await Promise.all([
    getCommunityStats(admin, communityId),
    admin
      .from("audit_logs")
      .select("id, metadata, created_at")
      .eq("action", "micro_wish_helped")
      .order("created_at", { ascending: false })
      .limit(200),
  ]);
  const warmRows = warmResult.data;
  const issues = canonical.issues;
  const issueIds = issues.map((row) => row.id);
  const titleOf = new Map(issues.map((row) => [row.id, row.title || "未命名议题"]));

  const { data: messageRows } = issueIds.length
    ? await admin
        .from("room_messages")
        .select("id, issue_id, sender_id, body, message_type, payload, created_at")
        .in("issue_id", issueIds)
        .order("created_at", { ascending: false })
        .limit(1500)
    : { data: [] as Array<Record<string, unknown>> };

  const monthStart = new Date();
  monthStart.setDate(1);
  monthStart.setHours(0, 0, 0, 0);
  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);
  const weekStart = Date.now() - 7 * 86400000;

  const rows = ((messageRows ?? []) as Array<{
    id: string;
    issue_id: string;
    sender_id: string | null;
    body: string | null;
    message_type: string;
    payload: unknown;
    created_at: string;
  }>).filter((row) => !isExcludedAutoReminder(row));

  const monthMessages = rows.filter((row) => new Date(row.created_at).getTime() >= monthStart.getTime());
  const todayMessages = rows.filter((row) => new Date(row.created_at).getTime() >= todayStart.getTime());
  const activeIssues = issues.filter((row) => ACTIVE_STAGES.includes(row.current_stage as string));

  const heat = new Map<string, { messages: number; last_at: string }>();
  for (const row of rows) {
    if (new Date(row.created_at).getTime() < weekStart) continue;
    const current = heat.get(row.issue_id) ?? { messages: 0, last_at: row.created_at };
    current.messages += 1;
    if (row.created_at > current.last_at) current.last_at = row.created_at;
    heat.set(row.issue_id, current);
  }

  // 沙盘棋盘按“所有进行中议题”聚合，避免被热度排序截断而漏掉静默楼栋
  const activeInputs: BuildingIssueInput[] = activeIssues.map((row) => {
    const stats = heat.get(row.id as string) ?? { messages: 0, last_at: row.created_at as string };
    return {
      id: row.id as string,
      title: (row.title as string) ?? "未命名议题",
      stage: (row.current_stage as string) ?? "DRAFT",
      messages: stats.messages,
      hours_silent: Math.max(0, Math.round((Date.now() - new Date(stats.last_at).getTime()) / 3600000)),
    };
  });

  const hotIssues = activeInputs
    .map((issue) => ({
      ...issue,
      heat: issue.messages * 3 + (issue.hours_silent < 24 ? 8 : 0),
      building: buildingFor(issue.id),
    }))
    .filter((issue) => issue.messages > 0 || issue.hours_silent < 72)
    .sort((a, b) => b.heat - a.heat)
    .slice(0, 8);

  const buildings = buildBuildingBoard(activeInputs);
  const alerts = buildBuildingAlerts(activeInputs);

  // 第五十九阶段：本月谁在说话——按楼栋统计业主 / 租户 / 家属参与结构
  const monthSpeakerBuildings = new Map<string, string>();
  for (const row of monthMessages) {
    if (!row.sender_id) continue;
    if (monthSpeakerBuildings.has(row.sender_id)) continue;
    monthSpeakerBuildings.set(row.sender_id, buildingFor(row.issue_id));
  }
  const ownershipPromise = getOwnershipMap(admin, [...monthSpeakerBuildings.keys()]);

  const todayConsensus = issues.filter(
    (row) =>
      row.current_stage === "CLOSED" &&
      row.closure_type === "closed_with_consensus" &&
      row.closed_at &&
      new Date(row.closed_at as string).getTime() >= todayStart.getTime()
  ).length;

  const latestEvents = rows.slice(0, 14).map((row) => ({
    id: row.id,
    issue_id: row.issue_id,
    issue_title: titleOf.get(row.issue_id) ?? "未命名议题",
    body: (row.body ?? "").replace(/\s+/g, " ").slice(0, 60),
    at: row.created_at,
    building: buildingFor(row.issue_id),
    sender_id: row.sender_id,
  }));

  // 英雄榜：本月发言最多 + 在最多议题里第一个开口的人
  const spokeCount = new Map<string, number>();
  const lastWords = new Map<string, { body: string; issue: string }>();
  for (const row of monthMessages) {
    if (!row.sender_id) continue;
    spokeCount.set(row.sender_id, (spokeCount.get(row.sender_id) ?? 0) + 1);
    const payload = record(row.payload);
    if (payload.host_ai === true || payload.author_name === "小议") continue;
    if (row.body?.trim() && !lastWords.has(row.sender_id)) {
      lastWords.set(row.sender_id, { body: row.body.trim().slice(0, 42), issue: titleOf.get(row.issue_id) ?? "社区议题" });
    }
  }
  const firstSpeaker = new Map<string, number>();
  const seenIssue = new Set<string>();
  for (const row of [...monthMessages].reverse()) {
    if (seenIssue.has(row.issue_id) || !row.sender_id) continue;
    const payload = record(row.payload);
    if (payload.host_ai === true) continue;
    seenIssue.add(row.issue_id);
    firstSpeaker.set(row.sender_id, (firstSpeaker.get(row.sender_id) ?? 0) + 1);
  }

  const heroIds = [
    ...new Set([
      ...[...spokeCount.entries()].sort((a, b) => b[1] - a[1]).slice(0, 2).map(([id]) => id),
      ...[...firstSpeaker.entries()].sort((a, b) => b[1] - a[1]).slice(0, 2).map(([id]) => id),
    ]),
  ];
  const [ownershipMap, heroProfilesResult] = await Promise.all([
    ownershipPromise,
    heroIds.length
      ? admin.from("profiles").select("id, display_name, role").in("id", heroIds)
      : Promise.resolve({ data: [] as Array<{ id: string; display_name: string | null; role: string | null }> }),
  ]);
  const ownershipMix = buildOwnershipMix(
    [...monthSpeakerBuildings.entries()].map(([senderId, building]) => ({
      building,
      ownership: ownershipMap.get(senderId) ?? "owner",
    }))
  );
  const buildingsWithMix = buildings.map((tile) => ({
    ...tile,
    ownership:
      ownershipMix[tile.label] ??
      { owners: 0, tenants: 0, family: 0, total: 0, tenant_share: 0, warning: false },
  }));
  const heroProfiles = heroProfilesResult.data;
  const nameOf = new Map((heroProfiles ?? []).map((row) => [row.id as string, (row.display_name as string) ?? "热心居民"]));

  const heroes = heroIds
    .map((id) => {
      const words = lastWords.get(id);
      const spoke = spokeCount.get(id) ?? 0;
      const broke = firstSpeaker.get(id) ?? 0;
      const isIcebreaker = broke >= Math.max(1, Math.min(2, spoke));
      return {
        id,
        name: nameOf.get(id) ?? "热心居民",
        role_label: isIcebreaker ? "最佳破冰先锋" : "本月最热心邻居",
        stat_value: isIcebreaker ? broke : spoke,
        stat_label: isIcebreaker ? "次第一个开口" : "条本月发言",
        deed: words ? `在《${words.issue}》里说：“${words.body}”` : "这个月，他一直在议事厅里。",
        score: spoke + broke * 2,
        avatar_seed: id,
      };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, 4);

  // 暖邻瞬间：搭把手记录（微心愿完成后写入 audit_logs，已与 canonical 并行查询）
  const cleanWarmMomentName = (value: unknown) =>
    String(value ?? "")
      .replace(/测试居民一/g, "王主任")
      .replace(/测试居民二/g, "李阿姨")
      .replace(/微信测试大爷/g, "孙大爷");
  const warmMoments = (warmRows ?? [])
    .map((row) => {
      const metadata = record(row.metadata);
      if (metadata.community_id !== communityId) return null;
      return {
        id: row.id as string,
        title: typeof metadata.post_title === "string" ? metadata.post_title : "邻里搭把手",
        author_name: cleanWarmMomentName(metadata.author_name) || "一位邻居",
        helper_name: cleanWarmMomentName(metadata.helper_name) || "一位邻居",
        at: row.created_at as string,
      };
    })
    .filter((item): item is NonNullable<typeof item> => Boolean(item))
    .slice(0, 8);
  const todayWarm = warmMoments.filter((item) => new Date(item.at).getTime() >= todayStart.getTime()).length;

  const broadcastSeed = buildBroadcastFallback({
    communityName: communityName(communityId),
    activeIssues: activeIssues.length,
    todayMeetings: new Set(todayMessages.map((row) => row.issue_id)).size,
    todayMessages: todayMessages.length,
    todayConsensus,
    warmMoments: todayWarm,
    silentIssues: hotIssues.filter((issue) => issue.hours_silent >= 72).length,
  });

  const payload = {
    community_name: communityName(communityId),
    // 第七十阶段：空社区标记——新建小区无任何本社区议题时，大屏明确显示空社区状态
    empty: issues.length === 0,
    generated_at: new Date().toISOString(),
    scope_label: canonical.scope_label,
    stats: {
      total_issues: canonical.total_issues,
      active_issues: canonical.active_issues,
      closed_total: canonical.closed_total,
      closed_with_consensus: canonical.closed_with_consensus,
      total_messages: canonical.total_messages,
      month_messages: monthMessages.length,
      today_messages: todayMessages.length,
      month_closed: canonical.closed_total,
      month_consensus: canonical.closed_with_consensus,
      consensus_rate: canonical.consensus_rate,
      silent_issues: hotIssues.filter((issue) => issue.hours_silent >= 72).length,
      warm_moments: warmMoments.length,
    },
    hot_issues: hotIssues,
    buildings: buildingsWithMix,
    alerts,
    latest_events: latestEvents,
    heroes,
    warm_moments: warmMoments,
    broadcast_seed: broadcastSeed,
    quote:
      canonical.closed_total === 0
        ? "还没有结案的议题。慢一点没关系，只要还有人愿意坐下来谈。"
        : (canonical.consensus_rate ?? 0) >= 0.7
          ? `累计 ${canonical.closed_total} 件事里谈成了 ${canonical.closed_with_consensus} 件。不是每次都顺利，但每次都有人愿意把话说完。`
          : `累计 ${canonical.closed_total} 件事里谈成了 ${canonical.closed_with_consensus} 件。没谈拢的那些，也已经留下了分歧报告——它们不是失败，是下一次的起点。`,
  };
  dashboardCache.set(communityId, { payload, expiresAt: Date.now() + DASHBOARD_CACHE_TTL_MS });
  return NextResponse.json(payload);
}
