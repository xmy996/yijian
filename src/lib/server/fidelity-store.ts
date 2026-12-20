import type { createAdminClient } from "@/lib/supabase/admin";
import { buildLedgerCommitment, summarizeLedger, type LedgerCommitment, type FidelitySnapshot } from "@/lib/fidelity-ledger";
import { getIssueCommunityMap, resolveIssueCommunity } from "@/lib/server/community-store";

type Admin = ReturnType<typeof createAdminClient>;

/**
 * 履约台账聚合：从 tasks 提取承诺项。
 * 第七十阶段修复：issues 表没有 community_id 列，社区归属统一走 audit_logs.issue_community 映射；
 * 传入 communityId 时只保留归属当前社区的议题任务，避免跨小区台账泄漏。
 */
export async function loadFidelityLedger(
  admin: Admin,
  userId: string,
  communityId?: string | null
): Promise<LedgerCommitment[]> {
  const { data: taskRows } = await admin
    .from("tasks")
    .select("id, issue_id, description, assignee, assignee_type, due_date, status, created_at")
    .eq("assignee", userId)
    .order("created_at", { ascending: false })
    .limit(200);

  // communityId === null / "" 表示当前没有社区归属：返回空台账，绝不返回跨社区任务
  if (communityId === null || communityId === "") return [];
  const issueIds = [...new Set((taskRows ?? []).map((row) => row.issue_id as string))];
  let issueMap = new Map<string, string>();
  let scopedIssueIds: Set<string> | null = null;
  if (issueIds.length > 0) {
    const { data: issueRows } = await admin.from("issues").select("id, title").in("id", issueIds);
    issueMap = new Map((issueRows ?? []).map((row) => [row.id as string, (row.title as string) ?? "未命名议题"]));
    if (communityId) {
      const communityMap = await getIssueCommunityMap(admin, issueIds);
      scopedIssueIds = new Set(
        issueIds.filter((id) => resolveIssueCommunity(id, communityMap) === communityId)
      );
    }
  }

  const scopedTasks = scopedIssueIds
    ? (taskRows ?? []).filter((row) => scopedIssueIds!.has(row.issue_id as string))
    : (taskRows ?? []);

  return scopedTasks.map((row) =>
    buildLedgerCommitment({
      id: row.id as string,
      issue_id: row.issue_id as string,
      issue_title: issueMap.get(row.issue_id as string) ?? "未命名议题",
      source_type: "task",
      description: (row.description as string) ?? "",
      assignee_id: row.assignee as string | null,
      assignee_label: (row.assignee_type as string | null) ?? null,
      due_date: (row.due_date as string | null) ?? null,
      status: (row.status as string) ?? "pending",
    })
  );
}

export async function fidelitySnapshot(
  admin: Admin,
  userId: string,
  communityId?: string | null
): Promise<FidelitySnapshot> {
  const commitments = await loadFidelityLedger(admin, userId, communityId);
  return summarizeLedger(userId, commitments);
}

/** 治理台逾期督办卡聚合：只取当前社区议题下的逾期 task */
export async function loadOverdueTasks(admin: Admin, communityId: string) {
  if (!communityId) return { overdue: [] };
  const { data: tasks } = await admin
    .from("tasks")
    .select("id, issue_id, description, due_date, status, created_at, assignee, assignee_type")
    .order("due_date", { ascending: true });
  const rows = tasks ?? [];

  const issueIds = [...new Set(rows.map((row) => row.issue_id as string))];
  let issueMap = new Map<string, string>();
  let scopedIds = new Set<string>();
  if (issueIds.length > 0) {
    const [{ data: issues }, communityMap] = await Promise.all([
      admin.from("issues").select("id, title").in("id", issueIds),
      getIssueCommunityMap(admin, issueIds),
    ]);
    issueMap = new Map((issues ?? []).map((row) => [row.id as string, (row.title as string) ?? "未命名议题"]));
    scopedIds = new Set(issueIds.filter((id) => resolveIssueCommunity(id, communityMap) === communityId));
  }

  const now = new Date();
  const DAY_MS = 24 * 3600 * 1000;
  const overdue = rows
    .filter((row) => scopedIds.has(row.issue_id as string))
    .filter((row) => {
      if (row.status === "done" || row.status === "cancelled") return false;
      const due = row.due_date ? new Date(row.due_date as string) : null;
      if (!due || Number.isNaN(due.getTime())) return false;
      return now.getTime() - due.getTime() > 0;
    })
    .map((row) => {
      const due = new Date(row.due_date as string);
      const days = Math.floor((now.getTime() - due.getTime()) / DAY_MS);
      return {
        id: row.id as string,
        issue_id: row.issue_id as string,
        issue_title: issueMap.get(row.issue_id as string) ?? "未命名议题",
        description: (row.description as string) ?? "",
        due_date: row.due_date as string,
        days_overdue: days,
        assignee_id: (row.assignee as string | null) ?? null,
        assignee_label: (row.assignee_type as string | null) ?? null,
      };
    })
    .sort((a, b) => b.days_overdue - a.days_overdue);
  return { overdue };
}
