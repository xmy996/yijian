/**
 * 「土规矩优先」：本小区业主公约 / 停车规约等社区专属条目，权重高于国家法规。
 *
 * 注意：只做检索排序与提示语拼接，不做裁判。条号只在原文里真实存在时才引用，
 * 绝不编造「第 X 条」。
 */
import type { KbLayer, KbResultRow } from "./kb";

const LAYER_RANK: Record<KbLayer, number> = { normative: 0, procedural: 1, case: 2 };

/** 疑问词 / 口语词：从检索词里剔除，避免把整句问话当成关键词 */
const QUESTION_WORDS = [
  "该不该",
  "要不要",
  "能不能",
  "可不可以",
  "怎么办",
  "为什么",
  "是不是",
  "是否",
  "应该",
  "请问",
  "一下",
  "我们",
  "大家",
  "现在",
  "这个",
  "那个",
];

/** 常见后缀：去掉后仍能命中规约标题（如「停车费」→「停车」） */
const SUFFIXES = ["费", "率", "问题", "规定", "标准"];

const CLAUSE_PATTERN = /第[一二三四五六七八九十百零〇\d]{1,6}条/;

/**
 * 把一句话问法拆成可用于 ilike 的关键词。
 * 例：「停车费该不该涨」→ ["停车费", "停车"]
 */
export function deriveQueryTerms(query: string, max = 4): string[] {
  let cleaned = query;
  for (const word of QUESTION_WORDS) cleaned = cleaned.split(word).join(" ");
  const tokens = cleaned
    .split(/[\s,，。、；;：:（）()【】「」《》"'!?！？/]+/)
    .map((token) => token.trim())
    .filter(Boolean);

  const terms: string[] = [];
  const push = (term: string) => {
    if (term.length >= 2 && !terms.includes(term)) terms.push(term);
  };
  for (const token of tokens) {
    push(token);
    for (const suffix of SUFFIXES) {
      if (token.endsWith(suffix) && token.length - suffix.length >= 2) {
        push(token.slice(0, token.length - suffix.length));
      }
    }
  }
  return terms.slice(0, max);
}

/** 从原文 / 出处里提取真实存在的「第 X 条」，没有则返回 null（绝不编造）。 */
export function extractClauseRef(text?: string | null): string | null {
  if (!text) return null;
  const match = text.match(CLAUSE_PATTERN);
  return match ? match[0] : null;
}

/** 本小区专属条目：community_id 与当前社区一致。 */
export function isLocalPolicy(row: KbResultRow, communityId: string): boolean {
  return Boolean(communityId) && row.community_id === communityId;
}

/** 选出权重最高的本小区条目：规范层 > 程序层 > 案例层。 */
export function pickLocalPolicy(rows: KbResultRow[], communityId: string): KbResultRow | null {
  const local = rows.filter((row) => isLocalPolicy(row, communityId));
  if (local.length === 0) return null;
  return [...local].sort(
    (a, b) => (LAYER_RANK[a.layer] ?? 9) - (LAYER_RANK[b.layer] ?? 9)
  )[0];
}

/**
 * 生成「土规矩优先」提示语：
 * 根据咱们小区的《XX规约》第3条……结合相关法律法规，以下是本小区规约与政策原文：
 */
export function buildPolicyLead(rows: KbResultRow[], communityId: string): string | null {
  const top = pickLocalPolicy(rows, communityId);
  if (!top) return null;
  const title = top.title.trim();
  if (!title) return null;
  const quoted = /^《.*》$/.test(title) ? title : `《${title}》`;
  const clause = extractClauseRef(top.content) ?? extractClauseRef(top.source_ref);
  return `根据咱们小区的${quoted}${clause ? ` ${clause}` : ""}……结合相关法律法规，以下是本小区规约与政策原文：`;
}
