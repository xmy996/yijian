export const ANONYMOUS_NAME = "匿名居民";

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
