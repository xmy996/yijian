/**
 * 第六十七阶段：社区大群成员私聊（复用 audit_logs action=direct_message，不新增表）。
 * 这里只放纯函数：会话 id 约定、名称、私聊可见范围过滤，便于单测与前后端复用。
 */

export const DIRECT_MESSAGE_ACTION = "direct_message";

export function directConversationId(peerId: string): string {
  return `dm:${peerId}`;
}

export function parseDirectConversationId(id: string): string | null {
  const matched = /^dm:([0-9a-fA-F-]{36})$/.exec(id);
  return matched ? matched[1] : null;
}

export function directConversationName(peerName: string): string {
  const name = peerName.trim() || "邻居";
  return `与 ${name} 的私聊`;
}

export interface DirectMessageMeta {
  community_id?: unknown;
  from_id?: unknown;
  from_name?: unknown;
  to_id?: unknown;
  to_name?: unknown;
  body?: unknown;
}

/** 只允许私聊双方看到；社区不一致、字段缺失或第三方记录一律过滤 */
export function directMessageVisibleTo(
  meta: DirectMessageMeta,
  viewerId: string,
  peerId: string,
  communityId: string
): boolean {
  if (meta.community_id !== communityId) return false;
  const fromId = typeof meta.from_id === "string" ? meta.from_id : "";
  const toId = typeof meta.to_id === "string" ? meta.to_id : "";
  if (!fromId || !toId || fromId === toId) return false;
  if (typeof meta.body !== "string" || !meta.body.trim()) return false;
  return (fromId === viewerId && toId === peerId) || (fromId === peerId && toId === viewerId);
}
