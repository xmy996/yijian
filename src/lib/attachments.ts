/**
 * 议见厅富媒体附件（纯函数，客户端/服务端共用）：
 * 图片与文件都存私有 Storage，前端只拿到服务端转发地址。
 */

export type AttachmentKind = "image" | "file";

export const ROOM_IMAGE_MAX_BYTES = 10 * 1024 * 1024;
export const ROOM_FILE_MAX_BYTES = 20 * 1024 * 1024;

/** mime → 存储扩展名（同时充当白名单） */
export const IMAGE_MIME_EXTENSIONS: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
};

export const FILE_MIME_EXTENSIONS: Record<string, string> = {
  "application/pdf": "pdf",
  "text/plain": "txt",
  "text/csv": "csv",
  "application/msword": "doc",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
  "application/vnd.ms-excel": "xls",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "xlsx",
};

export interface AttachmentMeta {
  path: string;
  name: string;
  size: number;
  mime: string;
  kind: AttachmentKind;
  /** 仅乐观更新时存在：本地 blob 预览地址，服务端不落库 */
  local_url?: string;
}

export function resolveAttachmentKind(mime: string): AttachmentKind | null {
  const value = (mime ?? "").toLowerCase();
  if (IMAGE_MIME_EXTENSIONS[value]) return "image";
  if (FILE_MIME_EXTENSIONS[value]) return "file";
  return null;
}

export function extensionForMime(mime: string): string | null {
  const value = (mime ?? "").toLowerCase();
  return IMAGE_MIME_EXTENSIONS[value] ?? FILE_MIME_EXTENSIONS[value] ?? null;
}

export function maxBytesForKind(kind: AttachmentKind): number {
  return kind === "image" ? ROOM_IMAGE_MAX_BYTES : ROOM_FILE_MAX_BYTES;
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 KB";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes < 10 * 1024 ? 1 : 0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** 服务端转发地址：下载时带 download=1，浏览器按附件保存 */
export function attachmentUrl(issueId: string, messageId: string, download = false): string {
  return `/api/issues/${issueId}/attachments/${messageId}${download ? "?download=1" : ""}`;
}

/** 从消息 payload 中还原附件元信息；字段不完整时返回 null，由前端降级为纯文本。 */
export function attachmentFromPayload(payload: unknown): AttachmentMeta | null {
  if (!payload || typeof payload !== "object") return null;
  const raw = (payload as Record<string, unknown>).attachment;
  if (!raw || typeof raw !== "object") return null;
  const value = raw as Record<string, unknown>;
  const path = typeof value.path === "string" ? value.path : "";
  const name = typeof value.name === "string" ? value.name : "";
  const mime = typeof value.mime === "string" ? value.mime : "";
  const size = typeof value.size === "number" ? value.size : 0;
  const kind = value.kind === "image" || value.kind === "file" ? value.kind : resolveAttachmentKind(mime);
  if (!name || !kind) return null;
  // 乐观更新阶段还没有 Storage 路径，允许 path 为空但必须带本地预览地址
  const localUrl = typeof value.local_url === "string" ? value.local_url : undefined;
  if (!path && !localUrl) return null;
  return { path, name, size, mime, kind, local_url: localUrl };
}

/** 前端预校验：返回错误文案，通过时返回 null */
export function validateAttachment(file: { name: string; size: number; type: string }): string | null {
  const kind = resolveAttachmentKind(file.type);
  if (!kind) {
    return `暂不支持 ${file.type || "该"} 格式，图片支持 JPG/PNG/WebP/GIF，文件支持 PDF/Word/Excel/TXT/CSV`;
  }
  const limit = maxBytesForKind(kind);
  if (file.size <= 0) return "文件内容为空，请重新选择";
  if (file.size > limit) {
    return `文件不能超过 ${formatFileSize(limit)}，当前 ${formatFileSize(file.size)}`;
  }
  return null;
}
