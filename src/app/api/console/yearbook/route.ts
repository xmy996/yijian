import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { isManagementRole } from "@/lib/roles";
import { getUserCommunity, getIssueCommunityMap, resolveIssueCommunity } from "@/lib/server/community-store";
import { communityName } from "@/lib/community";

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function minorityOf(content: unknown): Array<{ opinion: string; held_by: string; reason_not_adopted: string }> {
  const value = record(content);
  const rows = Array.isArray(value.minority_opinions) ? value.minority_opinions : [];
  return rows
    .map((row) => {
      const item = record(row);
      return {
        opinion: typeof item.opinion === "string" ? item.opinion : "",
        held_by: typeof item.held_by === "string" ? item.held_by : "一位邻居",
        reason_not_adopted:
          typeof item.reason_not_adopted === "string" ? item.reason_not_adopted : "作为未采纳意见完整保留",
      };
    })
    .filter((item) => item.opinion);
}

export async function GET(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });

  const admin = createAdminClient();
  const [{ data: profile }, communityId] = await Promise.all([
    admin.from("profiles").select("role").eq("id", user.id).maybeSingle(),
    getUserCommunity(admin, user.id),
  ]);
  if (!isManagementRole(profile?.role as string | undefined)) {
    return NextResponse.json({ error: "FORBIDDEN", message: "年度微年鉴仅对居委会 / 物业开放" }, { status: 403 });
  }

  const url = new URL(request.url);
  const now = new Date();
  const year = Number(url.searchParams.get("year")) || now.getFullYear();
  const yearStart = new Date(year, 0, 1);
  const yearEnd = new Date(year + 1, 0, 1);
  const startIso = yearStart.toISOString();
  const endIso = yearEnd.toISOString();

  const { data: issueRows } = await admin
    .from("issues")
    .select("id, title, created_by, created_at, current_stage, closure_type, closed_at")
    .order("created_at", { ascending: true })
    .limit(600);
  const map = await getIssueCommunityMap(admin, (issueRows ?? []).map((row) => row.id as string));
  const issues = (issueRows ?? []).filter((row) => resolveIssueCommunity(row.id as string, map) === communityId);
  const issueIds = issues.map((row) => row.id as string);
  const titleOf = new Map(issues.map((row) => [row.id as string, (row.title as string) ?? "未命名议题"]));

  const { data: messageRows } = issueIds.length
    ? await admin
        .from("room_messages")
        .select("id, issue_id, sender_id, body, created_at")
        .in("issue_id", issueIds)
        .gte("created_at", startIso)
        .lt("created_at", endIso)
        .order("created_at", { ascending: true })
        .limit(4000)
    : { data: [] as Array<Record<string, unknown>> };

  const { data: cardRows } = issueIds.length
    ? await admin
        .from("consensus_cards")
        .select("id, issue_id, content, status, confirmed_at, created_at")
        .in("issue_id", issueIds)
        .eq("status", "confirmed")
        .gte("confirmed_at", startIso)
        .lt("confirmed_at", endIso)
        .order("confirmed_at", { ascending: true })
        .limit(200)
    : { data: [] as Array<Record<string, unknown>> };

  const { data: warmRows } = await admin
    .from("audit_logs")
    .select("id, metadata, created_at")
    .eq("action", "micro_wish_helped")
    .gte("created_at", startIso)
    .lt("created_at", endIso)
    .limit(500);

  const { count: tasksDone } = await admin
    .from("tasks")
    .select("id", { count: "exact", head: true })
    .in("issue_id", issueIds.length ? issueIds : ["00000000-0000-0000-0000-000000000000"])
    .eq("status", "done");

  const yearIssues = issues.filter((row) => {
    const at = new Date(row.created_at as string);
    return at >= yearStart && at < yearEnd;
  });
  const closed = issues.filter((row) => {
    if (row.current_stage !== "CLOSED" || !row.closed_at) return false;
    const at = new Date(row.closed_at as string);
    return at >= yearStart && at < yearEnd;
  });
  const consensusCount = closed.filter((row) => row.closure_type === "closed_with_consensus").length;

  const messagesByIssue = new Map<string, number>();
  for (const row of messageRows ?? []) {
    const issueId = row.issue_id as string;
    messagesByIssue.set(issueId, (messagesByIssue.get(issueId) ?? 0) + 1);
  }
  const fiercestEntry = [...messagesByIssue.entries()].sort((a, b) => b[1] - a[1])[0];

  const firstIssue = yearIssues[0];
  const firstCreator = firstIssue
    ? (await admin.from("profiles").select("display_name").eq("id", firstIssue.created_by as string).maybeSingle()).data
        ?.display_name
    : null;

  const minorityOptions = (cardRows ?? [])
    .map((row) => {
      const opinions = minorityOf(row.content);
      const longest = opinions.sort((a, b) => b.opinion.length - a.opinion.length)[0];
      return longest
        ? {
            issue_id: row.issue_id as string,
            issue_title: titleOf.get(row.issue_id as string) ?? "社区议题",
            opinion: longest.opinion.slice(0, 180),
            held_by: longest.held_by,
            reason: longest.reason_not_adopted.slice(0, 120),
            confirmed_at: (row.confirmed_at as string) ?? (row.created_at as string),
          }
        : null;
    })
    .filter((item): item is NonNullable<typeof item> => Boolean(item))
    .sort((a, b) => b.opinion.length - a.opinion.length);

  const warmMoments = (warmRows ?? [])
    .map((row) => {
      const metadata = record(row.metadata);
      if (metadata.community_id !== communityId) return null;
      return {
        id: row.id as string,
        title: typeof metadata.post_title === "string" ? metadata.post_title : "邻里搭把手",
        author_name: typeof metadata.author_name === "string" ? metadata.author_name : "一位邻居",
        helper_name: typeof metadata.helper_name === "string" ? metadata.helper_name : "一位邻居",
        at: row.created_at as string,
      };
    })
    .filter((item): item is NonNullable<typeof item> => Boolean(item));

  const participants = new Set((messageRows ?? []).map((row) => row.sender_id as string).filter(Boolean));

  return NextResponse.json({
    year,
    community_name: communityName(communityId),
    generated_at: new Date().toISOString(),
    stats: {
      issues: yearIssues.length,
      closed: closed.length,
      consensus: consensusCount,
      consensus_rate: closed.length > 0 ? Math.round((consensusCount / closed.length) * 100) : null,
      messages: (messageRows ?? []).length,
      participants: participants.size,
      tasks_done: tasksDone ?? 0,
      warm_moments: warmMoments.length,
    },
    first_issue: firstIssue
      ? {
          title: (firstIssue.title as string) ?? "第一场会",
          created_at: firstIssue.created_at as string,
          creator: (firstCreator as string) ?? "一位邻居",
        }
      : null,
    fiercest_issue: fiercestEntry
      ? {
          title: titleOf.get(fiercestEntry[0]) ?? "一场很难的讨论",
          messages: fiercestEntry[1],
        }
      : null,
    most_moving: minorityOptions[0] ?? null,
    warm_moment: warmMoments[0] ?? null,
    note: "所有内容来自本社区真实记录；少数意见只展示被完整写进谈拢卡的部分。",
  });
}
