import type { createAdminClient } from "@/lib/supabase/admin";
import {
  normalizeBuildings,
  normalizeIssueScope,
  type IssueScope,
  type IssueScopeRecord,
} from "@/lib/grid";

type Admin = ReturnType<typeof createAdminClient>;

/**
 * 不新增表：楼栋范围与用户所属楼栋都复用 audit_logs。
 * - 用户绑定楼栋：action=user_building，metadata.building
 * - 议题范围：action=issue_scope，metadata.scope / metadata.buildings
 * 每个对象以其最新一条记录为准。
 */
export const USER_BUILDING_ACTION = "user_building";
export const ISSUE_SCOPE_ACTION = "issue_scope";

export async function getUserBuilding(admin: Admin, userId: string): Promise<string> {
  const { data } = await admin
    .from("audit_logs")
    .select("metadata, created_at")
    .eq("action", USER_BUILDING_ACTION)
    .eq("actor_id", userId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  const metadata = (data?.metadata ?? {}) as Record<string, unknown>;
  return typeof metadata.building === "string" ? metadata.building : "";
}

export async function setUserBuilding(
  admin: Admin,
  userId: string,
  building: string
): Promise<void> {
  const { error } = await admin.from("audit_logs").insert({
    actor_id: userId,
    action: USER_BUILDING_ACTION,
    target_type: "profile",
    target_id: userId,
    metadata: { building },
  });
  if (error) throw error;
}

export async function setIssueScope(
  admin: Admin,
  input: { issueId: string; actorId: string; scope: IssueScope; buildings: string[] }
): Promise<void> {
  const { error } = await admin.from("audit_logs").insert({
    actor_id: input.actorId,
    action: ISSUE_SCOPE_ACTION,
    target_type: "issue",
    target_id: input.issueId,
    metadata: {
      scope: input.scope,
      buildings: normalizeBuildings(input.buildings),
    },
  });
  if (error) throw error;
}

export async function getIssueScopeMap(
  admin: Admin,
  issueIds: string[]
): Promise<Map<string, IssueScopeRecord>> {
  const map = new Map<string, IssueScopeRecord>();
  if (issueIds.length === 0) return map;
  const { data } = await admin
    .from("audit_logs")
    .select("target_id, metadata, created_at")
    .eq("action", ISSUE_SCOPE_ACTION)
    .eq("target_type", "issue")
    .in("target_id", issueIds)
    .order("created_at", { ascending: true });
  for (const row of data ?? []) {
    const metadata = (row.metadata ?? {}) as Record<string, unknown>;
    const issueId = row.target_id as string;
    map.set(issueId, {
      issue_id: issueId,
      scope: normalizeIssueScope(metadata.scope),
      buildings: normalizeBuildings(metadata.buildings),
    });
  }
  return map;
}

export async function getIssueScope(
  admin: Admin,
  issueId: string
): Promise<IssueScopeRecord> {
  const map = await getIssueScopeMap(admin, [issueId]);
  return map.get(issueId) ?? { issue_id: issueId, scope: "community", buildings: [] };
}
