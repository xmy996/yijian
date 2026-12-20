import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { loadIssueContext } from "@/lib/server/issue-context";
import { isManagementRole } from "@/lib/roles";
import { guardAiRequest } from "@/lib/server/ai-quota";
import { chatJsonDetailed } from "@/lib/llm";
import { extensionForMime, resolveAttachmentKind, maxBytesForKind } from "@/lib/attachments";

const BUCKET = "room-attachments";

const VISION_SYSTEM = [
  "你是社区纸质签字表的清点助手。",
  "你只做一件事：数出照片中可辨认的签名行数，作为线下会议参与人数的参考。",
  "严禁识别、转写或输出任何姓名、电话、身份证号、门牌号等个人信息。",
  "不要评价会议是否合法，不要判断签名真伪，不要补充照片里没有的内容。",
  '输出 JSON：{"signed_count": 数字, "confidence": "high"|"medium"|"low", "note": "一句话说明计数依据"}。',
  "如果照片不是签字表或无法辨认，signed_count 返回 0，并在 note 中说明原因。",
].join("\n");

/** 签字表辅助识别：上传照片 → 视觉模型清点签名行数 → 返回可人工复核的建议值。 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const context = await loadIssueContext(id);
  if (!context) {
    return NextResponse.json({ error: "UNAUTHORIZED_OR_NOT_FOUND" }, { status: 401 });
  }
  if (!context.isHost && !isManagementRole(context.role)) {
    return NextResponse.json(
      { error: "FORBIDDEN", message: "只有主持人、居委会或物业可以使用签字表识别" },
      { status: 403 }
    );
  }

  const limited = await guardAiRequest(context.userId);
  if (limited) return limited;

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return NextResponse.json({ error: "INVALID_MULTIPART_FORM" }, { status: 400 });
  }
  const file = form.get("signature");
  if (!(file instanceof File) || file.size <= 0) {
    return NextResponse.json({ error: "SIGNATURE_REQUIRED", message: "请上传纸质签字表照片" }, { status: 400 });
  }
  if (resolveAttachmentKind(file.type) !== "image") {
    return NextResponse.json(
      { error: "UNSUPPORTED_IMAGE_TYPE", message: "签字表照片仅支持 JPG/PNG/WebP/GIF" },
      { status: 400 }
    );
  }
  if (file.size > maxBytesForKind("image")) {
    return NextResponse.json({ error: "IMAGE_TOO_LARGE", message: "单张图片不能超过 10MB" }, { status: 400 });
  }
  const extension = extensionForMime(file.type);
  if (!extension) return NextResponse.json({ error: "UNSUPPORTED_IMAGE_TYPE" }, { status: 400 });

  const admin = createAdminClient();
  const path = `${id}/offline/${Date.now()}-${crypto.randomUUID()}.${extension}`;
  const { error: uploadError } = await admin.storage
    .from(BUCKET)
    .upload(path, file, { contentType: file.type, upsert: false });
  if (uploadError) {
    return NextResponse.json(
      { error: "UPLOAD_FAILED", message: `签字表上传失败：${uploadError.message}` },
      { status: 500 }
    );
  }

  const { data: signed } = await admin.storage.from(BUCKET).createSignedUrl(path, 600);
  if (!signed?.signedUrl) {
    await admin.storage.from(BUCKET).remove([path]);
    return NextResponse.json({ error: "SIGNED_URL_FAILED", message: "无法生成识别用的临时地址" }, { status: 500 });
  }

  const result = await chatJsonDetailed(
    VISION_SYSTEM,
    "请清点这张纸质签字表上的签名行数，只返回 JSON。",
    undefined,
    context.communityId,
    [signed.signedUrl]
  );

  if (!result.data) {
    return NextResponse.json({
      configured: result.configured,
      path,
      signed_count: null,
      confidence: null,
      note: null,
      message: result.notice ?? result.error ?? "识别失败，请手动填写现场签字人数",
    });
  }

  const rawCount = Number(result.data.signed_count);
  const signedCount = Number.isFinite(rawCount) ? Math.max(0, Math.min(5000, Math.round(rawCount))) : null;
  const confidence = ["high", "medium", "low"].includes(String(result.data.confidence))
    ? String(result.data.confidence)
    : "low";
  const note = typeof result.data.note === "string" ? result.data.note.slice(0, 160) : "";

  return NextResponse.json({
    configured: true,
    path,
    signed_count: signedCount,
    confidence,
    note,
    message: signedCount === null ? "未能识别出明确人数，请手动填写" : "识别结果仅供参考，请人工复核后再归档。",
  });
}
