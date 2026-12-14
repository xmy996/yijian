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

/** 情绪升级 / 攻击性表达：先接住人，再谈事 */
const OUTBURST_PATTERN =
  /(自私|恶心|不要脸|不讲理|无赖|欺负人|绝对不同意|绝不同意|坚决反对|没得谈|没法沟通|气死|忍不了|烦死|凭什么)/;

export function isEmotionalOutburst(text: string): boolean {
  return OUTBURST_PATTERN.test(text);
}

/**
 * 高情商战术草稿：不跟着骂人，也不劝用户忍。
 * 结构固定为「承认对方合理关切 → 陈述自己的具体影响 → 给出可交换条件」。
 */
export function buildTacticalDraft(): string {
  return "我理解大家想尽快推进，但作为XX（比如一楼住户），采光和噪音对我的影响确实很大。只要施工时间、影响补偿和后期维保能写清楚，我愿意继续往下谈。";
}

const LOW_MOOD_PATTERN = /(难过|委屈|心累|心寒|想哭|郁闷|沮丧|失望|心凉|难受|疲惫|撑不住|刚吵完|吵了一架|心里堵|不想说话)/;

/** 既识别争吵，也识别低落；只用于私域关怀，不给用户贴情绪标签 */
export function needsEmotionalCare(text: string): boolean {
  return isEmotionalOutburst(text) || LOW_MOOD_PATTERN.test(text);
}

export function buildEmotionalCare() {
  return {
    message: "别往心里去，大家都是为了小区好。先喝口水、缓一缓，我们去社区动态看看邻里日常，换口气再回来。",
    href: "/community",
    cta: "去社区动态透透气",
  };
}

/**
 * 长按 / 双击公开发言后的“一句话速读”。
 * 只做保守的文字概括，不推断对方人品、动机或对错。
 */
export function summarizePublicMessage(author: string, body: string): string {
  const who = author.trim() || "对方";
  const text = body.trim().replace(/\s+/g, " ");
  if (!text) return `${who}这条发言没有可概括的文字。`;
  if (/(车位|停车|地锁)/.test(text) && /(太远|很远|有点远|距离远)/.test(text)) {
    return `${who}在抱怨车位太远。`;
  }
  if (/(采光|日照|遮挡|阳光)/.test(text)) return `${who}在担心采光和日照受到影响。`;
  if (/(噪音|噪声|扰民|施工声)/.test(text)) return `${who}在担心噪音影响生活。`;
  if (/(维保|维护|保养|后期.*谁|后续.*谁)/.test(text)) return `${who}在追问后期维保由谁负责。`;
  if (/(费用|分摊|出钱|预算|补偿|维修基金|物业费)/.test(text)) {
    return `${who}在追问费用、分摊或补偿的边界。`;
  }
  if (/(规定|程序|依据|合规|签字|文件)/.test(text)) return `${who}在追问程序和书面依据。`;
  if (/(宠物|养狗|遛狗|牵绳|猫|犬)/.test(text)) return `${who}在关注宠物管理问题。`;
  if (/(电梯|加梯)/.test(text)) return `${who}在讨论加装电梯的条件。`;
  if (/(绿地|广场|晾晒|种菜|公共空间)/.test(text)) return `${who}在关注公共空间怎么使用。`;

  const sentence = text.split(/[。！？!?；;]/).map((part) => part.trim()).find(Boolean) ?? text;
  const core = sentence.length > 52 ? `${sentence.slice(0, 52)}…` : sentence;
  return `${who}的核心意思是：${core}。`;
}

/** 任务拖延时提供“怎么推进”的草稿，不代替用户在群里催办 */
export function buildTaskNudge(input: {
  issueTitle: string;
  description: string;
  dueDate?: string | null;
}): string {
  const issueTitle = input.issueTitle.trim() || "这次议题";
  const description = input.description.trim() || "后续事项";
  const due = input.dueDate ? `在 ${input.dueDate} 前` : "在这周内";
  const action = /签字|签名|签署/.test(description)
    ? "还缺相关邻居的签字确认"
    : "还需要大家一起确认剩下的材料和配合事项";
  return `各位邻居好，《${issueTitle}》的后续事项“${description}”还需要继续推进，目前${action}。想请大家${due}抽时间配合一下；有不方便的地方请直接告诉我，我来协调。谢谢大家，咱们一起把这件事办完。`;
}
