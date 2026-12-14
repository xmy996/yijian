import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { isManagementRole } from "@/lib/roles";
import { getUserCommunity, getIssueCommunityMap, resolveIssueCommunity } from "@/lib/server/community-store";
import { communityName } from "@/lib/community";

type Admin = ReturnType<typeof createAdminClient>;

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

const ACTIVE_STAGES = ["DRAFT", "FRAMING", "POSITIONING", "HYBRIDIZING", "CONSOLIDATING", "PAUSED", "PAUSED_REPORT"];
const FUND_KEYWORDS = ["基金", "费用", "钱", "分摊", "预算", "维修", "电梯", "物业费"];

export async function GET() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });

  const admin: Admin = createAdminClient();
  const [{ data: profile }, communityId] = await Promise.all([
    admin.from("profiles").select("role, display_name").eq("id", user.id).maybeSingle(),
    getUserCommunity(admin, user.id),
  ]);
  if (!isManagementRole(profile?.role as string | undefined)) {
    return NextResponse.json(
      { error: "FORBIDDEN", message: "交接报告仅对居委会 / 物业开放" },
      { status: 403 }
    );
  }

  const { data: issueRows } = await admin
    .from("issues")
    .select("id, title, description, template_type, current_stage, closure_type, closed_at, created_at")
    .order("created_at", { ascending: false })
    .limit(500);

  const map = await getIssueCommunityMap(admin, (issueRows ?? []).map((row) => row.id as string));
  const issues = (issueRows ?? []).filter(
    (row) => resolveIssueCommunity(row.id as string, map) === communityId
  );
  const issueIds = issues.map((row) => row.id as string);
  const titleOf = new Map(issues.map((row) => [row.id as string, (row.title as string) ?? "未命名议题"]));

  const [{ data: memberRows }, { data: cardRows }, { data: pauseRows }, { data: taskRows }, { data: consensusRows }, { count: pendingKb }] =
    await Promise.all([
      issueIds.length > 0 ? admin.from("issue_members").select("issue_id, user_id").in("issue_id", issueIds) : Promise.resolve({ data: [] }),
      issueIds.length > 0
        ? admin
            .from("position_cards")
            .select("issue_id, user_id, acceptable_boundaries, status")
            .in("issue_id", issueIds)
            .eq("status", "published")
        : Promise.resolve({ data: [] }),
      issueIds.length > 0
        ? admin.from("pause_reports").select("issue_id, trigger_reason, missing_info").in("issue_id", issueIds)
        : Promise.resolve({ data: [] }),
      issueIds.length > 0
        ? admin.from("tasks").select("issue_id, description, status, due_date").in("issue_id", issueIds).neq("status", "done")
        : Promise.resolve({ data: [] }),
      issueIds.length > 0
        ? admin.from("consensus_cards").select("issue_id, status").in("issue_id", issueIds).eq("status", "draft")
        : Promise.resolve({ data: [] }),
      admin.from("kb_entries").select("id", { count: "exact", head: true }).eq("approved", false).eq("community_id", communityId),
    ]);

  const userIds = Array.from(
    new Set([
      ...(memberRows ?? []).map((row) => row.user_id as string),
      ...(cardRows ?? []).map((row) => row.user_id as string),
    ])
  );
  const { data: profiles } = userIds.length
    ? await admin.from("profiles").select("id, display_name").in("id", userIds)
    : { data: [] as Array<{ id: string; display_name: string }> };
  const nameOf = new Map((profiles ?? []).map((row) => [row.id as string, (row.display_name as string) || "居民"]));

  // 关键人物：只统计真实行为，不给性格贴标签
  const memberStats = new Map<string, { name: string; cards: number; boundaryCards: number; issues: Set<string> }>();
  for (const row of cardRows ?? []) {
    const userId = row.user_id as string;
    const current = memberStats.get(userId) ?? {
      name: nameOf.get(userId) ?? "居民",
      cards: 0,
      boundaryCards: 0,
      issues: new Set<string>(),
    };
    current.cards += 1;
    if (asArray(row.acceptable_boundaries).length > 0) current.boundaryCards += 1;
    current.issues.add(row.issue_id as string);
    memberStats.set(userId, current);
  }
  const keyPeople = Array.from(memberStats.values())
    .sort((a, b) => b.cards - a.cards || b.boundaryCards - a.boundaryCards)
    .slice(0, 4)
    .map((item) => ({
      name: item.name,
      cards: item.cards,
      boundary_cards: item.boundaryCards,
      issue_count: item.issues.size,
      note:
        item.boundaryCards > 0
          ? `在 ${item.issues.size} 个议题中提交立场卡，其中 ${item.boundaryCards} 次写明了可接受条件。沟通时先把程序和依据摆出来，再谈方案。`
          : `在 ${item.issues.size} 个议题中提交过正式立场卡。接任后先看一遍他的原话，避免误读。`,
    }));

  const pauseCountByIssue = new Map<string, number>();
  for (const row of pauseRows ?? []) {
    pauseCountByIssue.set(row.issue_id as string, (pauseCountByIssue.get(row.issue_id as string) ?? 0) + 1);
  }
  const pauseByIssue = new Map<string, { trigger_reason: string; missing_info: string }>();
  for (const row of pauseRows ?? []) {
    if (!pauseByIssue.has(row.issue_id as string)) {
      pauseByIssue.set(row.issue_id as string, {
        trigger_reason: (row.trigger_reason as string) ?? "",
        missing_info: (row.missing_info as string) ?? "",
      });
    }
  }

  const sensitiveIssues = issues
    .filter((row) => {
      const text = `${row.title ?? ""} ${row.description ?? ""}`;
      return row.template_type === "public_funds" || FUND_KEYWORDS.some((keyword) => text.includes(keyword));
    })
    .slice(0, 4)
    .map((row) => ({
      id: row.id as string,
      title: (row.title as string) ?? "未命名议题",
      stage: (row.current_stage as string) ?? "DRAFT",
      reason:
        pauseByIssue.get(row.id as string)?.trigger_reason ||
        "涉及资金或费用分摊，历史记录显示这类议题最容易反复。",
      note: "接手后先公示明细与算法，再让相关方表态；不要先替任何一方承诺金额。",
    }));

  const stuckIssues = Array.from(pauseCountByIssue.entries())
    .map(([issueId, count]) => ({
      id: issueId,
      title: titleOf.get(issueId) ?? "未命名议题",
      pauses: count,
      missing_info: pauseByIssue.get(issueId)?.missing_info || "未填写",
      trigger: pauseByIssue.get(issueId)?.trigger_reason || "未填写",
    }))
    .sort((a, b) => b.pauses - a.pauses)
    .slice(0, 4);

  const unfinishedTasks = (taskRows ?? []).slice(0, 6).map((row) => ({
    issue_title: titleOf.get(row.issue_id as string) ?? "未命名议题",
    description: (row.description as string) ?? "",
    due_date: (row.due_date as string | null) ?? null,
  }));

  const activeIssues = issues.filter((row) => ACTIVE_STAGES.includes(row.current_stage as string));
  const closedConsensus = issues.filter(
    (row) => row.current_stage === "CLOSED" && row.closure_type === "closed_with_consensus"
  );

  const pitfalls: string[] = [];
  for (const person of keyPeople.slice(0, 3)) pitfalls.push(`${person.name}：${person.note}`);
  for (const issue of sensitiveIssues.slice(0, 2)) {
    pitfalls.push(`「${issue.title}」涉及钱和分摊，先公示明细，别先表态。`);
  }
  for (const issue of stuckIssues.slice(0, 2)) {
    pitfalls.push(`「${issue.title}」已休会 ${issue.pauses} 次，缺「${issue.missing_info}」，别急着推进表决。`);
  }
  if (unfinishedTasks.length > 0) pitfalls.push(`还有 ${unfinishedTasks.length} 项任务未收尾，交接时逐项确认责任人。`);
  if ((pendingKb ?? 0) > 0) pitfalls.push(`知识库有 ${pendingKb} 条待审核，交接前清掉，别把半成品留给下一任。`);

  return NextResponse.json({
    community_name: communityName(communityId),
    generated_at: new Date().toISOString(),
    generated_by: (profile?.display_name as string) ?? "居委会",
    summary: {
      total_issues: issues.length,
      active_issues: activeIssues.length,
      closed_consensus: closedConsensus.length,
      pending_kb: pendingKb ?? 0,
      pending_reviews: (consensusRows ?? []).length,
      unfinished_tasks: (taskRows ?? []).length,
      key_people: keyPeople.length,
    },
    key_people: keyPeople,
    sensitive_issues: sensitiveIssues,
    stuck_issues: stuckIssues,
    unfinished_tasks: unfinishedTasks,
    pitfalls,
    checklist: [
      { label: "进行中的议题已逐项了解卡点", done: activeIssues.length === 0 ? true : stuckIssues.length === 0 },
      { label: "涉及资金的议题已核对公示明细", done: sensitiveIssues.length === 0 },
      { label: "未完成的任务已确认责任人", done: unfinishedTasks.length === 0 },
      { label: "待确认的谈拢卡已交接", done: (consensusRows ?? []).length === 0 },
      { label: "知识库审核队列已清空", done: (pendingKb ?? 0) === 0 },
    ],
  });
}
