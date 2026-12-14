/**
 * 第六十阶段：社区数字名片（荣誉实体化）。
 * 防伪码由用户 ID + 积分 + 徽章数确定性生成，便于线下扫码核验，不含手机号等隐私。
 */

export interface CommunityCardData {
  user_id: string;
  display_name: string;
  role_label: string;
  badges: string[];
  points: number;
  joined_issues: number;
  verify_code: string;
  issued_at: string;
}

function hash(input: string): number {
  let value = 0x811c9dc5;
  for (let index = 0; index < input.length; index += 1) {
    value ^= input.charCodeAt(index);
    value = Math.imul(value, 0x01000193) >>> 0;
  }
  return value >>> 0;
}

/** 8 位防伪码：同一用户、同一积分与徽章数量下稳定；积分变化会换码 */
export function cardVerifyCode(userId: string, points: number, badgeCount: number): string {
  const seed = `${userId}|${Math.max(0, Math.round(points))}|${Math.max(0, badgeCount)}`;
  const first = hash(seed).toString(36).toUpperCase().padStart(7, "0").slice(-7);
  const second = hash(`${seed}|yijian`).toString(36).toUpperCase().slice(0, 1);
  return `${first}${second}`;
}

export function verifyCardCode(
  userId: string,
  points: number,
  badgeCount: number,
  code: string
): boolean {
  return cardVerifyCode(userId, points, badgeCount) === (code ?? "").trim().toUpperCase();
}

export function cardRank(points: number): { label: string; tone: string } {
  if (points >= 120) return { label: "金牌议事人", tone: "from-amber-500 to-orange-600" };
  if (points >= 60) return { label: "银牌议事人", tone: "from-slate-400 to-slate-600" };
  if (points >= 20) return { label: "铜牌议事人", tone: "from-orange-400 to-amber-700" };
  return { label: "社区新邻居", tone: "from-teal-500 to-emerald-700" };
}

export function maskName(name: string): string {
  const clean = (name ?? "").trim();
  if (clean.length <= 1) return clean || "居民";
  if (clean.length === 2) return `${clean[0]}*`;
  return `${clean[0]}${"*".repeat(Math.min(2, clean.length - 2))}${clean[clean.length - 1]}`;
}
