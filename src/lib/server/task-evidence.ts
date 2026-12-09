import type { createAdminClient } from "@/lib/supabase/admin";
import type { TaskEvidence } from "@/lib/types/db";

type Admin = ReturnType<typeof createAdminClient>;

export const TASK_EVIDENCE_BUCKET = "task-evidence";
export const TASK_EVIDENCE_ACTION = "task_progress_reported";
export const TASK_EVIDENCE_URL_SECONDS = 3600 as const;

interface EvidenceAuditRow {
  id: string;
  actor_id: string | null;
  metadata: unknown;
  created_at: string;
}

interface PendingEvidence extends Omit<TaskEvidence, "image_url" | "reporter_name" | "expires_in"> {
  actor_id: string | null;
  storage_path: string;
}

/** 从审计记录还原执行凭证，并批量签发一小时有效的私有照片链接。 */
export async function getTaskEvidenceForIssues(
  admin: Admin,
  issueIds: string[]
): Promise<Map<string, TaskEvidence[]>> {
  const grouped = new Map<string, TaskEvidence[]>();
  const uniqueIssueIds = [...new Set(issueIds.filter(Boolean))];
  if (uniqueIssueIds.length === 0) return grouped;

  const { data: logs } = await admin
    .from("audit_logs")
    .select("id, actor_id, metadata, created_at")
    .eq("action", TASK_EVIDENCE_ACTION)
    .eq("target_type", "issue")
    .in("target_id", uniqueIssueIds)
    .order("created_at", { ascending: true })
    .limit(1000);

  const pending: PendingEvidence[] = [];
  for (const row of (logs ?? []) as EvidenceAuditRow[]) {
    const metadata = (row.metadata ?? {}) as Record<string, unknown>;
    const taskId = typeof metadata.task_id === "string" ? metadata.task_id : "";
    const note = typeof metadata.note === "string" ? metadata.note.trim() : "";
    const storagePath = typeof metadata.storage_path === "string" ? metadata.storage_path : "";
    const bucket = typeof metadata.bucket === "string" ? metadata.bucket : "";
    if (!taskId || !note || !storagePath || bucket !== TASK_EVIDENCE_BUCKET) continue;
    pending.push({
      id: row.id,
      task_id: taskId,
      note,
      actor_id: row.actor_id,
      storage_path: storagePath,
      mime_type: typeof metadata.mime_type === "string" ? metadata.mime_type : "image/jpeg",
      size_bytes: typeof metadata.size_bytes === "number" ? metadata.size_bytes : 0,
      created_at: row.created_at,
    });
  }
  if (pending.length === 0) return grouped;

  const actorIds = [...new Set(pending.map((item) => item.actor_id).filter((id): id is string => Boolean(id)))];
  const [{ data: profiles }, { data: signedUrls }] = await Promise.all([
    actorIds.length
      ? admin.from("profiles").select("id, display_name").in("id", actorIds)
      : Promise.resolve({ data: [] as Array<{ id: string; display_name: string }> }),
    admin.storage
      .from(TASK_EVIDENCE_BUCKET)
      .createSignedUrls(pending.map((item) => item.storage_path), TASK_EVIDENCE_URL_SECONDS),
  ]);
  const nameById = new Map((profiles ?? []).map((row) => [row.id as string, row.display_name as string]));
  const urlByPath = new Map(
    (signedUrls ?? [])
      .filter((item) => typeof item.path === "string" && typeof item.signedUrl === "string")
      .map((item) => [item.path as string, item.signedUrl as string])
  );

  for (const item of pending) {
    const evidence: TaskEvidence = {
      id: item.id,
      task_id: item.task_id,
      note: item.note,
      image_url: urlByPath.get(item.storage_path) ?? null,
      mime_type: item.mime_type,
      size_bytes: item.size_bytes,
      reporter_name: item.actor_id ? nameById.get(item.actor_id) ?? "任务负责人" : "任务负责人",
      created_at: item.created_at,
      expires_in: TASK_EVIDENCE_URL_SECONDS,
    };
    const current = grouped.get(item.task_id) ?? [];
    current.push(evidence);
    grouped.set(item.task_id, current);
  }
  return grouped;
}
