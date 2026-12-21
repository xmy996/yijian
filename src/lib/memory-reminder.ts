/**
 * 第七十四阶段：跨议题提醒的“真实记录匹配”纯函数。
 * 只引用用户真实留下的立场卡文本与新议题标题，绝不凭空补造未发生的记录。
 */

const CONCEPT_GROUPS: string[][] = [
  ["采光", "窗户", "窗", "挡光", "阳光", "光照"],
  ["电梯", "加装电梯", "井道"],
  ["停车", "车位", "车辆", "充电桩"],
  ["噪音", "噪声", "扰民", "广场舞", "喧哗"],
  ["维修", "修缮", "外墙", "漏水", "楼道", "门禁", "改造", "补漏"],
  ["费用", "分摊", "预算", "资金", "物业费", "维修基金", "公共收益"],
  ["宠物", "养宠", "狗", "猫"],
  ["安全", "消防", "通道", "无障碍", "卫生", "绿化", "垃圾"],
  ["邻里", "沟通", "协商", "互助", "矛盾"],
];

const STOPWORDS = new Set([
  "我们",
  "大家",
  "这个",
  "那个",
  "一个",
  "可以",
  "需要",
  "问题",
  "议题",
  "小区",
  "社区",
  "居民",
  "建议",
  "希望",
  "因为",
  "所以",
  "但是",
  "如果",
  "已经",
  "进行",
  "以及",
  "或者",
  "没有",
  "不是",
  "就是",
  "还是",
  "应该",
  "可能",
  "什么",
  "怎么",
  "如何",
  "关于",
  "对于",
  "通过",
  "解决",
  "方案",
  "保持",
  "支持",
  "同意",
]);

function cleanText(value: string): string {
  return (value ?? "").replace(/\s+/g, " ").trim();
}

/** 先找 2-4 字的真实重合片段，再找同一语义概念组（如 采光/窗户）。找不到返回 null。 */
export function findRealRecordOverlap(recordText: string, issueText: string): string | null {
  const record = cleanText(recordText);
  const issue = cleanText(issueText);
  if (!record || !issue) return null;

  for (const group of CONCEPT_GROUPS) {
    const inIssue = group.find((word) => issue.includes(word));
    const inRecord = group.find((word) => record.includes(word));
    if (inIssue && inRecord) return inIssue;
  }

  for (const size of [4, 3, 2]) {
    for (let index = 0; index + size <= issue.length; index += 1) {
      const token = issue.slice(index, index + size);
      if (!/^[\u4e00-\u9fa5A-Za-z0-9]+$/.test(token)) continue;
      if (STOPWORDS.has(token)) continue;
      if (record.includes(token)) return token;
    }
  }
  return null;
}

/** 截取真实记录中包含匹配词的短句，用于提醒里“引用原话”，不改写、不扩写。 */
export function realRecordExcerpt(recordText: string, overlap?: string | null): string {
  const text = cleanText(recordText);
  if (!text) return "";
  const index = overlap ? text.indexOf(overlap) : -1;
  const start = index >= 0 ? Math.max(0, index - 16) : 0;
  const slice = text.slice(start, start + 42);
  const prefix = start > 0 ? "…" : "";
  const suffix = start + 42 < text.length ? "…" : "";
  return `${prefix}${slice}${suffix}`;
}

/** 生成跨议题提醒正文：引用上次真实发言片段 + 新议题标题，不添加未发生的细节。 */
export function buildCrossIssueReminderText(input: {
  priorIssueTitle: string;
  recordText: string;
  issueTitle: string;
  overlap: string;
}): string {
  const excerpt = realRecordExcerpt(input.recordText, input.overlap);
  return `你之前在《${input.priorIssueTitle}》里提到「${excerpt}」，这次新议题《${input.issueTitle}》也涉及「${input.overlap}」。要不要我先帮你梳理相关事实，准备一张立场卡草稿？`;
}
