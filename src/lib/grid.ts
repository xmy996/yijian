/**
 * 微观网格议事：议题的可见范围。
 * 真实社区里，很多事只需要 3 号楼或 1 单元讨论，不必全小区开大会。
 *
 * 约束：
 * - 范围只有“全小区”和“指定楼栋”两种；
 * - 楼栋级议题只推送给绑定了对应楼栋的居民；
 * - 发起人始终能看到自己发起的议题；
 * - 未绑定楼栋的居民看不到楼栋级议题（先去个人资料里绑定）。
 */

export type IssueScope = "community" | "building";

export interface IssueScopeRecord {
  issue_id: string;
  scope: IssueScope;
  buildings: string[];
}

export const BUILDING_OPTIONS = [
  "1号楼",
  "2号楼",
  "3号楼",
  "4号楼",
  "5号楼",
  "6号楼",
] as const;

export function normalizeIssueScope(value: unknown): IssueScope {
  return value === "building" ? "building" : "community";
}

export function normalizeBuildings(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const valid = new Set<string>(BUILDING_OPTIONS);
  return [...new Set(value.filter((item): item is string => typeof item === "string" && valid.has(item)))];
}

export type IssueScopeValidation =
  | { ok: true; scope: IssueScope; buildings: string[] }
  | { ok: false; code: "BUILDING_REQUIRED"; message: string };

export function validateIssueScope(value: unknown, buildingsValue: unknown): IssueScopeValidation {
  const scope = normalizeIssueScope(value);
  const buildings = normalizeBuildings(buildingsValue);
  if (scope === "building" && buildings.length === 0) {
    return { ok: false, code: "BUILDING_REQUIRED", message: "请选择至少一个楼栋/单元" };
  }
  return { ok: true, scope, buildings: scope === "building" ? buildings : [] };
}

export function scopeLabel(scope: IssueScope, buildings: string[]): string {
  if (scope === "community") return "全小区可见";
  if (buildings.length === 0) return "楼栋级";
  return `${buildings.join("、")} 专属`;
}

/** 某居民是否能看到某议题 */
export function issueVisibleToBuilding(input: {
  scope: IssueScope;
  buildings: string[];
  createdBy: string | null;
  userId: string;
  userBuilding: string;
}): boolean {
  if (input.scope === "community") return true;
  if (input.createdBy && input.createdBy === input.userId) return true;
  return Boolean(input.userBuilding) && input.buildings.includes(input.userBuilding);
}

/** 当前议题与历史议题是否有楼栋交集（用于 AI 检索时过滤其他楼栋数据） */
export function sharesBuilding(
  current: { scope: IssueScope; buildings: string[] } | null,
  other: { scope: IssueScope; buildings: string[] } | null
): boolean {
  if (!current || current.scope === "community") return true;
  if (!other || other.scope === "community") return true;
  return other.buildings.some((building) => current.buildings.includes(building));
}
