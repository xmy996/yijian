import type { createAdminClient } from "@/lib/supabase/admin";
import { chatJsonDetailed } from "@/lib/llm";
import {
  buildPhotoFallback,
  buildPhotoIssueCard,
  normalizePhotoAnalysis,
  type PhotoIssueCard,
} from "@/lib/photo-intake";
import { insertHostMessage } from "@/lib/server/host-messages";

type Admin = ReturnType<typeof createAdminClient>;

const ROOM_ATTACHMENT_BUCKET = "room-attachments";
const VISION_TIMEOUT_MS = 15000;

const SYSTEM_PROMPT = [
  "你是“议见”社区议事平台的现场照片识别助手。用户刚在议见厅发了一张现场照片。",
  "你的任务：只根据照片里看得见的内容，判断这属于哪一类社区现场问题，并给一句客观描述。",
  "铁律：",
  "1. 只描述可见事实（位置线索、物体、状态），不判断责任、不评价谁对谁错、不猜测住户身份。",
  "2. 看不清就如实说看不清，不要编造楼层、门牌、金额或政策依据。",
  "3. issue_type 只能从以下选项里选一个：漏水渗水 / 乱堆物 / 消防通道堵塞 / 公共设施损坏 / 环境卫生 / 车辆乱停 / 现场问题。",
  "4. suggested_title 是给居民确认的议题标题，必须是中性描述，不超过 40 字，不得带指责语气。",
  '输出 JSON：{"issue_type":"上述选项之一","severity":"low|medium|high","summary":"一句话客观描述，60字以内","suggested_title":"中性议题标题"}',
].join("\n");

/**
 * 拍照即报事：图片落库后自动做一次视觉识别，并由“小议”发一张识别卡。
 * 模型不可用、图片过大或社区未配置视觉模型时，退回图注关键词规则，绝不凭空编造。
 */
export async function analyzeRoomPhoto(
  admin: Admin,
  input: {
    issueId: string;
    hostId: string;
    communityId: string;
    storagePath: string;
    attachmentMessageId: string;
    caption: string;
  }
): Promise<{ message: Record<string, unknown> | null; card: PhotoIssueCard }> {
  let signedUrl: string | null = null;
  try {
    const { data } = await admin.storage
      .from(ROOM_ATTACHMENT_BUCKET)
      .createSignedUrl(input.storagePath, 600);
    signedUrl = data?.signedUrl ?? null;
  } catch {
    signedUrl = null;
  }

  let analysis = null;
  if (signedUrl) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), VISION_TIMEOUT_MS);
    try {
      const outcome = await chatJsonDetailed(
        SYSTEM_PROMPT,
        `用户发图时写的说明：${input.caption || "（未填写）"}\n请识别照片里的现场问题。`,
        controller.signal,
        input.communityId,
        [signedUrl]
      );
      analysis = normalizePhotoAnalysis(outcome.data, input.caption);
    } catch {
      analysis = null;
    } finally {
      clearTimeout(timer);
    }
  }
  if (!analysis) analysis = buildPhotoFallback(input.caption);

  const card = buildPhotoIssueCard({
    analysis,
    attachmentMessageId: input.attachmentMessageId,
    caption: input.caption,
  });

  const message = await insertHostMessage(admin, input.issueId, input.hostId, card.reply, "photo_issue", {
    photo: card.analysis,
    draft: card.draft,
    attachment_message_id: input.attachmentMessageId,
  });

  await admin.from("audit_logs").insert({
    actor_id: input.hostId,
    action: "room_photo_analyzed",
    target_type: "issue",
    target_id: input.issueId,
    metadata: {
      community_id: input.communityId,
      issue_type: card.analysis.issue_type,
      severity: card.analysis.severity,
      source: card.analysis.source,
    },
  });

  return { message: message as Record<string, unknown> | null, card };
}
