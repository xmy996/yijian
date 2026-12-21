/**
 * 第七十五阶段：预登记白名单纯逻辑（服务端校验用，不对外暴露名单）。
 * 不新增表：名单条目复用 audit_logs(action=community_whitelist_entry)。
 */

export const WHITELIST_ENTRY_ACTION = "community_whitelist_entry";
export const WHITELIST_SETTINGS_ACTION = "community_whitelist_settings";
export const WHITELIST_ATTEMPT_ACTION = "community_whitelist_attempt";
export const WHITELIST_MAX_ATTEMPTS = 5;
export const WHITELIST_ATTEMPT_WINDOW_MS = 15 * 60 * 1000;

export interface WhitelistEntryInput {
  community_id: string;
  name: string;
  building: string;
  room: string;
  phone_tail: string;
  role: string;
  invite_code: string;
}

export interface WhitelistMatchResult {
  matched: boolean;
  factors: number;
  entry?: WhitelistEntryInput;
}

export function normalizeWhitelistName(value: unknown): string {
  return String(value ?? "").replace(/\s+/g, "").trim().slice(0, 30);
}

/** 楼栋支持 1—6 号楼，也接受自定义楼栋文本（如 A栋），统一去空格。 */
export function normalizeWhitelistBuilding(value: unknown): string {
  return String(value ?? "").replace(/\s+/g, "").trim().slice(0, 20);
}

export function normalizeWhitelistRoom(value: unknown): string {
  return String(value ?? "").replace(/\s+/g, "").trim().slice(0, 20);
}

export function normalizeWhitelistPhoneTail(value: unknown): string {
  const digits = String(value ?? "").replace(/\D/g, "");
  return digits.length >= 4 ? digits.slice(-4) : "";
}

export function normalizeInviteCode(value: unknown): string {
  return String(value ?? "").trim().toUpperCase().slice(0, 32);
}

function sameBuildingRoom(entry: WhitelistEntryInput, building: string, room: string): boolean {
  if (!building || !entry.building) return false;
  if (normalizeWhitelistBuilding(entry.building) !== normalizeWhitelistBuilding(building)) return false;
  if (!entry.room) return true;
  if (!room) return false;
  return normalizeWhitelistRoom(entry.room) === normalizeWhitelistRoom(room);
}

/**
 * 至少两要素匹配，且必须包含姓名与（手机尾号或邀请码）之一：
 * - 姓名 + 手机尾号
 * - 姓名 + 邀请码
 * - 姓名 + 楼栋/房号 + 手机尾号/邀请码
 * 不返回任何可枚举提示。
 */
export function matchWhitelistEntry(
  entries: WhitelistEntryInput[],
  input: {
    name?: unknown;
    building?: unknown;
    room?: unknown;
    phone_tail?: unknown;
    invite_code?: unknown;
    community_id?: string | null;
  }
): WhitelistMatchResult {
  const name = normalizeWhitelistName(input.name);
  const building = normalizeWhitelistBuilding(input.building);
  const room = normalizeWhitelistRoom(input.room);
  const phone = normalizeWhitelistPhoneTail(input.phone_tail);
  const code = normalizeInviteCode(input.invite_code);
  if (!name) return { matched: false, factors: 0 };

  let best: WhitelistMatchResult = { matched: false, factors: 0 };
  for (const entry of entries) {
    if (input.community_id && entry.community_id !== input.community_id) continue;
    const nameOk = normalizeWhitelistName(entry.name) === name;
    if (!nameOk) continue;
    const buildingOk = sameBuildingRoom(entry, building, room);
    const phoneOk = Boolean(phone && normalizeWhitelistPhoneTail(entry.phone_tail) === phone);
    const codeOk = Boolean(code && entry.invite_code && normalizeInviteCode(entry.invite_code) === code);
    if (!phoneOk && !codeOk) continue;
    const factors = 1 + (buildingOk ? 1 : 0) + (phoneOk ? 1 : 0) + (codeOk ? 1 : 0);
    if (factors >= 2 && factors > best.factors) {
      best = { matched: true, factors, entry };
    }
  }
  return best;
}

export function describeWhitelistFactors(entry: WhitelistEntryInput, input: {
  building?: unknown;
  room?: unknown;
  phone_tail?: unknown;
  invite_code?: unknown;
}): number {
  const nameOk = true;
  const buildingOk = sameBuildingRoom(entry, normalizeWhitelistBuilding(input.building), normalizeWhitelistRoom(input.room));
  const phoneOk = Boolean(normalizeWhitelistPhoneTail(input.phone_tail) && normalizeWhitelistPhoneTail(entry.phone_tail) === normalizeWhitelistPhoneTail(input.phone_tail));
  const codeOk = Boolean(normalizeInviteCode(input.invite_code) && entry.invite_code && normalizeInviteCode(entry.invite_code) === normalizeInviteCode(input.invite_code));
  return (nameOk ? 1 : 0) + (buildingOk ? 1 : 0) + (phoneOk ? 1 : 0) + (codeOk ? 1 : 0);
}

export function whitelistRoleToProfileRole(role: unknown): "resident" | "facilitator" | "committee" | "admin" {
  const value = String(role ?? "").trim();
  if (value === "admin" || value === "管理员" || value === "居委会主任") return "admin";
  if (value === "facilitator" || value === "主持人") return "facilitator";
  if (value === "committee" || value === "物业" || value === "物业协管员") return "committee";
  return "resident";
}

export function isAttemptLimited(attempts: number): boolean {
  return attempts >= WHITELIST_MAX_ATTEMPTS;
}
