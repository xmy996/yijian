/**
 * 第四十三阶段：社区健康驾驶舱（纯函数，可单测）。
 * 只做透明、可解释的词频与阶段统计，不引入情绪识别黑箱。
 */

import { countWords, healthScore } from "./sentiment.ts";

export const WEEKDAY_LABELS = ["周一", "周二", "周三", "周四", "周五", "周六", "周日"] as const;
export const TIME_SLOT_LABELS = ["深夜 0-6", "上午 6-12", "下午 12-18", "晚上 18-24"] as const;

/** 本月最关心的三大话题：词表可扩展，命中即计数 */
export const TOPIC_DICTIONARY: Array<{ label: string; keywords: string[] }> = [
  { label: "停车与车位", keywords: ["停车", "车位", "车库", "乱停", "占位", "地锁", "充电桩"] },
  { label: "噪音与扰民", keywords: ["噪音", "扰民", "吵", "装修", "广场舞", "声音大"] },
  { label: "高空抛物", keywords: ["高空抛物", "抛物", "坠物", "掉东西", "花盆"] },
  { label: "加装电梯", keywords: ["电梯", "加装", "爬楼", "井道"] },
  { label: "宠物管理", keywords: ["宠物", "遛狗", "狗", "猫", "粪便", "牵绳"] },
  { label: "漏水与维修", keywords: ["漏水", "渗水", "下水", "管道", "维修"] },
  { label: "物业费与资金", keywords: ["物业费", "维修基金", "公摊", "收费", "账目", "经费"] },
  { label: "公共空间", keywords: ["公共空间", "绿地", "健身", "活动室", "场地", "占用"] },
];

export interface TopicShare {
  label: string;
  count: number;
  ratio: number;
}

/** 话题占比：按全部话题命中次数计算，便于直接对外说“停车占了四成” */
export function analyzeTopics(texts: Array<string | null | undefined>, limit = 3): TopicShare[] {
  const hits = new Map<string, number>();
  let total = 0;
  for (const text of texts) {
    const value = text ?? "";
    if (!value) continue;
    for (const topic of TOPIC_DICTIONARY) {
      let count = 0;
      for (const keyword of topic.keywords) {
        count += value.split(keyword).length - 1;
      }
      if (count > 0) {
        hits.set(topic.label, (hits.get(topic.label) ?? 0) + count);
        total += count;
      }
    }
  }
  return [...hits.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, limit)
    .map(([label, count]) => ({
      label,
      count,
      ratio: total > 0 ? Math.round((count / total) * 100) : 0,
    }));
}

export interface EmotionCell {
  weekday: number;
  slot: number;
  score: number | null;
  messages: number;
  extreme: number;
}

export interface EmotionHeatmap {
  cells: EmotionCell[];
  days: number;
  total_messages: number;
  average_score: number | null;
}

/** 周一=0；周日=6（与前端热力图行顺序一致） */
export function weekdayIndex(date: Date): number {
  return (date.getDay() + 6) % 7;
}

export function timeSlotIndex(date: Date): number {
  const hour = date.getHours();
  if (hour < 6) return 0;
  if (hour < 12) return 1;
  if (hour < 18) return 2;
  return 3;
}

/**
 * 社区情绪热力图：最近 28 天，按“周几 × 时段”聚合真实发言里的妥协词/极端词。
 * 空格子返回 score=null，前端画成中性灰，不编造情绪。
 */
export function buildEmotionHeatmap(
  messages: Array<{ body: string | null; created_at: string }>,
  now: Date = new Date(),
  days = 28
): EmotionHeatmap {
  const since = now.getTime() - days * 86400000;
  const buckets = new Map<string, { cooperation: number; extreme: number; messages: number }>();
  let totalMessages = 0;
  let totalCooperation = 0;
  let totalExtreme = 0;

  for (const message of messages) {
    const at = new Date(message.created_at);
    const time = at.getTime();
    if (!Number.isFinite(time) || time < since) continue;
    const counts = countWords(message.body);
    const key = `${weekdayIndex(at)}-${timeSlotIndex(at)}`;
    const bucket = buckets.get(key) ?? { cooperation: 0, extreme: 0, messages: 0 };
    bucket.cooperation += counts.cooperation;
    bucket.extreme += counts.extreme;
    bucket.messages += 1;
    buckets.set(key, bucket);
    totalMessages += 1;
    totalCooperation += counts.cooperation;
    totalExtreme += counts.extreme;
  }

  const cells: EmotionCell[] = [];
  for (let weekday = 0; weekday < 7; weekday += 1) {
    for (let slot = 0; slot < 4; slot += 1) {
      const bucket = buckets.get(`${weekday}-${slot}`);
      cells.push({
        weekday,
        slot,
        score: bucket ? healthScore(bucket.cooperation, bucket.extreme) : null,
        messages: bucket?.messages ?? 0,
        extreme: bucket?.extreme ?? 0,
      });
    }
  }

  return {
    cells,
    days,
    total_messages: totalMessages,
    average_score:
      totalMessages > 0 ? healthScore(totalCooperation, totalExtreme) : null,
  };
}

export const FUNNEL_STAGE_LABELS: Array<{ stage: string; label: string }> = [
  { stage: "DRAFT", label: "发起议题" },
  { stage: "FRAMING", label: "梳理分歧" },
  { stage: "POSITIONING", label: "表达立场" },
  { stage: "HYBRIDIZING", label: "讨论方案" },
  { stage: "CONSOLIDATING", label: "确认共识" },
  { stage: "CLOSED", label: "谈拢结案" },
];

const STAGE_ORDER: Record<string, number> = {
  DRAFT: 0,
  FRAMING: 1,
  POSITIONING: 2,
  PAUSED: 2,
  HYBRIDIZING: 3,
  PAUSED_REPORT: 3,
  CONSOLIDATING: 4,
  CLOSED: 5,
};

export interface FunnelStep {
  stage: string;
  label: string;
  count: number;
  ratio: number;
  conversion: number | null;
}

/** 矛盾化解漏斗：每个阶段“到达过”的议题数（按阶段序号推算），并给出阶段间转化率 */
export function buildConsensusFunnel(stages: Array<string | null | undefined>): FunnelStep[] {
  const reached = FUNNEL_STAGE_LABELS.map(() => 0);
  for (const stage of stages) {
    const order = STAGE_ORDER[stage ?? ""] ?? 0;
    for (let index = 0; index <= order && index < reached.length; index += 1) {
      reached[index] += 1;
    }
  }
  const base = reached[0] || 0;
  return FUNNEL_STAGE_LABELS.map((item, index) => {
    const count = reached[index];
    const previous = index === 0 ? null : reached[index - 1];
    return {
      stage: item.stage,
      label: item.label,
      count,
      ratio: base > 0 ? Math.round((count / base) * 100) : 0,
      conversion: previous === null ? null : previous > 0 ? Math.round((count / previous) * 100) : 0,
    };
  });
}

export interface CockpitData {
  community_name: string;
  scope_label?: string;
  generated_at: string;
  topics: TopicShare[];
  heatmap: EmotionHeatmap;
  funnel: FunnelStep[];
  summary: {
    total_issues: number;
    active_issues: number;
    closed_with_consensus: number;
    month_messages: number;
    month_extreme_words: number;
  };
}
