import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { loadIssueContext } from "@/lib/server/issue-context";
import { maybeRemindOverdueTasks } from "@/lib/server/task-reminders";
import { getTaskEvidenceForIssues } from "@/lib/server/task-evidence";

const TASK_STATUSES = ["pending", "in_progress", "done"] as const;
type TaskStatus = (typeof TASK_STATUSES)[number];

function isTaskStatus(value: unknown): value is TaskStatus {
  return typeof value === "string" && TASK_STATUSES.includes(value as TaskStatus);
}

function isValidDate(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value);
}

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const context = await loadIssueContext(id);
  if (!context) return NextResponse.json({ error: "UNAUTHORIZED_OR_NOT_FOUND" }, { status: 401 });
  if (!context.isMember && !context.isHost) {
    return NextResponse.json({ error: "NOT_ISSUE_MEMBER" }, { status: 403 });
  }

  const admin = createAdminClient();
  const [{ data: taskRows }, { data: memberRows }, { data: consensus }] = await Promise.all([
    admin
      .from("tasks")
      .select("id, description, assignee, assignee_type, due_date, status, created_at")
      .eq("issue_id", id)
      .order("created_at", { ascending: true }),
    admin.from("issue_members").select("user_id").eq("issue_id", id),
    admin
      .from("consensus_cards")
      .select("id")
      .eq("issue_id", id)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);

  const memberIds = [...new Set((memberRows ?? []).map((row) => row.user_id as string))];
  const { data: profiles } = memberIds.length
    ? await admin.from("profiles").select("id, display_name").in("id", memberIds)
    : { data: [] as Array<{ id: string; display_name: string }> };
  const nameById = new Map((profiles ?? []).map((row) => [row.id as string, row.display_name as string]));

  // 进入任务页即检查逾期，由“小议”在议见厅留一条提醒
  await maybeRemindOverdueTasks(admin, id, context.userId);
  const evidenceByTask = await getTaskEvidenceForIssues(admin, [id]);

  return NextResponse.json({
    can_manage: context.isHost || context.role === "facilitator" || context.role === "admin",
    consensus_card_id: (consensus?.id as string | undefined) ?? null,
    members: memberIds.map((memberId) => ({
      user_id: memberId,
      display_name: nameById.get(memberId) ?? "居民",
    })),
    tasks: (taskRows ?? []).map((task) => ({
      id: task.id,
      description: task.description,
      assignee: task.assignee,
      assignee_name: task.assignee ? nameById.get(task.assignee as string) ?? "居民" : null,
      assignee_type: task.assignee_type,
      due_date: task.due_date,
      status: task.status,
      created_at: task.created_at,
      evidence: evidenceByTask.get(task.id as string) ?? [],
    })),
  });
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const context = await loadIssueContext(id);
  if (!context) return NextResponse.json({ error: "UNAUTHORIZED_OR_NOT_FOUND" }, { status: 401 });

  const canOperate = context.isHost || context.role === "facilitator" || context.role === "admin";
  if (!canOperate) {
    return NextResponse.json(
      { error: "FORBIDDEN", message: "只有主持人或管理员可以指派任务" },
      { status: 403 }
    );
  }

  let body: { description?: unknown; assignee?: unknown; due_date?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "INVALID_JSON" }, { status: 400 });
  }

  const description = typeof body.description === "string" ? body.description.trim() : "";
  const assignee = typeof body.assignee === "string" ? body.assignee : "";
  const dueDate = typeof body.due_date === "string" && body.due_date ? body.due_date : null;

  if (!description || description.length > 300) {
    return NextResponse.json(
      { error: "INVALID_DESCRIPTION", message: "任务内容不能为空且不超过 300 字" },
      { status: 400 }
    );
  }
  if (dueDate && !isValidDate(dueDate)) {
    return NextResponse.json({ error: "INVALID_DUE_DATE", message: "截止日期格式应为 YYYY-MM-DD" }, { status: 400 });
  }

  const admin = createAdminClient();
  const { data: membership } = await admin
    .from("issue_members")
    .select("user_id")
    .eq("issue_id", id)
    .eq("user_id", assignee)
    .maybeSingle();
  if (!membership) {
    return NextResponse.json(
      { error: "ASSIGNEE_NOT_MEMBER", message: "只能把任务指派给本议题的参与人" },
      { status: 400 }
    );
  }

  const [{ data: consensus }, { data: profile }] = await Promise.all([
    admin
      .from("consensus_cards")
      .select("id")
      .eq("issue_id", id)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    admin.from("profiles").select("display_name").eq("id", assignee).maybeSingle(),
  ]);

  const { data: task, error } = await admin
    .from("tasks")
    .insert({
      issue_id: id,
      consensus_card_id: (consensus?.id as string | undefined) ?? null,
      assignee,
      assignee_type: (profile?.display_name as string | undefined) ?? null,
      description,
      due_date: dueDate,
      status: "pending",
    })
    .select("id, description, assignee, assignee_type, due_date, status, created_at")
    .single();
  if (error) return NextResponse.json({ error: "TASK_INSERT_FAILED", message: error.message }, { status: 400 });

  await admin.from("audit_logs").insert({
    actor_id: context.userId,
    action: "task_assigned",
    target_type: "issue",
    target_id: id,
    metadata: { task_id: task.id, assignee, due_date: dueDate },
  });

  return NextResponse.json(
    {
      task: {
        ...task,
        assignee_name: (profile?.display_name as string | undefined) ?? "居民",
        evidence: [],
      },
    },
    { status: 201 }
  );
}

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const context = await loadIssueContext(id);
  if (!context) return NextResponse.json({ error: "UNAUTHORIZED_OR_NOT_FOUND" }, { status: 401 });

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
  const { data: task } = await admin
    .from("tasks")
    .select("id, assignee, issue_id")
    .eq("id", taskId)
    .eq("issue_id", id)
    .maybeSingle();
  if (!task) return NextResponse.json({ error: "TASK_NOT_FOUND" }, { status: 404 });

  const canOperate = context.isHost || context.role === "facilitator" || context.role === "admin";
  if (task.assignee !== context.userId && !canOperate) {
    return NextResponse.json({ error: "FORBIDDEN", message: "只有任务负责人或主持人可以更新状态" }, { status: 403 });
  }

  const { data: updated, error } = await admin
    .from("tasks")
    .update({ status: body.status })
    .eq("id", taskId)
    .select("id, status")
    .single();
  if (error) return NextResponse.json({ error: "TASK_UPDATE_FAILED", message: error.message }, { status: 400 });

  await admin.from("audit_logs").insert({
    actor_id: context.userId,
    action: "task_status_updated",
    target_type: "issue",
    target_id: id,
    metadata: { task_id: taskId, status: body.status },
  });

  return NextResponse.json({ task: updated });
}
