/**
 * 第五十八阶段：验真模式（公共维修必须带图）。
 * 由社区管理员在治理台开启；开启后，涉及公共维修的议题必须先有现场照片，
 * 才允许发布立场卡——只拦“没有证据的表态”，不改变议事规则本身。
 */

import type { CommunitySettings } from "./community-settings.ts";

/** 需要现场证据的议题模板：公共维修 + 历史遗留的加装电梯模板 */
export const PHOTO_EVIDENCE_TEMPLATES = new Set(["public_repair", "elevator"]);

export function isPhotoEvidenceRequired(
  settings: Pick<CommunitySettings, "require_photo_evidence"> | null | undefined,
  templateType: string | null | undefined
): boolean {
  if (!settings?.require_photo_evidence) return false;
  return Boolean(templateType && PHOTO_EVIDENCE_TEMPLATES.has(templateType));
}

export interface EvidenceGateInput {
  required: boolean;
  hasPhoto: boolean;
}

export type EvidenceGateResult =
  | { ok: true }
  | { ok: false; code: "EVIDENCE_REQUIRED"; message: string };

export const EVIDENCE_REQUIRED_MESSAGE =
  "本社区已开启【公共维修必须带图】：请先在议见厅发一张现场照片（漏水、破损、堵塞处），再发布立场卡。";

/** 发布前的最后一道闸：只判断“有没有现场照片”，不判断照片内容够不够好 */
export function evaluateEvidenceGate(input: EvidenceGateInput): EvidenceGateResult {
  if (!input.required || input.hasPhoto) return { ok: true };
  return { ok: false, code: "EVIDENCE_REQUIRED", message: EVIDENCE_REQUIRED_MESSAGE };
}
