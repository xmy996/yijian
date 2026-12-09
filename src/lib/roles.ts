/**
 * 角色体系的纯函数（客户端安全）：
 * - 不包含任何激活码明文，避免打包进居民端 JS 造成泄露。
 * - 激活码的比对只在服务端 src/lib/server/activation.ts 进行。
 */

export type UserRole = "resident" | "facilitator" | "admin" | "expert" | "observer";

export const ROLE_LABELS: Record<string, string> = {
  resident: "普通居民",
  facilitator: "物业 / 协管员",
  admin: "居委会主任",
  expert: "专家",
  observer: "观察员",
};

/** 具备管理端（治理台）权限的角色 */
export function isManagementRole(role: string | null | undefined): boolean {
  return role === "admin" || role === "facilitator";
}

/** 官方成员（会在议见厅展示官方徽章） */
export function isOfficialRole(role: string | null | undefined): boolean {
  return role === "admin" || role === "facilitator";
}

const ROLE_RANK: Record<string, number> = {
  resident: 0,
  observer: 0,
  expert: 1,
  facilitator: 2,
  admin: 3,
};

/** 激活码只能“升级”身份，不能把更高权限降级 */
export function canActivateTo(currentRole: string | null | undefined, targetRole: UserRole): boolean {
  const current = ROLE_RANK[currentRole ?? "resident"] ?? 0;
  const target = ROLE_RANK[targetRole] ?? 0;
  return target > current;
}

export function roleLabel(role: string | null | undefined): string {
  return ROLE_LABELS[role ?? "resident"] ?? (role ?? "普通居民");
}
