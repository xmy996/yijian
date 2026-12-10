/**
 * 社区历史记忆（雷区预警）：把新议题 / 新发言与本社区已结案、休会的议题做确定性比对。
 *
 * 只提示「以前讨论过、卡在哪」，不评价这次谁对谁错。是否继续由用户自己决定。
 */

export interface MemoryHistoryIssue {
  id: string;
  title: string;
  description?: string | null;
  current_stage?: string | null;
  closure_type?: string | null;
  closed_at?: string | null;
  updated_at?: string | null;
  /** 上次的卡点（来自阶段性分歧报告 unresolved；没有则为通用描述） */
  blocked_point?: string | null;
}

export interface MemoryDraft {
  title?: string | null;
  description?: string | null;
  /** 当前议题自身，比对时排除 */
  issue_id?: string | null;
}

export interface IssueMemoryHit {
  issue_id: string;
  title: string;
  /** 「2025 年 3 月」 */
  month_label: string;
  blocked_point: string;
  matched_topics: string[];
  score: number;
}

/** 社区高频雷区词典：同一话题不同说法归一到同一个标签，保证「一楼装防盗窗」能对上「高空抛物」。 */
const TOPIC_LEXICON: Array<{ label: string; words: string[] }> = [
  { label: "高空抛物", words: ["高空抛物", "高空坠物", "防盗窗", "防护窗", "封阳台", "坠物"] },
  { label: "加装电梯", words: ["电梯", "加装电梯", "加梯"] },
  { label: "停车车位", words: ["停车", "车位", "车库", "停车费", "地锁", "占位"] },
  { label: "电动车充电", words: ["电动车", "电瓶车", "充电", "飞线", "车棚"] },
  { label: "宠物管理", words: ["宠物", "狗", "犬", "猫", "遛狗", "粪便", "牵绳"] },
  { label: "噪音扰民", words: ["噪音", "噪声", "广场舞", "装修", "扰民", "唱歌"] },
  { label: "物业费", words: ["物业费", "物业费涨", "收费", "涨价", "缴费"] },
  { label: "维修基金", words: ["维修基金", "维修资金", "大修", "公共维修"] },
  { label: "公共空间", words: ["公共空间", "绿地", "广场", "晾晒", "种菜", "占用", "违建", "搭建"] },
  { label: "垃圾投放", words: ["垃圾", "投放点", "分类", "垃圾桶", "清运"] },
  { label: "快递外卖", words: ["快递", "驿站", "外卖", "快递柜"] },
  { label: "门禁安防", words: ["门禁", "监控", "摄像头", "安防", "出入"] },
  { label: "漏水外墙", words: ["漏水", "渗水", "外墙", "屋顶", "屋面", "防水"] },
  { label: "群租装修", words: ["群租", "出租", "租户", "装修", "敲墙"] },
  { label: "消防通道", words: ["消防", "消防通道", "堵塞", "逃生"] },
];

const HISTORY_STAGES = new Set(["CLOSED", "PAUSED_REPORT"]);

/** 从文本中提取命中的雷区话题标签（去重保序）。 */
export function extractTopics(text?: string | null): string[] {
  const haystack = (text ?? "").toLowerCase();
  if (!haystack) return [];
  const topics: string[] = [];
  for (const { label, words } of TOPIC_LEXICON) {
    if (topics.includes(label)) continue;
    if (words.some((word) => haystack.includes(word))) topics.push(label);
  }
  return topics;
}

/** ISO 时间 → 「2025 年 3 月」；解析失败返回空串。 */
export function monthLabel(value?: string | null): string {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return `${date.getFullYear()} 年 ${date.getMonth() + 1} 月`;
}

function fallbackBlockedPoint(issue: MemoryHistoryIssue): string {
  if (issue.closure_type === "closed_without_consensus") return "当时未达成共识";
  if (issue.current_stage === "PAUSED_REPORT") return "当时休会搁置，问题没有解决";
  return "当时讨论过，但没有形成书面结论";
}

/**
 * 比对历史议题，找出同一雷区里「吵过架 / 没谈拢」的记录。
 * 规则：只比已结案 / 已休会；排除当前议题自身；至少命中一个话题标签。
 */
export function findIssueMemories(
  draft: MemoryDraft,
  history: MemoryHistoryIssue[],
  limit = 2
): IssueMemoryHit[] {
  const draftTopics = extractTopics(`${draft.title ?? ""} ${draft.description ?? ""}`);
  if (draftTopics.length === 0) return [];

  const hits: IssueMemoryHit[] = [];
  for (const issue of history) {
    if (draft.issue_id && issue.id === draft.issue_id) continue;
    if (issue.current_stage && !HISTORY_STAGES.has(issue.current_stage)) continue;
    const historyTopics = extractTopics(`${issue.title} ${issue.description ?? ""}`);
    const matched = draftTopics.filter((topic) => historyTopics.includes(topic));
    if (matched.length === 0) continue;
    hits.push({
      issue_id: issue.id,
      title: issue.title,
      month_label: monthLabel(issue.closed_at ?? issue.updated_at),
      blocked_point: (issue.blocked_point ?? "").trim() || fallbackBlockedPoint(issue),
      matched_topics: matched,
      score: matched.length,
    });
  }

  return hits.sort((a, b) => b.score - a.score).slice(0, limit);
}
