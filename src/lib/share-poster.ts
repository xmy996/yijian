/**
 * 《社区调停手记》分享长图的纯数据层。
 * 只负责组织可渲染内容与换行计算，不依赖浏览器，方便单元测试。
 */
import type { MediationStory } from "@/lib/mediation-story";

export const POSTER_WIDTH = 375;

export interface PosterModel {
  community_name: string;
  eyebrow: string;
  title: string;
  meta: string[];
  paragraphs: string[];
  closing: string;
  qr_url: string;
  watermark: string;
  footer_note: string;
}

export function buildPosterModel(
  story: MediationStory,
  options: { communityName?: string | null; qrUrl: string }
): PosterModel {
  const facts = story.facts;
  return {
    community_name: (options.communityName ?? "").trim() || "我们的社区",
    eyebrow: "议见 · 社区调停手记",
    title: story.title,
    meta: [
      "议事跨度 " + facts.duration_days + " 天",
      "立场卡 " + facts.position_card_count + " 份",
      "正式休会 " + facts.pause_count + " 次",
      "公开发言 " + facts.public_message_count + " 条",
    ],
    paragraphs: [...story.paragraphs],
    closing: story.closing,
    qr_url: options.qrUrl,
    watermark: "议见 · 直到谈拢",
    footer_note:
      "依据议见平台真实议事记录整理，AI 仅辅助成文。发布前请核对姓名与事实；未采纳的少数意见未被删除或弱化。",
  };
}

/**
 * 按字逐个测量换行。保留显式换行；标点不做复杂禁则，避免在小屏上出现极端断行。
 */
export function wrapText(text: string, maxWidth: number, measure: (value: string) => number): string[] {
  const lines: string[] = [];
  for (const rawLine of text.split("\n")) {
    if (!rawLine) {
      lines.push("");
      continue;
    }
    let current = "";
    for (const char of Array.from(rawLine)) {
      const next = current + char;
      if (current && measure(next) > maxWidth) {
        lines.push(current);
        current = char;
      } else {
        current = next;
      }
    }
    if (current) lines.push(current);
  }
  return lines;
}

/**
 * 首段支持首字下沉：第一行可用宽度更窄，后续行恢复整行宽度。
 */
export function wrapParagraphWithIndent(
  text: string,
  firstWidth: number,
  restWidth: number,
  measure: (value: string) => number
): string[] {
  const chars = Array.from(text);
  if (chars.length === 0) return [];
  const lines: string[] = [];
  let current = "";
  let width = firstWidth;
  for (const char of chars) {
    if (char === "\n") {
      lines.push(current);
      current = "";
      width = restWidth;
      continue;
    }
    const next = current + char;
    if (current && measure(next) > width) {
      lines.push(current);
      current = char;
      width = restWidth;
    } else {
      current = next;
    }
  }
  if (current) lines.push(current);
  return lines;
}

export function posterFileName(story: MediationStory): string {
  const safe = story.title.replace(/[\\/:*?"<>|\s]+/g, "-").slice(0, 40);
  return `社区调停手记-${safe || "未命名"}.png`;
}
