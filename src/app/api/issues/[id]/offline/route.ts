import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { loadIssueContext } from "@/lib/server/issue-context";
import { isManagementRole } from "@/lib/roles";
import { extensionForMime, resolveAttachmentKind, maxBytesForKind } from "@/lib/attachments";

const BUCKET = "room-attachments";
const OFFLINE_ACTION = "offline_session_recorded";
const MAX_PHOTOS = 8;

type Admin = ReturnType<typeof createAdminClient>;

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function asText(value: unknown, fallback = ""): string {
  return typeof value === "string" && value.trim() ? value.trim() : fallback;
}

/** 线下补录：照片存私有 bucket，结构化事实写 audit_logs，并在议见厅留一条系统记录。 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const context = await loadIssueContext(id);
  if (!context) {
    return NextResponse.json({ error: "UNAUTHORIZED_OR_NOT_FOUND" }, { status: 401 });
  }
  if (!context.isHost && !isManagementRole(context.role)) {
    return NextResponse.json(
      { error: "FORBIDDEN", message: "只有主持人、居委会或物业可以补录线下议事" },
      { status: 403 }
    );
  }

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return NextResponse.json({ error: "INVALID_MULTIPART_FORM" }, { status: 400 });
  }

  const files = form
    .getAll("photos")
    .filter((item): item is File => item instanceof File && item.size > 0)
    .slice(0, MAX_PHOTOS);
  const signaturePath = asText(form.get("signature_path"));
  if (files.length === 0 && !signaturePath) {
    return NextResponse.json(
      { error: "EVIDENCE_REQUIRED", message: "请至少上传一张线下会议照片或纸质签字表照片" },
      { status: 400 }
    );
  }

  for (const file of files) {
    const kind = resolveAttachmentKind(file.type);
    if (kind !== "image") {
      return NextResponse.json(
        { error: "UNSUPPORTED_IMAGE_TYPE", message: "线下证据仅支持 JPG/PNG/WebP/GIF 图片" },
        { status: 400 }
      );
    }
    if (file.size > maxBytesForKind("image")) {
      return NextResponse.json({ error: "IMAGE_TOO_LARGE", message: "单张图片不能超过 10MB" }, { status: 400 });
    }
  }

  const signedCountRaw = Number(form.get("signed_count"));
  const signedCount = Number.isFinite(signedCountRaw) ? Math.round(signedCountRaw) : 0;
  if (signedCount < 0 || signedCount > 5000) {
    return NextResponse.json({ error: "INVALID_SIGNED_COUNT", message: "签字人数需在 0–5000 之间" }, { status: 400 });
  }

  const heldAtRaw = asText(form.get("held_at"));
  const heldAtDate = heldAtRaw ? new Date(heldAtRaw) : new Date();
  if (Number.isNaN(heldAtDate.getTime())) {
    return NextResponse.json({ error: "INVALID_HELD_AT", message: "会议日期格式不正确" }, { status: 400 });
  }
  const heldAt = heldAtDate.toISOString();
  const notes = asText(form.get("notes")).slice(0, 500);
  const aiScanned = asText(form.get("ai_scanned")) === "true";

  const admin = createAdminClient();
  const uploaded: string[] = [];
  const photos: string[] = [];

  for (const file of files) {
    const extension = extensionForMime(file.type);
    if (!extension) continue;
    const path = `${id}/offline/${Date.now()}-${crypto.randomUUID()}.${extension}`;
    const { error } = await admin.storage.from(BUCKET).upload(path, file, { contentType: file.type, upsert: false });
    if (error) {
      if (uploaded.length > 0) await admin.storage.from(BUCKET).remove(uploaded);
      return NextResponse.json(
        { error: "UPLOAD_FAILED", message: `照片上传失败：${error.message}` },
        { status: 500 }
      );
    }
    uploaded.push(path);
    photos.push(path);
  }
  if (signaturePath) {
    if (!signaturePath.startsWith(`${id}/offline/`)) {
      return NextResponse.json({ error: "INVALID_SIGNATURE_PATH" }, { status: 400 });
    }
    photos.push(signaturePath);
  }

  const { data: message } = await admin
    .from("room_messages")
    .insert({
      issue_id: id,
      sender_id: context.userId,
      message_type: "system",
      body: `线下议事补录：${heldAtDate.toLocaleDateString("zh-CN")}，现场签字 ${signedCount} 人，照片 ${
        photos.length
      } 张。${notes ? `\n${notes}` : ""}`,
      payload: {
        kind: "offline_session",
        author_name: `${context.displayName}（主持人）`,
        official: true,
        held_at: heldAt,
        signed_count: signedCount,
        photos,
        notes: notes || null,
        ai_scanned: aiScanned,
      },
    })
    .select("id")
    .single();

  const { data: log, error } = await admin
    .from("audit_logs")
    .insert({
      actor_id: context.userId,
      action: OFFLINE_ACTION,
      target_type: "issue",
      target_id: id,
      metadata: {
        held_at: heldAt,
        signed_count: signedCount,
        photos,
        notes: notes || null,
        recorder_name: context.displayName,
        ai_scanned: aiScanned,
        message_id: message?.id ?? null,
      },
    })
    .select("id, created_at")
    .single();

  if (error) {
    if (uploaded.length > 0) await admin.storage.from(BUCKET).remove(uploaded);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  const urls = await signPhotos(admin, photos);
  return NextResponse.json(
    {
      record: {
        id: log.id as string,
        held_at: heldAt,
        signed_count: signedCount,
        notes: notes || null,
        recorder_name: context.displayName,
        created_at: log.created_at as string,
        ai_scanned: aiScanned,
        photos: photos.map((path) => ({ path, url: urls[path] ?? null })),
      },
    },
    { status: 201 }
  );
}

async function signPhotos(admin: Admin, photos: string[]): Promise<Record<string, string>> {
  if (photos.length === 0) return {};
  const { data } = await admin.storage.from(BUCKET).createSignedUrls(photos.slice(0, 24), 60 * 60);
  const map: Record<string, string> = {};
  for (const item of data ?? []) {
    if (item.path && item.signedUrl) map[item.path] = item.signedUrl;
  }
  return map;
}

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const context = await loadIssueContext(id);
  if (!context) {
    return NextResponse.json({ error: "UNAUTHORIZED_OR_NOT_FOUND" }, { status: 401 });
  }

  const admin = createAdminClient();
  const { data } = await admin
    .from("audit_logs")
    .select("id, metadata, created_at")
    .eq("action", OFFLINE_ACTION)
    .eq("target_type", "issue")
    .eq("target_id", id)
    .order("created_at", { ascending: true })
    .limit(100);

  const rows = (data ?? []).map((row) => {
    const metadata = record(row.metadata);
    return {
      id: row.id as string,
      held_at: asText(metadata.held_at) || (row.created_at as string),
      signed_count: Number(metadata.signed_count) || 0,
      notes: asText(metadata.notes) || null,
      recorder_name: asText(metadata.recorder_name) || null,
      created_at: row.created_at as string,
      ai_scanned: metadata.ai_scanned === true,
      photos: Array.isArray(metadata.photos)
        ? (metadata.photos as unknown[]).filter((item): item is string => typeof item === "string")
        : [],
    };
  });

  const urls = await signPhotos(admin, rows.flatMap((row) => row.photos));

  return NextResponse.json({
    records: rows.map((row) => ({
      ...row,
      photos: row.photos.map((path) => ({ path, url: urls[path] ?? null })),
    })),
    can_record: context.isHost || isManagementRole(context.role),
  });
}
