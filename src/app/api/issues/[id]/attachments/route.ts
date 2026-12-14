import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { loadIssueContext } from "@/lib/server/issue-context";
import { checkMessagePolicy } from "@/lib/message-policy";
import { isUserMuted } from "@/lib/server/moderation-store";
import { maybeInterveneOnTension } from "@/lib/server/host-messages";
import { analyzeRoomPhoto } from "@/lib/server/photo-intake";
import {
  extensionForMime,
  maxBytesForKind,
  resolveAttachmentKind,
  type AttachmentMeta,
} from "@/lib/attachments";

const ROOM_ATTACHMENT_BUCKET = "room-attachments";
const MAX_CAPTION = 300;

/**
 * 第四十三阶段：议见厅发送图片 / 文件。
 * 附件写入私有 bucket，消息只保存元信息；浏览器通过 /api/issues/[id]/attachments/[messageId] 读取。
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const context = await loadIssueContext(id);
  if (!context) {
    return NextResponse.json({ error: "UNAUTHORIZED_OR_NOT_FOUND", message: "请先登录并加入议题" }, { status: 401 });
  }

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return NextResponse.json({ error: "INVALID_MULTIPART_FORM", message: "附件上传格式不正确" }, { status: 400 });
  }

  const file = form.get("file");
  if (!(file instanceof File)) {
    return NextResponse.json({ error: "FILE_REQUIRED", message: "请选择要发送的图片或文件" }, { status: 400 });
  }

  const policy = checkMessagePolicy({
    messageType: "attachment",
    stage: context.issue.current_stage,
    isMember: context.isMember,
    isHost: context.isHost,
    role: context.role,
  });
  if (!policy.ok) {
    return NextResponse.json({ error: policy.code, message: policy.message }, { status: policy.status });
  }

  const kind = resolveAttachmentKind(file.type);
  const extension = extensionForMime(file.type);
  if (!kind || !extension) {
    return NextResponse.json(
      {
        error: "UNSUPPORTED_ATTACHMENT_TYPE",
        message: "暂不支持该格式：图片请用 JPG/PNG/WebP/GIF，文件请用 PDF/Word/Excel/TXT/CSV",
      },
      { status: 400 }
    );
  }

  const limit = maxBytesForKind(kind);
  if (file.size <= 0 || file.size > limit) {
    return NextResponse.json(
      {
        error: "ATTACHMENT_TOO_LARGE",
        message: `附件需大于 0 且不超过 ${Math.round(limit / (1024 * 1024))}MB`,
      },
      { status: 400 }
    );
  }

  const rawCaption = form.get("caption");
  const caption = typeof rawCaption === "string" ? rawCaption.replace(/\s+/g, " ").trim().slice(0, MAX_CAPTION) : "";
  const displayName = (file.name || "附件").replace(/[\\/:*?"<>|]/g, "_").slice(0, 120);

  const admin = createAdminClient();
  if (await isUserMuted(admin, id, context.userId)) {
    return NextResponse.json(
      { error: "MUTED", message: "你已被主持人设为只读，暂时不能发送附件" },
      { status: 403 }
    );
  }

  const storagePath = `${id}/${Date.now()}-${crypto.randomUUID()}.${extension}`;
  const { error: uploadError } = await admin.storage
    .from(ROOM_ATTACHMENT_BUCKET)
    .upload(storagePath, file, { contentType: file.type, upsert: false });
  if (uploadError) {
    return NextResponse.json(
      {
        error: "ATTACHMENT_UPLOAD_FAILED",
        message: `附件上传失败：${uploadError.message}。请确认已执行 0010_rich_media.sql。`,
      },
      { status: 500 }
    );
  }

  const attachment: AttachmentMeta = {
    path: storagePath,
    name: displayName,
    size: file.size,
    mime: file.type,
    kind,
  };

  const { data: message, error } = await admin
    .from("room_messages")
    .insert({
      issue_id: id,
      sender_id: context.userId,
      message_type: "attachment",
      body: caption || displayName,
      payload: {
        kind: "attachment",
        attachment: { path: storagePath, name: displayName, size: file.size, mime: file.type, kind },
        author_name: context.displayName,
      },
    })
    .select()
    .single();

  if (error) {
    await admin.storage.from(ROOM_ATTACHMENT_BUCKET).remove([storagePath]);
    const frozen = error.message.includes("ISSUE_FROZEN_READ_ONLY");
    return NextResponse.json(
      {
        error: frozen ? "ISSUE_FROZEN" : "MESSAGE_INSERT_FAILED",
        message: frozen ? "议题已冻结，当前只能发送系统消息" : error.message,
      },
      { status: frozen ? 409 : 400 }
    );
  }

  await admin.from("audit_logs").insert({
    actor_id: context.userId,
    action: "room_attachment_sent",
    target_type: "issue",
    target_id: id,
    metadata: {
      message_id: message.id,
      bucket: ROOM_ATTACHMENT_BUCKET,
      storage_path: storagePath,
      mime_type: file.type,
      size_bytes: file.size,
      kind,
    },
  });

  const hostMessage = await maybeInterveneOnTension(
    admin,
    id,
    (context.issue.created_by as string | null) ?? null
  );

  // 第五十八阶段：拍照即报事——图片自动识别，由小议发一张“要不要建议题”的识别卡
  let photoMessage: Record<string, unknown> | null = null;
  if (kind === "image") {
    try {
      const analyzed = await analyzeRoomPhoto(admin, {
        issueId: id,
        hostId: (context.issue.created_by as string | null) ?? context.userId,
        communityId: context.communityId,
        storagePath,
        attachmentMessageId: message.id as string,
        caption,
      });
      photoMessage = analyzed.message;
    } catch {
      photoMessage = null;
    }
  }

  return NextResponse.json({ message, host_message: hostMessage, photo_message: photoMessage }, { status: 201 });
}
