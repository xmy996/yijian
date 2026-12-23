import type { RoomMessage } from "./types/db.ts";

/** 同一发送者 + 同一被代对象 + 相同动作，在此窗口内只展示一条 */
export const ON_BEHALF_DEDUPE_WINDOW_MS = 60_000;

function onBehalfUserId(payload: Record<string, unknown>): string {
  const id = payload.on_behalf_of_id ?? payload.on_behalf_of_user_id;
  return typeof id === "string" ? id.trim() : "";
}

function actionOf(message: RoomMessage, payload: Record<string, unknown>): string {
  if (typeof payload.action === "string" && payload.action.trim()) return payload.action.trim();
  if (payload.quick_stance === true || payload.kind === "quick_stance") {
    return `quick_stance:${String(payload.stance ?? "")}`;
  }
  if (typeof payload.kind === "string" && payload.kind.trim()) {
    return `${message.message_type}:${payload.kind.trim()}`;
  }
  return message.message_type;
}

/**
 * 展示层去重：代理表态（带 on_behalf_of_id）在同一发送者、同一被代对象、
 * 60 秒内且 action 相同时只保留一条，避免“我 · 代 · 李阿姨”重复卡片。
 * 普通消息（无代发对象）不参与去重；乐观临时消息遇到真实消息时保留真实消息。
 */
export function dedupeOnBehalfMessages(messages: RoomMessage[]): RoomMessage[] {
  const result: RoomMessage[] = [];
  const keptIndexes = new Map<string, number[]>();

  for (const message of messages) {
    const payload = (message.payload ?? {}) as Record<string, unknown>;
    const onBehalf = onBehalfUserId(payload);
    if (!message.sender_id || !onBehalf) {
      result.push(message);
      continue;
    }
    const action = actionOf(message, payload);
    const key = `${message.sender_id}::${onBehalf}::${action}`;
    const time = new Date(message.created_at).getTime();
    const indexes = keptIndexes.get(key) ?? [];
    const duplicateIndex = indexes.find((index) => {
      const existingTime = new Date(result[index].created_at).getTime();
      if (Number.isNaN(time) || Number.isNaN(existingTime)) return false;
      return Math.abs(existingTime - time) <= ON_BEHALF_DEDUPE_WINDOW_MS;
    });

    if (duplicateIndex === undefined) {
      indexes.push(result.length);
      keptIndexes.set(key, indexes);
      result.push(message);
      continue;
    }

    const existing = result[duplicateIndex];
    const existingOptimistic = Boolean((existing.payload ?? {})?.optimistic);
    const currentOptimistic = Boolean(payload.optimistic);
    if (existingOptimistic && !currentOptimistic) {
      result[duplicateIndex] = message;
    }
  }

  return result;
}
