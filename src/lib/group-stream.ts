/**
 * 第六十四阶段：消息工作区纯函数（零运行时依赖，可单测）。
 *
 * - 会话排序：我的议小伴（置顶私聊）→ 社区大群 → 我参与的议题群（按最后消息时间倒序）
 * - 大事记去重：同类模板只保留最新一条（阈值最高），其余折叠，避免群内重复刷屏
 * - 议题群最后一条消息摘要：按消息类型给出可读预览
 */

export type ConversationKind = "companion" | "community" | "issue";

export interface ConversationLike {
  id: string;
  kind: ConversationKind;
  last_at?: string | null;
}

function timeValue(value: string | null | undefined): number {
  if (!value) return 0;
  const parsed = new Date(value).getTime();
  return Number.isFinite(parsed) ? parsed : 0;
}

/** 会话列表固定顺序：议小伴置顶 → 社区大群 → 我参与的议题群（按最后消息时间倒序） */
export function sortConversations<T extends ConversationLike>(list: T[]): T[] {
  const rank = (item: T) => (item.kind === "companion" ? 0 : item.kind === "community" ? 1 : 2);
  return [...list].sort((a, b) => {
    const dr = rank(a) - rank(b);
    if (dr !== 0) return dr;
    if (rank(a) === 2) return timeValue(b.last_at) - timeValue(a.last_at);
    return 0;
  });
}

export interface MilestoneLike {
  kind: string;
  threshold: number;
  label?: string;
}

export interface DedupeResult<T extends MilestoneLike> {
  /** 每类只保留最新（阈值最高）一条 */
  visible: T[];
  /** 其余同类模板，折叠收起 */
  folded: T[];
}

/**
 * 大事记去重：同一 kind 只保留最新一条（threshold 最大），其余折叠。
 * 禁止同一模板在群聊里重复刷屏。
 */
export function dedupeMilestonesByKind<T extends MilestoneLike>(items: T[]): DedupeResult<T> {
  const best = new Map<string, T>();
  for (const item of items) {
    const current = best.get(item.kind);
    if (!current || item.threshold > current.threshold) best.set(item.kind, item);
  }
  const visible: T[] = [];
  const folded: T[] = [];
  for (const item of items) {
    const winner = best.get(item.kind);
    if (winner && winner === item && !visible.includes(winner)) {
      visible.push(item);
    } else {
      folded.push(item);
    }
  }
  return { visible, folded };
}

/** 议题群最后一条消息的可读摘要 */
export function previewForRoomMessage(messageType: string | null | undefined, body: string | null | undefined): string {
  const text = (body ?? "").replace(/\s+/g, " ").trim();
  if (messageType === "position_card") return text ? `[立场卡] ${text}` : "[立场卡] 有人亮出了立场";
  if (messageType === "proposal_bundle") return text ? `[方案包] ${text}` : "[方案包] 新方案包待盲评";
  if (messageType === "consensus_card") return text ? `[谈拢卡] ${text}` : "[谈拢卡] 待逐项确认";
  if (messageType === "pause_report") return text ? `[阶段报告] ${text}` : "[阶段报告] 已生成";
  if (messageType === "attachment") return text ? `[附件] ${text}` : "[附件] 新的议事证据";
  if (messageType === "voice") return "[语音] 语音消息";
  return text.slice(0, 60);
}
