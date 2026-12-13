/**
 * “小议”主动辅助的纯规则层。
 * 只识别意图、生成建议话术，不替用户表态、不判定对错。
 */

const OPPOSE = /(反对|不同意|不赞成|不接受|不太同意|不靠谱|看不惯)/;
const NEED_HELP = /(怎么(开口|说|提|讲|表达)|不好(意思|开口)|开不了口|不知道(怎么|该|如何)|不会(说|表达)|怕(伤|得罪)|委婉|得罪人|拉不下脸)/;

/** 用户表达了反对、但需要“怎么开口”的帮助 */
export function detectOppositionHelp(text: string): boolean {
  const value = text.trim();
  if (!value) return false;
  return OPPOSE.test(value) && NEED_HELP.test(value);
}

/** 简单的负面/反驳语气识别，用于判断“连续反驳、无进展” */
export function isNegativeUtterance(text: string): boolean {
  return OPPOSE.test(text.trim());
}

/** 把口语化反对整理成不伤和气的表达（仅供用户选用，不自动发送） */
export function buildSoftOpposition(text: string): string {
  const raw = text
    .trim()
    .replace(/^(我)?(想|要|就是)?(反对|不同意|不赞成|不接受)[，,。：:\s]*/, "")
    .trim();
  const concern = raw || "这件事推进得有点急，担心影响日常生活";
  return [
    `我想先说清楚：我不是不支持把事办好，只是有个顾虑——${concern}。`,
    "如果能在费用分摊、施工时间和后续维护上把边界说清楚，我愿意一起往下推进。",
    "大家看这样行不行？",
  ].join("\n");
}

/** 破局卡片文案：按议题模板点出最可能的卡点 */
export function buildBreakthroughLine(templateType?: string): string {
  const focus =
    templateType === "parking" || templateType === "resource_allocation"
      ? "车位分配和费用"
      : templateType === "public_funds"
        ? "钱从哪出、怎么分摊"
        : templateType === "pet" || templateType === "noise" || templateType === "behavior_norms"
          ? "边界怎么定、谁来监督"
          : "费用和时间安排";
  return `我听下来，大家的核心卡点都落在【${focus}】上。要不要我拉一张【利益量化滑块卡片】，各方在底线上各退一小步，先看看有没有交集？`;
}

/** 破局卡片节流：连续反驳达到阈值，且距离上次提醒超过冷却时间 */
export function shouldOfferBreakthrough(
  negativeStreak: number,
  lastOfferAt: number,
  now: number,
  cooldownMs = 5 * 60 * 1000
): boolean {
  return negativeStreak >= 2 && now - lastOfferAt >= cooldownMs;
}
