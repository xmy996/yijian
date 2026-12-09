import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { communityName } from "@/lib/community";
import { getIssueCommunityMap, getUserCommunity, resolveIssueCommunity } from "@/lib/server/community-store";
import type { EffectivenessData, ParticipantStat, TimelineItem, TimelineTag } from "@/lib/effectiveness";
import { analyzeCommunitySentiment, type SentimentMessage } from "@/lib/sentiment";
import { buildUndercurrentRadar } from "@/lib/undercurrent";

function timelineTagFor(stage: string, closure: string | null): TimelineTag {
  if (stage === "PAUSED_REPORT") return "paused";
  if (closure === "closed_with_consensus") return "consensus";
  if (closure === "closed_without_consensus") return "failed";
  return "closed";
}

function cycleDays(createdAt: string, closedAt: string | null): number | null {
  if (!closedAt) return null;
  const start = new Date(createdAt).getTime();
  const end = new Date(closedAt).getTime();
  if (Number.isNaN(start) || Number.isNaN(end) || end < start) return null;
  return Math.max(1, Math.round((end - start) / 86400000));
}

export async function GET() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });

  const admin = createAdminClient();
  const { data: profile, error: profileError } = await admin
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .maybeSingle();
  if (profileError) return NextResponse.json({ error: profileError.message }, { status: 500 });
  if (!profile || !["facilitator", "admin"].includes(profile.role)) {
    return NextResponse.json({ error: "FORBIDDEN", message: "仅主持人或管理员可以查看治理成效" }, { status: 403 });
  }

  const communityId = await getUserCommunity(admin, user.id);

  const { data: issueRows, error: issueError } = await admin
    .from("issues")
    .select("id, title, description, template_type, current_stage, closure_type, closed_at, created_at, updated_at")
    .order("updated_at", { ascending: false });
  if (issueError) return NextResponse.json({ error: issueError.message }, { status: 500 });

  const allIssueRows = issueRows ?? [];
  const issueCommunityMap = await getIssueCommunityMap(
    admin,
    allIssueRows.map((row) => row.id as string)
  );
  const communityIssues = allIssueRows.filter(
    (issue) => resolveIssueCommunity(issue.id as string, issueCommunityMap) === communityId
  );
  const issueIds = communityIssues.map((issue) => issue.id as string);

  // 指标
  const closed = communityIssues.filter((issue) => issue.current_stage === "CLOSED");
  const withConsensus = closed.filter((issue) => issue.closure_type === "closed_with_consensus");
  const withoutConsensus = closed.filter((issue) => issue.closure_type === "closed_without_consensus");
  const cycleValues = closed
    .map((issue) => cycleDays(issue.created_at as string, issue.closed_at as string | null))
    .filter((value): value is number => value != null);

  const metrics = {
    total_issues: communityIssues.length,
    active_issues: communityIssues.filter((issue) => issue.current_stage !== "CLOSED").length,
    closed_total: closed.length,
    closed_with_consensus: withConsensus.length,
    closed_without_consensus: withoutConsensus.length,
    consensus_rate: closed.length > 0 ? withConsensus.length / closed.length : null,
    avg_cycle_days: cycleValues.length > 0 ? Math.round(cycleValues.reduce((a, b) => a + b, 0) / cycleValues.length) : null,
  };

  // 参与度
  let memberRows: Array<{ issue_id: string; user_id: string; stakeholder_type: string }> = [];
  let cardRows: Array<{ user_id: string }> = [];
  let messageRows: Array<{
    issue_id: string;
    sender_id: string | null;
    payload: unknown;
    created_at: string;
  }> = [];

  if (issueIds.length > 0) {
    const [membersResult, cardsResult, messagesResult] = await Promise.all([
      admin.from("issue_members").select("issue_id, user_id, stakeholder_type").in("issue_id", issueIds),
      admin.from("position_cards").select("user_id").eq("status", "published").in("issue_id", issueIds),
      admin
        .from("room_messages")
        .select("issue_id, sender_id, payload, created_at")
        .in("issue_id", issueIds)
        .contains("payload", { kind: "quick_stance" }),
    ]);
    const queryError = membersResult.error ?? cardsResult.error ?? messagesResult.error;
    if (queryError) return NextResponse.json({ error: queryError.message }, { status: 500 });
    memberRows = (membersResult.data ?? []) as Array<{
      issue_id: string;
      user_id: string;
      stakeholder_type: string;
    }>;
    cardRows = (cardsResult.data ?? []) as Array<{ user_id: string }>;
    messageRows = (messagesResult.data ?? []) as Array<{
      issue_id: string;
      sender_id: string | null;
      payload: unknown;
      created_at: string;
    }>;
  }

  const memberIds = new Set(memberRows.map((row) => row.user_id));
  const cardCount = new Map<string, number>();
  for (const row of cardRows) cardCount.set(row.user_id, (cardCount.get(row.user_id) ?? 0) + 1);
  const stanceCount = new Map<string, number>();
  for (const row of messageRows) {
    if (!row.sender_id) continue;
    stanceCount.set(row.sender_id, (stanceCount.get(row.sender_id) ?? 0) + 1);
  }

  const allUserIds = new Set<string>();
  for (const id of memberIds) allUserIds.add(id);
  for (const id of cardCount.keys()) allUserIds.add(id);
  for (const id of stanceCount.keys()) allUserIds.add(id);

  const nameMap = new Map<string, string>();
  if (allUserIds.size > 0) {
    const { data: profiles } = await admin
      .from("profiles")
      .select("id, display_name")
      .in("id", Array.from(allUserIds));
    for (const profile of profiles ?? []) {
      nameMap.set(profile.id as string, (profile.display_name as string) ?? "匿名居民");
    }
  }

  const toStat = (userId: string): ParticipantStat => ({
    user_id: userId,
    display_name: nameMap.get(userId) ?? "匿名居民",
    card_count: cardCount.get(userId) ?? 0,
    stance_count: stanceCount.get(userId) ?? 0,
  });

  const deepSpeakers = Array.from(cardCount.keys())
    .map(toStat)
    .sort((a, b) => b.card_count - a.card_count || b.stance_count - a.stance_count);
  const leaders = deepSpeakers.filter((stat) => stat.stance_count > 0);
  const quickOnly = Array.from(stanceCount.keys())
    .filter((id) => !cardCount.has(id))
    .map(toStat)
    .sort((a, b) => b.stance_count - a.stance_count);
  const silentCount = Array.from(memberIds).filter(
    (id) => !cardCount.has(id) && !stanceCount.has(id)
  ).length;

  // 社区健康度：统计真实发言里的妥协词与极端词（排除小议主持消息）
  let sentimentMessages: SentimentMessage[] = [];
  if (issueIds.length > 0) {
    const { data: bodyRows } = await admin
      .from("room_messages")
      .select("issue_id, body, created_at, payload")
      .in("issue_id", issueIds)
      .order("created_at", { ascending: false })
      .limit(2000);
    sentimentMessages = (bodyRows ?? [])
      .filter((row) => {
        const payload = (row.payload ?? {}) as Record<string, unknown>;
        return payload.author_name !== "小议" && payload.host_ai !== true;
      })
      .map((row) => ({
        issue_id: row.issue_id as string,
        body: (row.body as string | null) ?? null,
        created_at: row.created_at as string,
      }));
  }
  const sentiment = analyzeCommunitySentiment(sentimentMessages, issueIds);
  const titleById = new Map(communityIssues.map((issue) => [issue.id as string, issue.title as string]));
  sentiment.issues = sentiment.issues.map((item) => ({
    ...item,
    issue_title: titleById.get(item.issue_id) ?? "议题",
  }));

  // 时间线：已结案 + 休会搁置
  const timeline: TimelineItem[] = communityIssues
    .filter((issue) => issue.current_stage === "CLOSED" || issue.current_stage === "PAUSED_REPORT")
    .slice()
    .sort((a, b) => {
      const at = (a.closed_at as string | null) ?? (a.updated_at as string);
      const bt = (b.closed_at as string | null) ?? (b.updated_at as string);
      return bt.localeCompare(at);
    })
    .map((issue) => ({
      id: issue.id as string,
      title: issue.title as string,
      current_stage: issue.current_stage as string,
      closure_type: (issue.closure_type as string | null) ?? null,
      closed_at: (issue.closed_at as string | null) ?? null,
      created_at: issue.created_at as string,
      updated_at: issue.updated_at as string,
      cycle_days: cycleDays(issue.created_at as string, issue.closed_at as string | null),
      tag: timelineTagFor(issue.current_stage as string, issue.closure_type as string | null),
    }));

  // 社区暗流雷达：弃权用每位成员最后一次快速表态；通知指标只看近 14 天关键事件。
  let undercurrent: EffectivenessData["undercurrent"] = [];
  if (issueIds.length > 0) {
    const since = new Date(Date.now() - 14 * 86400000).toISOString();
    const { data: recentRows, error: recentError } = await admin
      .from("room_messages")
      .select("id, issue_id, sender_id, payload, message_type, created_at")
      .in("issue_id", issueIds)
      .gte("created_at", since)
      .order("created_at", { ascending: true })
      .limit(5000);
    if (recentError) return NextResponse.json({ error: recentError.message }, { status: 500 });

    const notificationKinds = new Set(["proposal_bundle", "pause_report", "poll_definition", "announcement", "nudge"]);
    const notifications: Array<{ id: string; issue_id: string; recipient_id: string; created_at: string }> = [];
    for (const row of recentRows ?? []) {
      const payload = (row.payload ?? {}) as Record<string, unknown>;
      if (!notificationKinds.has(String(payload.kind ?? ""))) continue;
      for (const member of memberRows) {
        if (member.issue_id !== row.issue_id || member.user_id === row.sender_id) continue;
        notifications.push({
          id: `msg:${row.id}`,
          issue_id: row.issue_id as string,
          recipient_id: member.user_id,
          created_at: row.created_at as string,
        });
      }
    }

    const actorIds = [...new Set(memberRows.map((row) => row.user_id))];
    const { data: readRows, error: readError } = actorIds.length
      ? await admin
          .from("audit_logs")
          .select("actor_id, metadata")
          .eq("action", "notification_read")
          .in("actor_id", actorIds)
          .order("created_at", { ascending: false })
          .limit(10000)
      : { data: [], error: null };
    if (readError) return NextResponse.json({ error: readError.message }, { status: 500 });

    undercurrent = buildUndercurrentRadar({
      issues: communityIssues.map((issue) => ({
        id: issue.id as string,
        title: issue.title as string,
        current_stage: issue.current_stage as string,
        closure_type: (issue.closure_type as string | null) ?? null,
      })),
      members: memberRows.map((row) => ({
        issue_id: row.issue_id,
        user_id: row.user_id,
        display_name: nameMap.get(row.user_id) ?? "匿名居民",
        stakeholder_type: row.stakeholder_type,
      })),
      stances: messageRows.map((row) => {
        const payload = (row.payload ?? {}) as Record<string, unknown>;
        return {
          issue_id: row.issue_id,
          user_id:
            (typeof payload.on_behalf_of_id === "string" ? payload.on_behalf_of_id : null) ??
            (row.sender_id as string),
          stance: String(payload.stance ?? ""),
          created_at: row.created_at,
        };
      }).filter((row) => Boolean(row.user_id)),
      notifications,
      reads: (readRows ?? []).map((row) => ({
        recipient_id: row.actor_id as string,
        notification_id: String(((row.metadata ?? {}) as Record<string, unknown>).notification_id ?? ""),
      })).filter((row) => Boolean(row.notification_id)),
      responses: (recentRows ?? [])
        .filter((row) => {
          const payload = (row.payload ?? {}) as Record<string, unknown>;
          return Boolean(row.sender_id) && row.message_type !== "system" && payload.host_ai !== true;
        })
        .map((row) => ({
          issue_id: row.issue_id as string,
          user_id: row.sender_id as string,
          created_at: row.created_at as string,
        })),
    });
  }

  const data: EffectivenessData = {
    community_id: communityId,
    community_name: communityName(communityId),
    generated_at: new Date().toISOString(),
    metrics,
    participation: {
      total_members: memberIds.size,
      deep_speakers: deepSpeakers,
      leaders,
      quick_only: quickOnly,
      silent_count: silentCount,
    },
    timeline,
    sentiment,
    undercurrent,
  };

  return NextResponse.json(data);
}
