/**
 * 第六十阶段：AI 合规红线扫描。
 * 只做规则化风险识别：发现严重程序违规时拒绝导出红头纪要，并明确告知“可能无法生效”。
 * AI 不判断方案好坏，也不替代住建 / 司法部门的正式审查。
 */

export interface RedlineInput {
  templateType: string;
  /** 共识事项 + 同意条件 + 任务描述，合并后的文本 */
  texts: string[];
  ownerMemberCount: number;
  /** 实际参与确认 / 表决的业主人数 */
  ownerParticipantCount: number;
  budget: number | null;
  procurementQuoteCount: number;
}

export interface RedlineFinding {
  code: string;
  level: "block" | "warn";
  title: string;
  detail: string;
}

export interface RedlineResult {
  findings: RedlineFinding[];
  blocked: boolean;
  summary: string;
}

const FUND_WORDS = ["维修基金", "公共收益", "专项维修资金"];
const PRIVATE_AREA_WORDS = ["私人", "入户", "自家", "室内装修", "非公共区域", "业主专有", "个人车位"];
const PUBLIC_TEMPLATES = new Set(["public_repair", "public_funds"]);

function mentions(text: string, words: string[]): boolean {
  return words.some((word) => text.includes(word));
}

export function scanRedlines(input: RedlineInput): RedlineResult {
  const joined = input.texts.join(" ");
  const findings: RedlineFinding[] = [];

  // 1. 维修基金用于非公共区域：直接拦截
  if (mentions(joined, FUND_WORDS) && mentions(joined, PRIVATE_AREA_WORDS)) {
    findings.push({
      code: "FUND_PRIVATE_AREA",
      level: "block",
      title: "维修基金疑似用于非公共区域",
      detail: "方案文本同时出现维修基金与私人 / 入户 / 非公共区域表述。维修基金只能用于共用部位、共用设施设备，不能为个人专有部分买单。",
    });
  }

  // 2. 双过半：只在动用维修基金或公共维修 / 公共资金议题上强制
  const needsDoubleMajority =
    PUBLIC_TEMPLATES.has(input.templateType) || mentions(joined, FUND_WORDS);
  if (needsDoubleMajority && input.ownerMemberCount > 0) {
    const share = input.ownerParticipantCount / input.ownerMemberCount;
    if (share < 0.5) {
      findings.push({
        code: "DOUBLE_MAJORITY",
        level: "block",
        title: "参与业主未达到“双过半”",
        detail: `当前参与业主 ${input.ownerParticipantCount} / ${input.ownerMemberCount} 人（${Math.round(
          share * 100
        )}%），低于民法典要求的过半数参与。此时导出纪要可能导致决议无效。`,
      });
    }
  }

  // 3. 达到采买金额却没有多方比价：只警告，不拦截
  if (
    PUBLIC_TEMPLATES.has(input.templateType) &&
    input.budget !== null &&
    input.budget >= 10000 &&
    input.procurementQuoteCount < 2
  ) {
    findings.push({
      code: "NO_COMPETITIVE_BID",
      level: "warn",
      title: "采买未见多方比价",
      detail: `预算 ${input.budget.toLocaleString("zh-CN")} 元，但目前只有 ${input.procurementQuoteCount} 家报价。建议至少取得 2 家书面报价并在议见厅公示。`,
    });
  }

  // 4. 动用维修基金却没有预算：警告
  if (mentions(joined, FUND_WORDS) && (input.budget === null || input.budget <= 0)) {
    findings.push({
      code: "FUND_WITHOUT_BUDGET",
      level: "warn",
      title: "动用维修基金但未列明预算",
      detail: "纪要中应写明金额、来源与分摊方式，否则居民无法判断这笔钱该不该花。",
    });
  }

  const blocked = findings.some((item) => item.level === "block");
  const summary = blocked
    ? "⚠️ 本方案存在程序违规风险，可能无法生效。请先补齐程序，再导出红头纪要。"
    : findings.length > 0
      ? "红线扫描发现程序提醒，纪要仍可导出，但建议先向居民说明。"
      : "红线扫描通过：未发现明显程序违规。";
  return { findings, blocked, summary };
}

export function findingsSignature(findings: RedlineFinding[]): string {
  return findings
    .filter((item) => item.level === "block")
    .map((item) => item.code)
    .sort()
    .join("|");
}

/** 公屏红色警告文案：不夹带 AI 的立场，只陈述风险 */
export function redlineBanner(result: RedlineResult): string {
  const titles = result.findings.map((item) => `· ${item.title}`).join("\n");
  return `⚠️ 本方案存在程序违规风险，可能无法生效。\n${titles}\n请主持人补齐程序后再导出红头纪要。`;
}
