export const ANONYMOUS_NAME = "匿名居民";

/** 匿名用户的稳定化名：同一用户始终对应同一个楼栋昵称，避免全显示“匿名居民” */
export function anonymousNeighborName(userId: string): string {
  let hash = 2166136261;
  for (let index = 0; index < userId.length; index += 1) {
    hash ^= userId.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  const building = (Math.abs(hash) % 9) + 1;
  return `${building}号楼匿名邻居`;
}

/** 解析对外展示名：未脱敏用真实昵称，脱敏后换成稳定的楼栋匿名昵称 */
export function resolveDisplayName(
  displayName: string | null | undefined,
  userId: string | null | undefined
): string {
  const name = (displayName ?? "").trim();
  if (!name || name === ANONYMOUS_NAME) {
    return userId ? anonymousNeighborName(userId) : "一位邻居";
  }
  return name;
}

/** 只脱敏身份字段，保留立场、理由、少数意见与全部议事证据。 */
export function anonymizeMessagePayload(payload: unknown): Record<string, unknown> {
  const source = payload && typeof payload === "object" && !Array.isArray(payload) ? payload : {};
  return {
    ...(source as Record<string, unknown>),
    author_name: ANONYMOUS_NAME,
    display_name: ANONYMOUS_NAME,
    sender_name: ANONYMOUS_NAME,
  };
}
