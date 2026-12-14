export function cleanWizardAnswer(value: string): string {
  return value.trim().replace(/\s+/g, " ");
}

/** 模板只提供句式，方括号中的事实、立场和条件必须由用户亲自补全。 */
export function buildPositionTemplate(): string {
  return "我【同意 / 反对 / 有条件同意】______，因为______。只要满足______这一条件，我就愿意继续讨论并接受；如果______，我需要再商量。";
}

/**
 * 聊天结果只复述用户亲手回答的诉求和边界。
 * 不推测赞成或反对，也不编造金额、影响或额外条件。
 */
export function buildPositionWizardSummary(requestValue: string, boundaryValue: string): string {
  const request = cleanWizardAnswer(requestValue);
  const boundary = cleanWizardAnswer(boundaryValue);
  if (!request || !boundary) return "";
  return `我的主要诉求是：${request}。\n我的理由和具体影响是：${request}。\n我能接受的条件边界是：${boundary}。只要这一点写清楚，我就愿意继续讨论；最终是否接受完整方案，仍由我亲自确认。`;
}
