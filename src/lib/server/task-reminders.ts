import type { createAdminClient } from "@/lib/supabase/admin";

type Admin = ReturnType<typeof createAdminClient>;

function shanghaiToday(): string {
  return new Date(Date.now() + 8 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

/**
 * 任务逾期提醒：累计逾期未完成的任务，由“小议”在议见厅发一条系统消息。
 * 同一任务 20 小时内只提醒一次，避免每次进房间都刷屏。
 */
export async function maybeRemindOverdueTasks(
  admin: Admin,
  issueId: string,
  actorId: string
): Promise<{ id: string; body: string } | null> {
  const today = shanghaiToday();
  const { data: overdue } = await admin
    .from("tasks")
    .select("id, description, due_date, status")
    .eq("issue_id", issueId)
    .in("status", ["pending", "in_progress"])
    .lt("due_date", today)
    .order("due_date", { ascending: true })
    .limit(5);
  if (!overdue || overdue.length === 0) return null;

  const since = new Date(Date.now() - 20 * 60 * 60 * 1000).toISOString();
  const { data: logs } = await admin
    .from("audit_logs")
    .select("metadata")
    .eq("action", "task_overdue_reminded")
    .eq("target_type", "issue")
    .eq("target_id", issueId)
    .gte("created_at", since);
  const reminded = new Set(
    (logs ?? [])
      .map((row) => (row.metadata as Record<string, unknown> | null)?.task_id)
      .filter((value): value is string => typeof value === "string")
  );

  const target = overdue.find((task) => !reminded.has(task.id as string));
  if (!target) return null;

  const dueDate = target.due_date as string;
  const body = `关于「${target.description}」任务，原定于 ${dueDate} 完成，目前进度如何？如已推进，请负责人在“我的任务”里更新状态。`;

  const { data: message, error } = await admin
    .from("room_messages")
    .insert({
      issue_id: issueId,
      sender_id: actorId,
      message_type: "system",
      body,
      payload: {
        kind: "task_reminder",
        task_id: target.id,
        author_name: "小议",
        host_ai: true,
      },
    })
    .select("id")
    .single();
  if (error || !message) return null;

  await admin.from("audit_logs").insert({
    actor_id: actorId,
    action: "task_overdue_reminded",
    target_type: "issue",
    target_id: issueId,
    metadata: { task_id: target.id, due_date: dueDate },
  });

  return { id: message.id as string, body };
}
