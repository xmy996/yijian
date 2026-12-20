import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { communityName } from "@/lib/community";
import {
  getIssueCommunityMap,
  getUserCommunityAccess,
  resolveIssueCommunity,
} from "@/lib/server/community-store";
import { fallbackCommunityMemory } from "@/lib/community-memory";
import { buildHeroMoments, isPublicResidentMessage } from "@/lib/community-heroes";

/** “我们的社区”：把本社区结案议题、参与达人和大事记聚合成一面文化墙。 */
export async function GET() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });

  const admin = createAdminClient();
  const access = await getUserCommunityAccess(admin, user.id);
  // 第七十一阶段：未选小区的新用户不展示默认演示社区的速览/达人/大事记
  if (!access.communityId) {
    return NextResponse.json({
      community: { id: null, name: "尚未选择小区", needs_community: true },
      needs_community: true,
      board: {
        week_start: "",
        week_end: "",
        generated_at: new Date().toISOString(),
        active_issues: [],
        agreements: [],
        tasks: [],
      },
      stats: { total: 0, resolved: 0, active: 0, participants: 0, consensus_rate: null },
      heroes: [],
      memories: [],
    });
  }
  const communityId = access.communityId;
  const { data: issueRows } = await admin
    .from("issues")
    .select("id, title, current_stage, created_at, updated_at")
    .order("created_at", { ascending: false })
    .limit(500);
  const issueIds = (issueRows ?? []).map((row) => row.id as string);
  const map = await getIssueCommunityMap(admin, issueIds);
  const issues = (issueRows ?? []).filter(
    (row) => resolveIssueCommunity(row.id as string, map) === communityId
  );
  const scopedIds = issues.map((row) => row.id as string);
  const closed = issues.filter((row) => row.current_stage === "CLOSED");

  const [{ data: messages }, { data: cards }, { data: consensusRows }, { data: taskRows }, { data: bundleRows }] = scopedIds.length
    ? await Promise.all([
        admin
          .from("room_messages")
          .select("id, issue_id, sender_id, body, payload, message_type, created_at")
          .in("issue_id", scopedIds)
          .order("created_at", { ascending: false })
          .limit(2000),
        admin
          .from("position_cards")
          .select("id, issue_id, user_id, position, reasons, acceptable_boundaries, created_at")
          .in("issue_id", scopedIds)
          .eq("status", "published"),
        admin
          .from("consensus_cards")
          .select("issue_id, content, status, confirmed_at, created_at")
          .in("issue_id", scopedIds)
          .order("created_at", { ascending: false }),
        admin
          .from("tasks")
          .select("id, issue_id, description, assignee_type, due_date, status, created_at")
          .in("issue_id", scopedIds)
          .order("created_at", { ascending: false })
          .limit(100),
        admin
          .from("proposal_bundles")
          .select("id, issue_id, bundle_label, satisfies, created_at")
          .in("issue_id", scopedIds)
          .order("created_at", { ascending: false })
          .limit(300),
      ])
    : [{ data: [] }, { data: [] }, { data: [] }, { data: [] }, { data: [] }];

  const issueById = new Map(issues.map((issue) => [issue.id as string, issue]));
  const publicMessages = (messages ?? []).filter(isPublicResidentMessage);
  const scores = new Map<string, number>();
  for (const message of publicMessages) {
    const sender = message.sender_id as string;
    scores.set(sender, (scores.get(sender) ?? 0) + 1);
  }
  for (const card of cards ?? []) {
    const owner = card.user_id as string | null;
    if (owner) scores.set(owner, (scores.get(owner) ?? 0) + 5);
  }
  const topIds = [...scores.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([id]) => id);
  const { data: profiles } = topIds.length
    ? await admin.from("profiles").select("id, display_name").in("id", topIds)
    : { data: [] };

  const bundleIds = (bundleRows ?? []).map((row) => row.id as string);
  const { data: thresholdRows } = bundleIds.length
    ? await admin
        .from("audit_logs")
        .select("target_id, metadata")
        .eq("action", "consensus_threshold_checked")
        .eq("target_type", "proposal_bundle")
        .in("target_id", bundleIds)
        .limit(1000)
    : { data: [] };
  const adoptedBundleIds = (thresholdRows ?? [])
    .filter((row) => ((row.metadata ?? {}) as Record<string, unknown>).applied === true)
    .map((row) => row.target_id as string);
  const heroMessages = publicMessages.map((row) => ({
    ...row,
    issue_title: String(issueById.get(row.issue_id as string)?.title ?? "社区议题"),
  }));
  const heroCards = (cards ?? []).map((row) => ({
    ...row,
    issue_title: String(issueById.get(row.issue_id as string)?.title ?? "社区议题"),
  }));
  const heroBundles = (bundleRows ?? []).map((row) => ({
    ...row,
    issue_title: String(issueById.get(row.issue_id as string)?.title ?? "社区议题"),
  }));
  const heroes = topIds.map((id) => ({
    id,
    display_name: (profiles ?? []).find((row) => row.id === id)?.display_name ?? "热心居民",
    score: scores.get(id) ?? 0,
    messages: publicMessages.filter((row) => row.sender_id === id).length,
    proposals: (cards ?? []).filter((row) => row.user_id === id).length,
    ...buildHeroMoments({
      userId: id,
      messages: heroMessages,
      cards: heroCards,
      bundles: heroBundles,
      adoptedBundleIds,
    }),
  }));

  const memoryByIssue = new Map<string, { title: string; poem: string; closing: string }>();
  for (const message of messages ?? []) {
    const payload = (message.payload ?? {}) as Record<string, unknown>;
    if (payload.kind !== "community_memory") continue;
    const issueId = message.issue_id as string;
    if (memoryByIssue.has(issueId)) continue;
    memoryByIssue.set(issueId, {
      title: String(payload.title ?? "社区大事记"),
      poem: String(payload.poem ?? message.body ?? ""),
      closing: String(payload.closing ?? ""),
    });
  }

  const memories = closed.slice(0, 6).map((issue) => {
    const existing = memoryByIssue.get(issue.id as string);
    if (existing) return { issue_id: issue.id, issue_title: issue.title, ...existing };
    const days = Math.max(
      1,
      Math.ceil(
        (new Date(issue.updated_at as string).getTime() - new Date(issue.created_at as string).getTime()) / 86400000
      )
    );
    const fallback = fallbackCommunityMemory({
      title: (issue.title as string) ?? "社区议事",
      days,
      hasConsensus: (consensusRows ?? []).some((row) => row.issue_id === issue.id && row.status === "confirmed"),
    });
    return { issue_id: issue.id, issue_title: issue.title, ...fallback };
  });

  const confirmed = (consensusRows ?? []).filter((row) => row.status === "confirmed").length;

  // 公告栏以自然周（周一至周日、北京时间）组织；进行中的事项即使本周未发言也保留，避免“沉默即消失”。
  const chinaNow = new Date(Date.now() + 8 * 60 * 60 * 1000);
  const weekday = chinaNow.getUTCDay();
  const monday = new Date(chinaNow);
  monday.setUTCDate(chinaNow.getUTCDate() - (weekday === 0 ? 6 : weekday - 1));
  const sunday = new Date(monday);
  sunday.setUTCDate(monday.getUTCDate() + 6);
  const weekStart = monday.toISOString().slice(0, 10);
  const weekEnd = sunday.toISOString().slice(0, 10);
  const weekStartAt = new Date(`${weekStart}T00:00:00+08:00`).getTime();
  const latestMessageByIssue = new Map<string, NonNullable<typeof messages>[number]>();
  for (const message of messages ?? []) {
    const issueId = message.issue_id as string;
    if (!latestMessageByIssue.has(issueId)) latestMessageByIssue.set(issueId, message);
  }

  const activeIssues = issues
    .filter((issue) => issue.current_stage !== "CLOSED")
    .sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at)))
    .slice(0, 10)
    .map((issue) => {
      const latest = latestMessageByIssue.get(issue.id as string);
      const payload = (latest?.payload ?? {}) as Record<string, unknown>;
      return {
        id: issue.id,
        title: issue.title,
        stage: issue.current_stage,
        updated_at: latest?.created_at ?? issue.updated_at,
        latest_progress: String(latest?.body ?? payload.host_note ?? payload.title ?? "议题已建立，等待居民补充事实"),
      };
    });

  const agreements = (consensusRows ?? [])
    .filter(
      (row) =>
        row.status === "confirmed" &&
        typeof row.confirmed_at === "string" &&
        new Date(row.confirmed_at).getTime() >= weekStartAt
    )
    .slice(0, 8)
    .map((row) => {
      const content = (row.content ?? {}) as { consensus_items?: unknown };
      return {
        issue_id: row.issue_id,
        issue_title: issueById.get(row.issue_id as string)?.title ?? "社区议题",
        confirmed_at: row.confirmed_at,
        items: Array.isArray(content.consensus_items)
          ? content.consensus_items.filter((item): item is string => typeof item === "string")
          : [],
      };
    });

  const boardTasks = (taskRows ?? [])
    .filter(
      (task) =>
        (task.status !== "done" && task.status !== "cancelled") ||
        new Date(task.created_at as string).getTime() >= weekStartAt
    )
    .slice(0, 10)
    .map((task) => ({
      id: task.id,
      issue_id: task.issue_id,
      issue_title: issueById.get(task.issue_id as string)?.title ?? "社区议题",
      description: task.description,
      assignee_type: task.assignee_type,
      due_date: task.due_date,
      status: task.status,
    }));

  return NextResponse.json({
    community: { id: communityId, name: communityName(communityId) },
    board: {
      week_start: weekStart,
      week_end: weekEnd,
      generated_at: new Date().toISOString(),
      active_issues: activeIssues,
      agreements,
      tasks: boardTasks,
    },
    stats: {
      total: issues.length,
      resolved: closed.length,
      active: issues.length - closed.length,
      participants: scores.size,
      consensus_rate: closed.length > 0 ? Math.round((confirmed / closed.length) * 100) : null,
    },
    heroes,
    memories,
  });
}
