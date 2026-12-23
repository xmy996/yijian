import type { CommunitySentiment } from "@/lib/sentiment";
import type { UndercurrentItem } from "@/lib/undercurrent";

export interface EffectivenessMetrics {
  total_issues: number;
  active_issues: number;
  closed_total: number;
  closed_with_consensus: number;
  closed_without_consensus: number;
  consensus_rate: number | null;
  avg_cycle_days: number | null;
}

export interface ParticipantStat {
  user_id: string;
  display_name: string;
  card_count: number;
  stance_count: number;
}

export interface EffectivenessParticipation {
  total_members: number;
  deep_speakers: ParticipantStat[];
  leaders: ParticipantStat[];
  quick_only: ParticipantStat[];
  silent_count: number;
}

export type TimelineTag = "consensus" | "failed" | "paused" | "closed";

export interface TimelineItem {
  id: string;
  title: string;
  current_stage: string;
  closure_type: string | null;
  closed_at: string | null;
  created_at: string;
  updated_at: string;
  cycle_days: number | null;
  tag: TimelineTag;
}

export interface EffectivenessData {
  community_id: string;
  community_name: string;
  scope_label?: string;
  generated_at: string;
  metrics: EffectivenessMetrics;
  participation: EffectivenessParticipation;
  timeline: TimelineItem[];
  sentiment: CommunitySentiment;
  undercurrent: UndercurrentItem[];
}

export const TIMELINE_TAG_META: Record<TimelineTag, { label: string; emoji: string; className: string }> = {
  consensus: { label: "圆满达成共识", emoji: "🎉", className: "bg-teal-100 text-teal-800" },
  failed: { label: "未能达成共识", emoji: "❌", className: "bg-rose-100 text-rose-800" },
  paused: { label: "暂缓 / 休会搁置", emoji: "⏸️", className: "bg-amber-100 text-amber-800" },
  closed: { label: "已结案", emoji: "📁", className: "bg-slate-100 text-slate-600" },
};

export function formatRate(rate: number | null): string {
  if (rate == null || Number.isNaN(rate)) return "暂无数据";
  return `${Math.round(rate * 100)}%`;
}

export function formatDays(days: number | null): string {
  if (days == null || Number.isNaN(days)) return "暂无数据";
  return `${days} 天`;
}
