import type { RoomMessage } from "@/lib/types/db";

/**
 * 乐观更新（纯函数）：
 * 用户点击发送的瞬间先插入一条本地临时消息，等服务端返回后再“结算”为真实消息。
 * 临时消息 id 以 temp- 开头，不会与数据库 uuid 冲突，Realtime 到达时可安全去重。
 */

export type OutboxState = "sending" | "failed";

export function tempMessageId(): string {
  const random =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  return `temp-${random}`;
}

export interface OptimisticInput {
  issueId: string;
  userId: string | null;
  body: string;
  messageType: RoomMessage["message_type"];
  payload?: Record<string, unknown>;
}

export function buildOptimisticMessage(input: OptimisticInput): RoomMessage {
  return {
    id: tempMessageId(),
    issue_id: input.issueId,
    sender_id: input.userId,
    message_type: input.messageType,
    body: input.body,
    payload: { ...(input.payload ?? {}), optimistic: true },
    round_number: 0,
    created_at: new Date().toISOString(),
  };
}

/**
 * 结算：用服务端真实消息替换临时消息。
 * - 若 Realtime 已先插入同一条真实消息，则只删除临时消息，避免重复；
 * - 否则原位替换，并按时间排序。
 */
export function settleOptimistic(
  list: RoomMessage[],
  tempId: string,
  real: RoomMessage
): RoomMessage[] {
  const withoutTemp = list.filter((item) => item.id !== tempId);
  if (withoutTemp.some((item) => item.id === real.id)) return withoutTemp;
  return [...withoutTemp, real].sort((a, b) => a.created_at.localeCompare(b.created_at));
}

/** 回滚：发送失败时移除临时消息（调用方可同时把内容放回输入框） */
export function rollbackOptimistic(list: RoomMessage[], tempId: string): RoomMessage[] {
  return list.filter((item) => item.id !== tempId);
}
