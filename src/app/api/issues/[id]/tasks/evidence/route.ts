import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { loadIssueContext } from "@/lib/server/issue-context";
import {
  TASK_EVIDENCE_ACTION,
  TASK_EVIDENCE_BUCKET,
  TASK_EVIDENCE_URL_SECONDS,
} from "@/lib/server/task-evidence";

const MAX_FILE_BYTES = 5 * 1024 * 1024;
const EXTENSION_BY_MIME: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const context = await loadIssueContext(id);
  if (!context) return NextResponse.json({ error: "UNAUTHORIZED_OR_NOT_FOUND" }, { status: 401 });

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return NextResponse.json({ error: "INVALID_MULTIPART_FORM" }, { status: 400 });
  }

  const taskId = typeof form.get("task_id") === "string" ? String(form.get("task_id")) : "";
  const rawNote = form.get("note");
  const note = typeof rawNote === "string" ? rawNote.replace(/\s+/g, " ").trim() : "";
  const photo = form.get("photo");
  if (!taskId) return NextResponse.json({ error: "TASK_ID_REQUIRED" }, { status: 400 });
  if (!note || note.length > 200) {
    return NextResponse.json(
      { error: "INVALID_PROGRESS_NOTE", message: "请填写 1—200 字的一句现场进度说明" },
      { status: 400 }
    );
  }
  if (!(photo instanceof File)) {
    return NextResponse.json({ error: "PHOTO_REQUIRED", message: "请选择一张现场照片" }, { status: 400 });
  }
  const extension = EXTENSION_BY_MIME[photo.type.toLowerCase()];
  if (!extension) {
    return NextResponse.json(
      { error: "UNSUPPORTED_PHOTO_TYPE", message: "请上传 JPG、PNG 或 WebP 照片" },
      { status: 400 }
    );
  }
  if (photo.size <= 0 || photo.size > MAX_FILE_BYTES) {
    return NextResponse.json(
      { error: "PHOTO_TOO_LARGE", message: "照片需大于 0 且不超过 5MB" },
      { status: 400 }
    );
  }

  const admin = createAdminClient();
  const { data: task } = await admin
    .from("tasks")
    .select("id, issue_id, assignee")
    .eq("id", taskId)
    .eq("issue_id", id)
    .maybeSingle();
  if (!task) return NextResponse.json({ error: "TASK_NOT_FOUND" }, { status: 404 });
  if (task.assignee !== context.userId) {
    return NextResponse.json(
      { error: "ONLY_ASSIGNEE_CAN_REPORT", message: "只有该任务的负责人可以上传执行凭证" },
      { status: 403 }
    );
  }

  const storagePath = `${id}/${taskId}/${crypto.randomUUID()}.${extension}`;
  const { error: uploadError } = await admin.storage.from(TASK_EVIDENCE_BUCKET).upload(storagePath, photo, {
    contentType: photo.type,
    upsert: false,
  });
  if (uploadError) {
    return NextResponse.json(
      {
        error: "EVIDENCE_UPLOAD_FAILED",
        message: `照片上传失败：${uploadError.message}。请确认已执行 0008_task_evidence.sql。`,
      },
      { status: 500 }
    );
  }

  const { data: log, error: auditError } = await admin
    .from("audit_logs")
    .insert({
      actor_id: context.userId,
      action: TASK_EVIDENCE_ACTION,
      target_type: "issue",
      target_id: id,
      metadata: {
        task_id: taskId,
        note,
        bucket: TASK_EVIDENCE_BUCKET,
        storage_path: storagePath,
        mime_type: photo.type,
        size_bytes: photo.size,
      },
    })
    .select("id, created_at")
    .single();

  if (auditError || !log) {
    await admin.storage.from(TASK_EVIDENCE_BUCKET).remove([storagePath]);
    return NextResponse.json(
      { error: "EVIDENCE_AUDIT_FAILED", message: auditError?.message ?? "执行凭证保存失败" },
      { status: 500 }
    );
  }

  const { data: signed } = await admin.storage
    .from(TASK_EVIDENCE_BUCKET)
    .createSignedUrl(storagePath, TASK_EVIDENCE_URL_SECONDS);

  return NextResponse.json(
    {
      evidence: {
        id: log.id,
        task_id: taskId,
        note,
        image_url: signed?.signedUrl ?? null,
        mime_type: photo.type,
        size_bytes: photo.size,
        reporter_name: context.displayName,
        created_at: log.created_at,
        expires_in: TASK_EVIDENCE_URL_SECONDS,
      },
    },
    { status: 201 }
  );
}
