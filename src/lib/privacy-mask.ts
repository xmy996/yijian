/**
 * 访客模式脱敏：手机号、身份证、门牌号一律掩码，绝不把可定位到人的信息
 * 返回给未登录游客。
 *
 * 只做展示层掩码，不改数据库原始内容；登录居民看到的仍是原文。
 */

const PHONE = /(?<!\d)(1[3-9]\d)(\d{4})(\d{4})(?!\d)/g;
const ID_CARD = /(?<!\d)(\d{6})(\d{8})(\d{3}[\dXx])(?!\d)/g;
/** 门牌：3号楼2单元501 / 12栋3单元 / 501室 */
const DOOR = /(\d{1,3})(号楼|栋|幢)(\d{1,2})(单元)(\d{3,4})?/g;
const ROOM = /(?<!\d)(\d{3,4})(室|号房)(?!\d)/g;

export function maskPrivacyText(text: string): string {
  if (!text) return "";
  return text
    .replace(PHONE, "$1****$3")
    .replace(ID_CARD, "$1********$3")
    .replace(DOOR, "$1$2*$4***")
    .replace(ROOM, "***$2");
}

/** 访客看到的发言人：只保留角色，不暴露 user id */
export function maskSenderForGuest(senderId: string | null | undefined): string | null {
  return senderId ? "guest" : null;
}

/** 访客可见的消息体：去掉可能含隐私的 payload，正文做掩码 */
export function toGuestMessage<T extends {
  sender_id?: string | null;
  body?: string | null;
  payload?: unknown;
}>(row: T): Record<string, unknown> {
  return {
    ...row,
    sender_id: null,
    body: row.body ? maskPrivacyText(row.body) : row.body ?? null,
    payload: {},
  } as Record<string, unknown>;
}
