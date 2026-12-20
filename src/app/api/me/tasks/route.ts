import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getTaskEvidenceForIssues } from "@/lib/server/task-evidence";
import {
  getIssueCommunityMap,
  getUserCommunity,
  getUserCommunityAccess,
  resolveIssueCommunity,
} from "@/lib/server/community-store";

const TASK_STATUSES = ["pending", "in_progress", "done"] as const;
type TaskStatus = (typeof TASK_STATUSES)[number];

function isTaskStatus(value: unknown): value is TaskStatus {
  return typeof value === "string" && TASK_STATUSES.includes(value as TaskStatus);
}

/** 我的任务：当前社区内指派给当前用户的待办（跨小区任务不泄漏） */
export async function GET() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });

  const admin = createAdminClient();
  const access = await getUserCommunityAccess(admin, user.id);
  if (!access.communityId) {
    return NextResponse.json({ tasks: [], community_id: null, needs_community: true });
  }
  const communityId = access.communityId;
  const { data: taskRows, error } = await admin
    .from("tasks")
    .select("id, issue_id, description, due_date, status, created_at")
    .eq("assignee", user.id)
    .order("due_date", { ascending: true, nullsFirst: false })
    .limit(100);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const allIssueIds = [...new Set((taskRows ?? []).map((row) => row.issue_id as string))];
  const communityMap = await getIssueCommunityMap(admin, allIssueIds);
  const issueIds = allIssueIds.filter((id) => resolveIssueCommunity(id, communityMap) === communityId);
  const scopedIssueIds = new Set(issueIds);
  const scopedTasks = (taskRows ?? []).filter((task) => scopedIssueIds.has(task.issue_id as string));

  const { data: issues } = issueIds.length
    ? await admin.from("issues").select("id, title, current_stage").in("id", issueIds)
    : { data: [] as Array<{ id: string; title: string; current_stage: string }> };
  const issueById = new Map((issues ?? []).map((row) => [row.id as string, row]));
  const evidenceByTask = await getTaskEvidenceForIssues(admin, issueIds);

  return NextResponse.json({
    tasks: scopedTasks.map((task) => ({
      id: task.id,
      issue_id: task.issue_id,
      issue_title: issueById.get(task.issue_id as string)?.title ?? "议题",
      issue_stage: issueById.get(task.issue_id as string)?.current_stage ?? "",
      description: task.description,
      due_date: task.due_date,
      status: task.status,
      created_at: task.created_at,
      evidence: evidenceByTask.get(task.id as string) ?? [],
    })),
    community_id: communityId,
  });
}

export async function PATCH(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });

  let body: { task_id?: unknown; status?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "INVALID_JSON" }, { status: 400 });
  }
  const taskId = typeof body.task_id === "string" ? body.task_id : "";
  if (!taskId || !isTaskStatus(body.status)) {
    return NextResponse.json({ error: "INVALID_TASK_UPDATE" }, { status: 400 });
  }

  const admin = createAdminClient();
  const [{ data: task }, access] = await Promise.all([
    admin.from("tasks").select("id, assignee, issue_id").eq("id", taskId).maybeSingle(),
    getUserCommunityAccess(admin, user.id),
  ]);
  if (!task) return NextResponse.json({ error: "TASK_NOT_FOUND" }, { status: 404 });
  if (task.assignee !== user.id) {
    return NextResponse.json({ error: "FORBIDDEN", message: "只能更新指派给自己的任务" }, { status: 403 });
  }
  if (!access.communityId) {
    return NextResponse.json({ error: "NEEDS_COMMUNITY", message: "请先选择 / 申请加入小区" }, { status: 403 });
  }
  const communityId = access.communityId;
  const communityMap = await getIssueCommunityMap(admin, [task.issue_id as string]);
  if (resolveIssueCommunity(task.issue_id as string, communityMap) !== communityId) {
    return NextResponse.json({ error: "FORBIDDEN", message: "该任务不属于当前社区" }, { status: 403 });
  }

  const { data: updated, error } = await admin
    .from("tasks")
    .update({ status: body.status })
    .eq("id", taskId)
    .select("id, status")
    .single();
  if (error) return NextResponse.json({ error: "TASK_UPDATE_FAILED", message: error.message }, { status: 400 });

  await admin.from("audit_logs").insert({
    actor_id: user.id,
    action: "task_status_updated",
    target_type: "issue",
    target_id: task.issue_id,
    metadata: { task_id: taskId, status: body.status, via: "me", community_id: communityId },
  });

  return NextResponse.json({ task: updated });
}
