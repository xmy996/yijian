/**
 * 从行为规约类议题的结案共识，自动提炼《社区业主公约（草案）》。
 *
 * 原则：
 * - 只抽取谈拢卡里真实写下的共识事项与条件，不新增、不推断、不编造条款；
 * - 必须附上“未采纳的少数意见及理由”，这是制度底线；
 * - 生成物是“草案”，正式印发前必须经居委会/业委会审核与业主大会（或居民代表大会）表决。
 */

export interface CovenantMinority {
  opinion?: string;
  held_by?: string;
  reason_not_adopted?: string;
}

export interface CovenantInput {
  community_name: string;
  issue: {
    id: string;
    title: string;
    description: string | null;
    template_type: string;
    created_at: string;
    closed_at: string | null;
  };
  consensus: {
    items: string[];
    conditions: string[];
    agreeing_parties: string[];
    confirmed_at: string | null;
    status: string | null;
  } | null;
  minority: CovenantMinority[];
}

export interface CovenantClause {
  label: string;
  text: string;
  kind: "item" | "condition";
}

export interface CovenantDraft {
  title: string;
  document_number: string;
  preamble: string;
  clauses: CovenantClause[];
  appendix: string[];
  source_note: string;
  effect_text: string;
  is_draft: true;
  generated_at: string;
}

const CHINESE_NUMBERS = [
  "一",
  "二",
  "三",
  "四",
  "五",
  "六",
  "七",
  "八",
  "九",
  "十",
  "十一",
  "十二",
  "十三",
  "十四",
  "十五",
  "十六",
  "十七",
  "十八",
  "十九",
  "二十",
];

export function clauseLabel(index: number): string {
  const number = CHINESE_NUMBERS[index - 1] ?? String(index);
  return `第${number}条`;
}

function asText(value: string | null | undefined): string {
  return (value ?? "").trim();
}

function dateText(value: string | null, fallback: Date): string {
  const date = value ? new Date(value) : fallback;
  if (Number.isNaN(date.getTime())) return "时间未记录";
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y} 年 ${m} 月 ${d} 日`;
}

function documentNumber(issueId: string, now: Date): string {
  const serial =
    ((parseInt(issueId.replace(/-/g, "").slice(-3), 16) % 900) + 100).toString().padStart(3, "0");
  return `议约字[${now.getFullYear()}]第 ${serial} 号`;
}

export function buildCovenant(input: CovenantInput, now: Date = new Date()): CovenantDraft {
  const items = input.consensus?.items.map(asText).filter(Boolean) ?? [];
  const conditions = input.consensus?.conditions.map(asText).filter(Boolean) ?? [];
  const clauses: CovenantClause[] = [
    ...items.map((text) => ({ text, kind: "item" as const })),
    ...conditions.map((text) => ({ text, kind: "condition" as const })),
  ].map((clause, index) => ({ ...clause, label: clauseLabel(index + 1) }));

  const agreeingParties = input.consensus?.agreeing_parties.map(asText).filter(Boolean) ?? [];
  const thresholdText = agreeingParties.length > 0 ? `同意方包括：${agreeingParties.join("、")}。` : "";

  const preamble = [
    `为共同维护${input.community_name}的公共生活秩序，经“${input.issue.title}”议题充分协商，`,
    `相关方就以下事项达成共识，特制定本公约（草案），提请业主大会或居民代表大会审议。`,
  ].join("");

  const appendix = input.minority
    .map((item) => {
      const opinion = asText(item.opinion);
      if (!opinion) return "";
      const heldBy = asText(item.held_by) || "部分居民";
      const reason = asText(item.reason_not_adopted) || "现有记录未写明未采纳原因，正式印发前需补充说明。";
      return `${heldBy}提出“${opinion}”，未采纳原因：${reason}`;
    })
    .filter(Boolean);
  if (appendix.length === 0) {
    appendix.push("本议题在现有记录中未发现未采纳的少数意见；如有遗漏，请在正式印发前补充。");
  }

  const confirmed = input.consensus?.status === "confirmed";

  return {
    title: `${input.community_name}业主公约（草案）`,
    document_number: documentNumber(input.issue.id, now),
    preamble: `${preamble}${thresholdText}`,
    clauses,
    appendix,
    source_note: [
      "本草案由“议见”平台依据议题结案时的谈拢卡自动提炼，未经过人工改写。",
      "正式印发前须经社区居委会/业主委员会审核，并提交业主大会或居民代表大会表决。",
    ].join(""),
    effect_text: confirmed
      ? `本公约草案对应的共识已由相关方确认，${dateText(
          input.consensus?.confirmed_at ?? null,
          now
        )}生效；正式公约以审核、表决通过后的印发文本为准。`
      : "本公约草案对应的谈拢卡尚未完成逐项确认，仅作讨论稿使用，不具约束力。",
    is_draft: true,
    generated_at: now.toISOString(),
  };
}
