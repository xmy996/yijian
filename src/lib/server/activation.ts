import { canActivateTo, type UserRole } from "../roles.ts";

/**
 * 服务端激活码（仅供 API 路由使用，绝不进入客户端 bundle）。
 * 默认值可用环境变量覆盖，方便正式部署时更换暗号。
 *
 * 设计：所有注册用户默认 resident；只有输入正确暗号才会升级为
 * admin（居委会主任）或 facilitator（物业/协管员）。
 */
const DEFAULT_ADMIN_CODE = "YJ-ADMIN-2026";
const DEFAULT_PROPERTY_CODE = "YJ-PROPERTY-2026";

function envOr(key: string, fallback: string): string {
  const value = process.env[key];
  return value && value.trim() ? value.trim() : fallback;
}

export function adminActivationCode(): string {
  return envOr("ADMIN_ACTIVATION_CODE", DEFAULT_ADMIN_CODE);
}

export function propertyActivationCode(): string {
  return envOr("PROPERTY_ACTIVATION_CODE", DEFAULT_PROPERTY_CODE);
}

/** 治理台【团队与权限】展示用的邀请码（仅管理端 API 返回） */
export function getActivationCodes(): { admin: string; property: string } {
  return { admin: adminActivationCode(), property: propertyActivationCode() };
}

export interface ActivationResult {
  role: UserRole;
  /** 该激活码对应的身份名称，用于前端提示 */
  label: string;
}

/**
 * 解析激活码。大小写不敏感、忽略首尾空白。
 * 无效返回 null。
 */
export function resolveActivationCode(raw: string | null | undefined): ActivationResult | null {
  if (typeof raw !== "string") return null;
  const code = raw.trim().toUpperCase();
  if (!code) return null;
  if (code === adminActivationCode().toUpperCase()) {
    return { role: "admin", label: "居委会主任" };
  }
  if (code === propertyActivationCode().toUpperCase()) {
    return { role: "facilitator", label: "物业 / 协管员" };
  }
  return null;
}

export type ActivationDecision =
  | { ok: true; role: UserRole; label: string }
  | { ok: false; code: "INVALID_CODE" | "ALREADY_HIGHER"; message: string };

/**
 * 结合当前角色判定能否激活：
 * - 无效码 → INVALID_CODE
 * - 目标角色不高于当前角色（已是同权限或更高）→ 无需重复激活
 */
export function decideActivation(currentRole: string | null | undefined, raw: string): ActivationDecision {
  const resolved = resolveActivationCode(raw);
  if (!resolved) {
    return { ok: false, code: "INVALID_CODE", message: "激活码无效，请向居委会确认后重试。" };
  }
  if (!canActivateTo(currentRole, resolved.role)) {
    return {
      ok: false,
      code: "ALREADY_HIGHER",
      message: `你当前的身份权限已不低于「${resolved.label}」，无需重复激活。`,
    };
  }
  return { ok: true, role: resolved.role, label: resolved.label };
}
