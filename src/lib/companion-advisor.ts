/**
 * “议小伴”私域军师的纯规则层：
 * 1. 跨议题记忆提示（只依据用户自己的画像与历史，不评价他人）；
 * 2. 对公开发言的“潜台词”做保守推测，明确标注这是推测。
 */

export interface BriefIssue {
  id: string;
  title: string;
  template_type?: string | null;
  current_stage?: string | null;
  updated_at?: string | null;
}

export interface BriefConcession {
  issue_id: string;
  concession: string;
  exchange?: string | null;
  created_at?: string | null;
}

export interface BriefInput {
  current: { id: string; title: string; template_type?: string | null };
  concern_domains: string[];
  value_tags: string[];
  history: BriefIssue[];
  concessions: BriefConcession[];
}

export interface CompanionBrief {
  id: string;
  kind: "risk" | "history" | "concession" | "focus";
  title: string;
  detail: string;
  /** 前端可据此打开“查依据” */
  query?: string;
}

const TOPIC_WORDS: Array<{ label: string; words: string[] }> = [
  { label: "采光", words: ["采光", "遮挡", "日照"] },
  { label: "噪音", words: ["噪音", "噪声", "扰民", "施工"] },
  { label: "费用分摊", words: ["费用", "分摊", "出资", "补偿", "钱", "物业费", "维修基金"] },
  { label: "车位", words: ["车位", "停车", "地锁"] },
  { label: "电梯", words: ["电梯", "加装", "加梯"] },
  { label: "充电桩", words: ["充电", "电瓶", "飞线", "充电桩"] },
  { label: "宠物", words: ["宠物", "狗", "犬", "猫"] },
  { label: "公共空间", words: ["绿地", "广场", "晾晒", "种菜", "公共空间"] },
];

function hits(text: string): string[] {
  const value = text.toLowerCase();
  const labels: string[] = [];
  for (const topic of TOPIC_WORDS) {
    if (topic.words.some((word) => value.includes(word))) labels.push(topic.label);
  }
  return labels;
}

/**
 * 生成 1—3 条“军师提示”。
 * 原则：只提示用户自己的历史与关注点，不替用户判断谁对谁错。
 */
export function buildCompanionBriefs(input: BriefInput): CompanionBrief[] {
  const briefs: CompanionBrief[] = [];
  const currentTopics = hits(`${input.current.title} ${input.current.template_type ?? ""}`);
  const domainHits = input.concern_domains.filter((domain) =>
    currentTopics.some((topic) => domain.includes(topic) || topic.includes(domain))
  );

  if (domainHits.length > 0) {
    briefs.push({
      id: "focus",
      kind: "risk",
      title: `这次可能又踩到你在意的点：${domainHits.join("、")}`,
      detail: `你长期关注「${domainHits.join("、")}」。${input.current.title} 很可能影响这部分，建议先把你的底线写清楚，再决定表态。`,
      query: `${input.current.title} ${domainHits.join(" ")} 规定 依据`,
    });
  }

  const matchedHistory = input.history
    .filter((issue) => issue.id !== input.current.id)
    .map((issue) => ({ issue, topics: hits(issue.title).filter((topic) => currentTopics.includes(topic)) }))
    .filter((item) => item.topics.length > 0);

  if (matchedHistory.length > 0) {
    const first = matchedHistory[0];
    briefs.push({
      id: `history-${first.issue.id}`,
      kind: "history",
      title: `本小区讨论过相似的「${first.topics.join("、")}」`,
      detail: `上次是《${first.issue.title}》。要不要我先翻出当时的卡点和结论，帮你少走一遍弯路？`,
      query: `${first.issue.title} 结果 卡点`,
    });
  }

  if (input.concessions.length > 0) {
    const latest = input.concessions[0];
    briefs.push({
      id: "concession",
      kind: "concession",
      title: "上次你已经让过一步，这次别急着再让",
      detail: `你曾在「${latest.concession}」上做过让步。如果这次又涉及同类条件，建议先想清楚“这次我能换回什么”，再松口。`,
    });
  }

  if (briefs.length === 0 && input.value_tags.length > 0) {
    briefs.push({
      id: "values",
      kind: "focus",
      title: `按你的偏好（${input.value_tags.slice(0, 3).join("、")}）先列底线`,
      detail: "我可以先帮你想清楚：这次最不能接受的是什么、可以交换的条件是什么。想好再开口，不容易被带节奏。",
    });
  }

  return briefs.slice(0, 3);
}

/** 对公开发言做保守的“潜台词”推测，永远标注为推测 */
export function guessSubtext(quote: string): string {
  const text = quote.trim();
  if (!text) return "还没有可分析的发言。";
  if (/(面子|尊重|态度|凭什么|看不起|难堪)/.test(text)) {
    return "可能的潜台词：他更在意“被尊重、要面子”，而不是方案细节。回应时先给对方台阶，再谈条件。";
  }
  if (/(钱|费用|分摊|补偿|吃亏|掏|涨)/.test(text)) {
    return "可能的潜台词：他怕自己吃亏，想先把钱和责任算清楚。回应时直接给数字口径和分摊边界。";
  }
  if (/(规定|程序|依据|签字|责任|合规|文件)/.test(text)) {
    return "可能的潜台词：他不想担责任，需要书面依据和程序安全感。回应时先给来源，再谈推进。";
  }
  if (/(再看看|以后|再说|不急|等等|考虑)/.test(text)) {
    return "可能的潜台词：他还没拿定主意，不想现在被逼表态。回应时给对方一个可退的观察窗口。";
  }
  return "可能的潜台词：他在试探你的底线和诚意。这是推测，不是对方确认的原意——建议现场再用一句话核对。";
}
