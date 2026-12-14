/**
 * 第五十八阶段：拍照即报事。
 * 纯函数层负责“识别结果收敛”与“一键生成议题”的草稿，保证模型不稳定时也有可用的规则结果。
 * 铁律：只描述照片里看得见的事实，不判断责任、不评价对错、不猜测住户身份。
 */

import { TEMPLATE_TYPES, type TemplateType } from "./types/db.ts";

export interface PhotoIssueType {
  id: string;
  label: string;
  template: TemplateType;
  keywords: string[];
}

export const PHOTO_ISSUE_TYPES: PhotoIssueType[] = [
  {
    id: "leak",
    label: "漏水渗水",
    template: "public_repair",
    keywords: ["漏水", "渗水", "积水", "滴水", "管道", "爆管", "水渍", "天花板", "墙面"],
  },
  {
    id: "clutter",
    label: "乱堆物",
    template: "behavior_norms",
    keywords: ["堆放", "杂物", "纸箱", "垃圾堆", "占用", "楼道", "家具"],
  },
  {
    id: "fire_block",
    label: "消防通道堵塞",
    template: "public_repair",
    keywords: ["消防", "通道", "堵", "安全出口", "电动车", "充电"],
  },
  {
    id: "facility",
    label: "公共设施损坏",
    template: "public_repair",
    keywords: ["损坏", "坏了", "路灯", "门禁", "健身器材", "井盖", "电梯", "栏杆", "玻璃"],
  },
  {
    id: "sanitation",
    label: "环境卫生",
    template: "behavior_norms",
    keywords: ["卫生", "异味", "臭", "油污", "污水", "脏", "蚊虫"],
  },
  {
    id: "parking",
    label: "车辆乱停",
    template: "resource_allocation",
    keywords: ["停车", "占位", "车位", "乱停", "车辆", "地锁"],
  },
  {
    id: "other",
    label: "现场问题",
    template: "public_repair",
    keywords: [],
  },
];

export type PhotoSeverity = "low" | "medium" | "high";

export interface PhotoAnalysis {
  issue_type: string;
  template_type: TemplateType;
  severity: PhotoSeverity;
  /** 一句话描述照片里看见的事实 */
  summary: string;
  /** 建议的议题标题（不超过 40 字） */
  suggested_title: string;
  source: "ai" | "rule";
}

function typeById(value: string): PhotoIssueType | null {
  const key = value.trim();
  if (!key) return null;
  return (
    PHOTO_ISSUE_TYPES.find((item) => item.id === key || item.label === key) ?? null
  );
}

/** 只有出现在白名单里的模板才允许写入议题，避免模型给出非法模板 */
function safeTemplate(value: unknown): TemplateType | null {
  return typeof value === "string" && TEMPLATE_TYPES.includes(value as TemplateType)
    ? (value as TemplateType)
    : null;
}

function cleanText(value: unknown, max: number): string {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "";
}

export function guessPhotoIssueType(caption: string): PhotoIssueType {
  const text = (caption ?? "").toLowerCase();
  let best: { type: PhotoIssueType; hits: number } | null = null;
  for (const type of PHOTO_ISSUE_TYPES) {
    const hits = type.keywords.filter((word) => text.includes(word)).length;
    if (hits > 0 && (!best || hits > best.hits)) best = { type, hits };
  }
  return best?.type ?? PHOTO_ISSUE_TYPES[PHOTO_ISSUE_TYPES.length - 1];
}

/** 规则兜底：用用户自己写的图注猜类型，猜不到就如实说“现场问题” */
export function buildPhotoFallback(caption: string): PhotoAnalysis {
  const type = guessPhotoIssueType(caption);
  const cleanCaption = cleanText(caption, 60);
  return {
    issue_type: type.label,
    template_type: type.template,
    severity: "medium",
    summary: cleanCaption ? `照片与这段说明有关：${cleanCaption}` : "照片记录了一处现场情况，具体位置还需要补充。",
    suggested_title: `${type.label}：请补充具体位置`,
    source: "rule",
  };
}

/**
 * 收敛视觉模型输出：类型必须落在白名单，严重度只允许三档，标题与描述做长度限制。
 * 返回 null 表示输出不可用，调用方应改用规则兜底。
 */
export function normalizePhotoAnalysis(raw: unknown, caption = ""): PhotoAnalysis | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const record = raw as Record<string, unknown>;
  const type = typeById(String(record.issue_type ?? "")) ?? null;
  const summary = cleanText(record.summary, 90);
  if (!type || !summary) return null;
  const title = cleanText(record.suggested_title, 40) || `${type.label}：请补充具体位置`;
  const severity =
    record.severity === "high" || record.severity === "low" || record.severity === "medium"
      ? (record.severity as PhotoSeverity)
      : "medium";
  return {
    issue_type: type.label,
    template_type: safeTemplate(record.template_type) ?? type.template,
    severity,
    summary,
    suggested_title: title,
    source: "ai",
  };
}

/** 一键生成议题的草稿：描述里保留照片来源与图注，避免丢掉原始证据线索 */
export function photoIssueDraft(analysis: PhotoAnalysis, caption = "") {
  const cleanCaption = cleanText(caption, 160);
  const description = [
    analysis.summary,
    cleanCaption && !analysis.summary.includes(cleanCaption) ? `发图人补充：${cleanCaption}` : "",
    "（来源：议见厅现场照片，已作为证据留档；具体位置与影响范围请在议题塑形阶段补充。）",
  ]
    .filter(Boolean)
    .join("\n");
  return {
    title: analysis.suggested_title,
    description,
    template_type: analysis.template_type,
  };
}

/** 小议识别后的第一句话：只陈述识别结果，再问是否要建议题 */
export function photoIssueReplyText(analysis: PhotoAnalysis): string {
  return `我识别到这是一张【${analysis.issue_type}】的照片。需要我帮你整理成正式议题吗？`;
}

export interface PhotoIssueCard {
  analysis: PhotoAnalysis;
  attachment_message_id: string;
  reply: string;
  draft: { title: string; description: string; template_type: TemplateType };
}

export function buildPhotoIssueCard(input: {
  analysis: PhotoAnalysis;
  attachmentMessageId: string;
  caption?: string;
}): PhotoIssueCard {
  return {
    analysis: input.analysis,
    attachment_message_id: input.attachmentMessageId,
    reply: photoIssueReplyText(input.analysis),
    draft: photoIssueDraft(input.analysis, input.caption ?? ""),
  };
}
