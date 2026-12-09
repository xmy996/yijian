/**
 * 社区健康度与情感雷达：
 * 通过统计真实发言中的“妥协词”和“极端词”，给居委会一个可解释的“火药味”指标。
 * 这里不做情绪识别黑箱，只做透明的词频统计——每个数字都能追溯到原话。
 */

export const COOPERATION_WORDS = [
  "合作",
  "商量",
  "理解",
  "协调",
  "折中",
  "各让一步",
  "体谅",
  "沟通",
  "一起想办法",
  "妥协",
  "互让",
  "退一步",
  "换位思考",
] as const;

export const EXTREME_WORDS = [
  "绝对不行",
  "必须",
  "滚",
  "没得谈",
  "不可能",
  "少废话",
  "闭嘴",
  "绝交",
  "凭什么",
  "闹到底",
  "告到底",
  "投诉到底",
] as const;

export type HeatLevel = "calm" | "warm" | "hot";

export interface WordCounts {
  cooperation: number;
  extreme: number;
  cooperation_hits: Record<string, number>;
  extreme_hits: Record<string, number>;
}

function countOccurrences(text: string, word: string): number {
  if (!text || !word) return 0;
  return text.split(word).length - 1;
}

export function countWords(text: string | null | undefined): WordCounts {
  const value = text ?? "";
  const cooperation_hits: Record<string, number> = {};
  const extreme_hits: Record<string, number> = {};
  let cooperation = 0;
  let extreme = 0;
  for (const word of COOPERATION_WORDS) {
    const count = countOccurrences(value, word);
    if (count > 0) {
      cooperation += count;
      cooperation_hits[word] = count;
    }
  }
  for (const word of EXTREME_WORDS) {
    const count = countOccurrences(value, word);
    if (count > 0) {
      extreme += count;
      extreme_hits[word] = count;
    }
  }
  return { cooperation, extreme, cooperation_hits, extreme_hits };
}

/** 0—100 的健康度：50 为中性，越高越合作，越低越对立 */
export function healthScore(cooperation: number, extreme: number): number {
  const total = cooperation + extreme;
  if (total === 0) return 60;
  const balance = (cooperation - extreme) / total;
  return Math.max(0, Math.min(100, Math.round(50 + 50 * balance)));
}

export function heatLevel(score: number): HeatLevel {
  if (score >= 70) return "calm";
  if (score >= 45) return "warm";
  return "hot";
}

export interface HeatSnapshot {
  score: number;
  heat: HeatLevel;
  cooperation: number;
  extreme: number;
}

/** 从一组消息正文直接推导当前火药味（议见厅实时情绪联动用，纯函数、可追溯到原话） */
export function heatFromBodies(bodies: Array<string | null | undefined>): HeatSnapshot {
  let cooperation = 0;
  let extreme = 0;
  for (const body of bodies) {
    const counts = countWords(body);
    cooperation += counts.cooperation;
    extreme += counts.extreme;
  }
  const score = healthScore(cooperation, extreme);
  return { score, heat: heatLevel(score), cooperation, extreme };
}

export const HEAT_META: Record<HeatLevel, { label: string; emoji: string; className: string }> = {
  calm: { label: "氛围平稳", emoji: "🟢", className: "bg-emerald-100 text-emerald-800" },
  warm: { label: "略有火药味", emoji: "🟡", className: "bg-amber-100 text-amber-800" },
  hot: { label: "火药味偏重", emoji: "🔴", className: "bg-rose-100 text-rose-800" },
};

export interface SentimentMessage {
  issue_id: string;
  body: string | null;
  created_at: string;
}

export interface IssueSentiment {
  issue_id: string;
  issue_title?: string;
  message_count: number;
  cooperation: number;
  extreme: number;
  score: number;
  heat: HeatLevel;
  cooperation_hits: string[];
  extreme_hits: string[];
}

export interface CommunitySentiment {
  cooperation_total: number;
  extreme_total: number;
  score: number;
  heat: HeatLevel;
  extreme_recent_24h: number;
  issues: IssueSentiment[];
  alert: string | null;
}

/** 单议题情感统计；按极端词从多到少排序，方便居委会先看最烫的议题 */
export function analyzeIssueSentiment(issueId: string, messages: SentimentMessage[]): IssueSentiment {
  let cooperation = 0;
  let extreme = 0;
  const cooperationHits = new Map<string, number>();
  const extremeHits = new Map<string, number>();
  for (const message of messages) {
    if (message.issue_id !== issueId) continue;
    const counts = countWords(message.body);
    cooperation += counts.cooperation;
    extreme += counts.extreme;
    for (const [word, count] of Object.entries(counts.cooperation_hits)) {
      cooperationHits.set(word, (cooperationHits.get(word) ?? 0) + count);
    }
    for (const [word, count] of Object.entries(counts.extreme_hits)) {
      extremeHits.set(word, (extremeHits.get(word) ?? 0) + count);
    }
  }
  const score = healthScore(cooperation, extreme);
  return {
    issue_id: issueId,
    message_count: messages.filter((message) => message.issue_id === issueId).length,
    cooperation,
    extreme,
    score,
    heat: heatLevel(score),
    cooperation_hits: [...cooperationHits.entries()].sort((a, b) => b[1] - a[1]).map(([word]) => word).slice(0, 4),
    extreme_hits: [...extremeHits.entries()].sort((a, b) => b[1] - a[1]).map(([word]) => word).slice(0, 4),
  };
}

export function analyzeCommunitySentiment(
  messages: SentimentMessage[],
  issueIds: string[],
  now: Date = new Date()
): CommunitySentiment {
  let cooperation = 0;
  let extreme = 0;
  let extremeRecent = 0;
  const since = now.getTime() - 24 * 60 * 60 * 1000;
  for (const message of messages) {
    const counts = countWords(message.body);
    cooperation += counts.cooperation;
    extreme += counts.extreme;
    if (counts.extreme > 0) {
      const at = new Date(message.created_at).getTime();
      if (Number.isFinite(at) && at >= since) extremeRecent += counts.extreme;
    }
  }
  const score = healthScore(cooperation, extreme);
  const issues = issueIds
    .map((issueId) => analyzeIssueSentiment(issueId, messages))
    .sort((a, b) => b.extreme - a.extreme || a.score - b.score);

  let alert: string | null = null;
  if (extremeRecent >= 3) {
    alert = `最近 24 小时出现 ${extremeRecent} 次极端表达，火药味正在上升，建议居委会尽快介入安抚。`;
  } else if (score < 45 || extreme >= 6) {
    alert = `本社区累计出现 ${extreme} 次极端表达，建议主持人安排一次线下沟通，把情绪降到具体问题上。`;
  }

  return {
    cooperation_total: cooperation,
    extreme_total: extreme,
    score,
    heat: heatLevel(score),
    extreme_recent_24h: extremeRecent,
    issues,
    alert,
  };
}
