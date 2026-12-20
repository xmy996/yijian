import type { createAdminClient } from "@/lib/supabase/admin";

type Admin = ReturnType<typeof createAdminClient>;

/**
 * 跨议题统筹不新增表：沿用 audit_logs。
 * - issue_link_created：metadata { community_id, issue_ids, note, joint_id }
 * - issue_merged：metadata { community_id, issue_ids, joint_id, joint_title, note }
 * 原议题的时间线、立场卡与共识卡全部保留，只追加互相引用。
 */
export const ISSUE_LINK_ACTION = "issue_link_created";
export const ISSUE_MERGE_ACTION = "issue_merged";

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

export interface IssueRelation {
  id: string;
  kind: "link" | "merge";
  joint_id: string;
  issue_ids: string[];
  issue_titles: string[];
  joint_title: string | null;
  note: string;
  at: string;
}

export async function createIssueRelation(
  admin: Admin,
  input: {
    communityId: string;
    actorId: string;
    issueIds: string[];
    kind: "link" | "merge";
    jointTitle?: string | null;
    note?: string | null;
  }
): Promise<{ id: string; joint_id: string }> {
  const jointId = crypto.randomUUID();
  const { data, error } = await admin
    .from("audit_logs")
    .insert({
      actor_id: input.actorId,
      action: input.kind === "merge" ? ISSUE_MERGE_ACTION : ISSUE_LINK_ACTION,
      target_type: "community",
      target_id: null,
      metadata: {
        community_id: input.communityId,
        issue_ids: input.issueIds,
        joint_id: jointId,
        joint_title: input.jointTitle ?? null,
        note: input.note ?? null,
      },
    })
    .select("id")
    .single();
  if (error) throw error;
  return { id: data.id as string, joint_id: jointId };
}

async function rowsFor(admin: Admin, issueId: string, action: string) {
  const { data } = await admin
    .from("audit_logs")
    .select("id, metadata, created_at")
    .eq("action", action)
    .contains("metadata", { issue_ids: [issueId] })
    .order("created_at", { ascending: false })
    .limit(30);
  return data ?? [];
}

/** 某议题的全部关联：既包含“建立关联”，也包含“合并为联合议题” */
export async function listIssueRelations(admin: Admin, issueId: string): Promise<IssueRelation[]> {
  const [linkRows, mergeRows] = await Promise.all([
    rowsFor(admin, issueId, ISSUE_LINK_ACTION),
    rowsFor(admin, issueId, ISSUE_MERGE_ACTION),
  ]);

  const relations: IssueRelation[] = [];
  for (const [kind, rows] of [
    ["link", linkRows],
    ["merge", mergeRows],
  ] as const) {
    for (const row of rows) {
      const meta = record(row.metadata);
      const issueIds = Array.isArray(meta.issue_ids)
        ? meta.issue_ids.filter((id): id is string => typeof id === "string")
        : [];
      if (issueIds.length === 0) continue;
      relations.push({
        id: row.id as string,
        kind,
        joint_id: text(meta.joint_id),
        issue_ids: issueIds,
        issue_titles: [],
        joint_title: text(meta.joint_title) || null,
        note: text(meta.note),
        at: row.created_at as string,
      });
    }
  }
  if (relations.length === 0) return relations;

  const allIds = [...new Set(relations.flatMap((item) => item.issue_ids))];
  const { data: issueRows } = await admin.from("issues").select("id, title").in("id", allIds);
  const titleOf = new Map((issueRows ?? []).map((row) => [row.id as string, (row.title as string) ?? "未命名议题"]));
  return relations
    .map((item) => ({
      ...item,
      issue_titles: item.issue_ids.map((id) => titleOf.get(id) ?? "未命名议题"),
    }))
    .sort((a, b) => (a.at < b.at ? 1 : -1));
}
