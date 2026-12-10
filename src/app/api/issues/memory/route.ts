import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getIssueCommunityMap, getUserCommunity, resolveIssueCommunity } from "@/lib/server/community-store";
import { findIssueMemories, type MemoryHistoryIssue } from "@/lib/issue-memory";

/** 从阶段性分歧报告的 unresolved 里取第一个卡点描述。 */
function firstUnresolved(value: unknown): string {
  if (typeof value === "string") return value.trim();
  if (Array.isArray(value)) {
    for (const item of value) {
      if (typeof item === "string" && item.trim()) return item.trim();
      if (item && typeof item === "object") {
        const obj = item as Record<string, unknown>;
        for (const key of ["description", "point", "issue", "text", "title"]) {
          if (typeof obj[key] === "string" && (obj[key] as string).trim()) {
            return (obj[key] as string).trim();
          }
        }
      }
    }
  }
  return "";
}

/**
 * 社区历史记忆（雷区预警）。
 * 入参二选一：
 * - issue_id：用于议见厅顶部提示（拿该议题的标题/描述去比对）
 * - title / description：用于创建议题前预检
 * 只返回本社区已结案 / 已休会的相似议题与上次卡点，不做任何裁决。
 */
export async function GET(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });

  const url = new URL(request.url);
  const issueId = (url.searchParams.get("issue_id") ?? "").trim();
  let title = (url.searchParams.get("title") ?? "").trim();
  let description = (url.searchParams.get("description") ?? "").trim();

  const admin = createAdminClient();
  const communityId = await getUserCommunity(admin, user.id);

  const { data: issueRows, error } = await admin
    .from("issues")
    .select("id, title, description, current_stage, closure_type, closed_at, updated_at")
    .order("updated_at", { ascending: false })
    .limit(300);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const rows = issueRows ?? [];
  const communityMap = await getIssueCommunityMap(admin, rows.map((row) => row.id as string));
  const communityRows = rows.filter(
    (row) => resolveIssueCommunity(row.id as string, communityMap) === communityId
  );

  // 只拿 issue_id 时，用议题自身的标题/描述做比对
  if (issueId && (!title || !description)) {
    const own = communityRows.find((row) => row.id === issueId);
    if (own) {
      title = title || ((own.title as string) ?? "");
      description = description || ((own.description as string) ?? "");
    }
  }

  if (title.length + description.length < 2) {
    return NextResponse.json({ memories: [] });
  }

  const historyRows = communityRows.filter(
    (row) =>
      row.id !== issueId &&
      (row.current_stage === "CLOSED" || row.current_stage === "PAUSED_REPORT")
  );
  const historyIds = historyRows.map((row) => row.id as string);

  const blockedMap = new Map<string, string>();
  if (historyIds.length > 0) {
    const { data: reports } = await admin
      .from("pause_reports")
      .select("issue_id, unresolved, created_at")
      .in("issue_id", historyIds)
      .order("created_at", { ascending: false })
      .limit(500);
    for (const report of reports ?? []) {
      const id = report.issue_id as string;
      if (blockedMap.has(id)) continue;
      const point = firstUnresolved(report.unresolved);
      if (point) blockedMap.set(id, point);
    }
  }

  const history: MemoryHistoryIssue[] = historyRows.map((row) => ({
    id: row.id as string,
    title: (row.title as string) ?? "议题",
    description: (row.description as string | null) ?? "",
    current_stage: (row.current_stage as string | null) ?? null,
    closure_type: (row.closure_type as string | null) ?? null,
    closed_at: (row.closed_at as string | null) ?? null,
    updated_at: (row.updated_at as string | null) ?? null,
    blocked_point: blockedMap.get(row.id as string) ?? null,
  }));

  const memories = findIssueMemories({ title, description, issue_id: issueId || null }, history).map(
    (hit) => ({ ...hit, url: `/issue/${hit.issue_id}/minutes` })
  );

  return NextResponse.json({ memories });
}
