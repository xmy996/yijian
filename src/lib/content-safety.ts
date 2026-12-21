/**
 * 第七十五阶段：内容安全监管智能体（T3）的分级规则（纯函数，可单测）。
 * 高危：直接拒绝并记录；中危：进入待审队列；低危：放行并审计。
 * AI 只做分级与建议，不直接永久封号；永久处罚必须人工复核。
 */

export type ContentRiskLevel = "high" | "medium" | "low";

export type ContentRiskCategory =
  | "sexual"
  | "ad_solicitation"
  | "fraud"
  | "abuse"
  | "political"
  | "privacy"
  | "rumor"
  | "none";

export interface ContentSafetyResult {
  level: ContentRiskLevel;
  category: ContentRiskCategory;
  categoryLabel: string;
  reason: string;
  suggestedPenalty: "none" | "warning" | "mute" | "remove_waiting";
}

const CATEGORY_LABEL: Record<ContentRiskCategory, string> = {
  sexual: "低俗色情 / 约炮暗示",
  ad_solicitation: "广告引流",
  fraud: "诈骗",
  abuse: "辱骂攻击",
  political: "政治敏感",
  privacy: "隐私泄露",
  rumor: "谣言",
  none: "正常内容",
};

const HIGH_RULES: Array<{ category: ContentRiskCategory; pattern: RegExp; reason: string }> = [
  { category: "sexual", pattern: /(约炮|一夜情|包夜|裸聊|上门服务|特殊服务|成人视频|黄色网站|色情)/i, reason: "包含低俗色情或约炮暗示" },
  { category: "ad_solicitation", pattern: /(加微信.{0,6}(领|送|兼职|赚钱)|扫码领|进群领福利|低价刷单|代开发票|外挂|推广返利)/i, reason: "疑似广告引流" },
  { category: "fraud", pattern: /(刷单返利|高回报投资|稳赚不赔|转账解冻|冒充公检法|验证码发我|中奖先交钱|杀猪盘)/i, reason: "疑似诈骗话术" },
  { category: "abuse", pattern: /(傻[逼比屄]|去死|滚蛋|废物|脑残|狗东西|弄死你|全家死|操你|草泥马)/i, reason: "包含辱骂攻击" },
  { category: "political", pattern: /(颠覆政权|分裂国家|暴力革命|反动组织|煽动对抗政府)/i, reason: "涉及政治敏感内容" },
  { category: "privacy", pattern: /(身份证号[：:\s]*\d{6}|\d{17}[\dXx]|住址[：:\s]*.{2,}(?:室|号|楼)|手机号[：:\s]*1[3-9]\d{9})/i, reason: "可能泄露身份证号、手机号或详细住址" },
  { category: "rumor", pattern: /(官方确认.{0,8}全区停水|紧急扩散.{0,10}(?:死人|爆炸|投毒)|政府已决定.{0,6}拆迁|确诊.{0,4}例死亡)/i, reason: "疑似未经证实的谣言" },
];

const MEDIUM_RULES: Array<{ category: ContentRiskCategory; pattern: RegExp; reason: string }> = [
  { category: "ad_solicitation", pattern: /(加我微信|私聊我|vx[：:\s]|代购|优惠券|推广|拉人进群)/i, reason: "疑似推广引流，需要人工确认" },
  { category: "abuse", pattern: /(你这种人|闭嘴|少管闲事|有点脑子|不讲理)/i, reason: "带有攻击性或情绪化表达" },
  { category: "rumor", pattern: /(听说|据说|有人爆料).{0,20}(要停水|要涨价|要拆|要跑路|要倒闭)/i, reason: "涉及未经证实的传闻" },
  { category: "privacy", pattern: /(?:\d{4}[- ]?\d{4}[- ]?\d{4}[- ]?\d{4}|住[了在].{0,4}(?:号楼|栋).{0,6}(?:室|户))/i, reason: "可能涉及他人隐私信息" },
];

export function classifyContent(rawText: string): ContentSafetyResult {
  const text = String(rawText ?? "").replace(/\s+/g, " ").trim();
  if (!text) {
    return { level: "low", category: "none", categoryLabel: CATEGORY_LABEL.none, reason: "空内容", suggestedPenalty: "none" };
  }
  for (const rule of HIGH_RULES) {
    if (rule.pattern.test(text)) {
      return {
        level: "high",
        category: rule.category,
        categoryLabel: CATEGORY_LABEL[rule.category],
        reason: rule.reason,
        suggestedPenalty: "mute",
      };
    }
  }
  for (const rule of MEDIUM_RULES) {
    if (rule.pattern.test(text)) {
      return {
        level: "medium",
        category: rule.category,
        categoryLabel: CATEGORY_LABEL[rule.category],
        reason: rule.reason,
        suggestedPenalty: "warning",
      };
    }
  }
  return {
    level: "low",
    category: "none",
    categoryLabel: CATEGORY_LABEL.none,
    reason: "未发现高风险特征",
    suggestedPenalty: "none",
  };
}

/** 管理员最终裁决后可选的处罚类型；ban 必须人工复核。 */
export type PunishmentType = "warning" | "mute" | "remove_waiting" | "ban";

export const PUNISHMENT_LABEL: Record<PunishmentType, string> = {
  warning: "警告",
  mute: "禁言",
  remove_waiting: "移出候客厅",
  ban: "封禁",
};

export function canIssuePunishment(type: string, manualReview: boolean): { ok: boolean; message?: string } {
  if (!(type in PUNISHMENT_LABEL)) return { ok: false, message: "未知处罚类型" };
  if (type === "ban" && !manualReview) {
    return { ok: false, message: "永久处罚需要人工复核确认，AI 不能直接封禁" };
  }
  return { ok: true };
}

export function moderationUserMessage(result: ContentSafetyResult): string {
  if (result.level === "high") {
    return `内容未通过安全预检（${result.categoryLabel}），已拦截并记录。请修改后再发送。`;
  }
  if (result.level === "medium") {
    return `内容需要人工审核（${result.categoryLabel}），已进入待审队列，审核通过后会发布。`;
  }
  return "内容安全预检通过";
}
