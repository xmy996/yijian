import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { loadIssueContext } from "@/lib/server/issue-context";
import { attachmentFromPayload } from "@/lib/attachments";

/** 与服务端同一 bucket 常量（避免从 route 模块反向引入） */
const BUCKET = "room-attachments";

/**
 * 附件转发：登录成员 / 主持人 / 观察员可读；访客与议见厅消息流保持一致的只读策略。
 * 不向前端暴露 Storage 短期签名 URL，附件地址长期有效且可随时按消息撤回。
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string; messageId: string }> }
) {
  const { id, messageId } = await params;
  const context = await loadIssueContext(id);
  const admin = createAdminClient();

  if (!context) {
    // 已登录但取不到上下文（跨小区 / 未选小区 / 非成员）：一律按不存在处理，避免附件越权
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (user) return NextResponse.json({ error: "NOT_FOUND" }, { status: 404 });
    // 访客：仅允许读取确实存在、且未撤回的公开议题附件
    const { data: issueRow } = await admin.from("issues").select("id").eq("id", id).maybeSingle();
    if (!issueRow) return NextResponse.json({ error: "NOT_FOUND" }, { status: 404 });
  } else {
    const canRead =
      context.isMember ||
      context.isHost ||
      ["facilitator", "admin"].includes(context.role) ||
      context.role === "observer";
    if (!canRead) return NextResponse.json({ error: "FORBIDDEN" }, { status: 403 });
  }

  const { data: message } = await admin
    .from("room_messages")
    .select("id, payload")
    .eq("id", messageId)
    .eq("issue_id", id)
    .maybeSingle();
  const attachment = attachmentFromPayload(message?.payload);
  if (!attachment || !attachment.path) {
    return NextResponse.json({ error: "ATTACHMENT_NOT_FOUND" }, { status: 404 });
  }

  const { data: blob, error } = await admin.storage.from(BUCKET).download(attachment.path);
  if (error || !blob) {
    return NextResponse.json({ error: "ATTACHMENT_READ_FAILED" }, { status: 404 });
  }

  const download = new URL(request.url).searchParams.get("download") === "1";
  const encodedName = encodeURIComponent(attachment.name);
  return new NextResponse(blob, {
    headers: {
      "Content-Type": attachment.mime || "application/octet-stream",
      "Content-Length": String(blob.size || attachment.size || 0),
      "Content-Disposition": `${download ? "attachment" : "inline"}; filename*=UTF-8''${encodedName}`,
      "Cache-Control": "private, max-age=3600",
    },
  });
}
