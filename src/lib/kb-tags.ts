import type { KbLayer } from "@/lib/kb";

export interface KbTab {
  value: KbLayer;
  label: string;
  description: string;
}

/** 智库三个 Tab：与知识库三层一一对应，文案面向居民。 */
export const KB_TABS: KbTab[] = [
  { value: "normative", label: "法律法规", description: "能不能做、边界在哪" },
  { value: "case", label: "他山之石", description: "别人怎么做过、效果如何" },
  { value: "procedural", label: "议事程序", description: "什么算有结果、怎么算谈拢" },
];

export const KB_LAYER_LABEL: Record<string, string> = {
  normative: "法律法规",
  case: "他山之石",
  procedural: "议事程序",
};

const TOPIC_TAGS: Array<{ tag: string; keywords: string[] }> = [
  { tag: "加装电梯", keywords: ["电梯"] },
  { tag: "停车位", keywords: ["停车", "车位"] },
  { tag: "高空抛物", keywords: ["高空抛物", "坠物"] },
  { tag: "物业纠纷", keywords: ["物业费", "物业服务", "物业纠纷"] },
  { tag: "噪音", keywords: ["噪音", "噪声", "扰民"] },
  { tag: "养宠", keywords: ["养宠", "宠物", "遛狗"] },
  { tag: "维修基金", keywords: ["维修基金", "公共维修"] },
  { tag: "充电桩", keywords: ["充电桩", "电动车"] },
  { tag: "公共空间", keywords: ["公共空间", "楼道", "绿地"] },
  { tag: "租户", keywords: ["租户", "承租人"] },
];

function outcomeTag(text: string): string {
  if (/(失败|未达成|搁置|流局|告吹|没谈拢)/.test(text)) return "失败复盘";
  if (/(成功|达成|通过|落地|签约)/.test(text)) return "成功案例";
  return "折中方案";
}

/**
 * 案例层卡片的主题标签：从标题与正文里提取本地社区最关心的关键词。
 * 纯规则、可预测，不调用模型，避免给案例贴错“结论性”标签。
 */
export function deriveCaseTags(entry: { title: string; content?: string | null }): string[] {
  const text = `${entry.title} ${entry.content ?? ""}`;
  const tags: string[] = [];
  for (const topic of TOPIC_TAGS) {
    if (topic.keywords.some((keyword) => text.includes(keyword))) tags.push(topic.tag);
    if (tags.length >= 3) break;
  }
  tags.push(outcomeTag(text));
  return Array.from(new Set(tags)).slice(0, 4);
}

/** 卡片摘要：截断正文但保留完整句子边界，避免出现半句话。 */
export function summarizeContent(content: string | null | undefined, max = 96): string {
  const text = (content ?? "").replace(/\s+/g, " ").trim();
  if (!text) return "";
  if (text.length <= max) return text;
  const slice = text.slice(0, max);
  const lastStop = Math.max(slice.lastIndexOf("。"), slice.lastIndexOf("；"), slice.lastIndexOf("，"));
  return `${slice.slice(0, lastStop > max * 0.5 ? lastStop : max)}…`;
}
