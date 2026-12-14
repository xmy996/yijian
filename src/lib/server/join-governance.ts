import type { createAdminClient } from "@/lib/supabase/admin";
import { resolveDisplayName } from "@/lib/privacy";

type Admin = ReturnType<typeof createAdminClient>;

export type JoinPolicy = "open" | "approval";

export const JOIN_ROLES = ["resident", "committee", "property_management"] as const;
export type JoinRole = (typeof JOIN_ROLES)[number];

export function normalizeJoinRole(value: unknown): JoinRole {
  return typeof value === "string" && (JOIN_ROLES as readonly string[]).includes(value)
    ? (value as JoinRole)
    : "resident";
}

export interface JoinRequestItem {
  id: string;
  user_id: string;
  display_name: string;
  created_at: string;
}

/**
 * 准入治理：为避免额外建表阻塞上线，复用 audit_logs 作为“申请/审批/策略”的可追溯存储。
 * - 策略：最新一条 action=join_policy_set 的 metadata.policy 决定加入方式（默认 open）。
 * - 申请：action=join_request，metadata 记录 display_name。
 * - 审批：action=join_request_approved / join_request_rejected，metadata.request_id 指向申请。
 * 所有准入动作都留审计痕迹，符合“状态在库里、可回溯”的原则。
 */
export async function getJoinPolicy(admin: Admin, issueId: string): Promise<JoinPolicy> {
  const { data } = await admin
    .from("audit_logs")
    .select("metadata")
    .eq("action", "join_policy_set")
    .eq("target_type", "issue")
    .eq("target_id", issueId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  const policy = (data?.metadata as Record<string, unknown> | null)?.policy;
  return policy === "approval" ? "approval" : "open";
}

export async function setJoinPolicy(admin: Admin, issueId: string, actorId: string, policy: JoinPolicy) {
  const { error } = await admin.from("audit_logs").insert({
    actor_id: actorId,
    action: "join_policy_set",
    target_type: "issue",
    target_id: issueId,
    metadata: { policy },
  });
  if (error) throw error;
}

export async function listPendingJoinRequests(admin: Admin, issueId: string): Promise<JoinRequestItem[]> {
  const [{ data: requests }, { data: decisions }, { data: members }] = await Promise.all([
    admin
      .from("audit_logs")
      .select("id, actor_id, metadata, created_at")
      .eq("action", "join_request")
      .eq("target_type", "issue")
      .eq("target_id", issueId)
      .order("created_at", { ascending: true }),
    admin
      .from("audit_logs")
      .select("metadata")
      .eq("target_type", "issue")
      .eq("target_id", issueId)
      .in("action", ["join_request_approved", "join_request_rejected"]),
    admin.from("issue_members").select("user_id").eq("issue_id", issueId),
  ]);

  if (!requests || requests.length === 0) return [];

  const decided = new Set(
    (decisions ?? [])
      .map((row) => (row.metadata as Record<string, unknown> | null)?.request_id)
      .filter((value): value is string => typeof value === "string")
  );
  const memberIds = new Set((members ?? []).map((row) => row.user_id as string));

  return requests
    .filter((row) => !decided.has(row.id as string) && !memberIds.has(row.actor_id as string))
    .map((row) => ({
      id: row.id as string,
      user_id: row.actor_id as string,
      display_name: ((row.metadata as Record<string, unknown> | null)?.display_name as string | undefined) ?? "居民",
      created_at: row.created_at as string,
    }));
}

export async function createJoinRequest(
  admin: Admin,
  issueId: string,
  userId: string,
  displayName: string,
  stakeholderType: JoinRole = "resident"
) {
  const pending = await listPendingJoinRequests(admin, issueId);
  if (pending.some((item) => item.user_id === userId)) return;
  await admin.from("audit_logs").insert({
    actor_id: userId,
    action: "join_request",
    target_type: "issue",
    target_id: issueId,
    metadata: { status: "pending", display_name: displayName, stakeholder_type: stakeholderType },
  });
}

export async function decideJoinRequest(
  admin: Admin,
  issueId: string,
  actorId: string,
  requestId: string,
  decision: "approved" | "rejected"
): Promise<{ ok: boolean; error?: string }> {
  const { data: request } = await admin
    .from("audit_logs")
    .select("id, actor_id, metadata")
    .eq("id", requestId)
    .eq("action", "join_request")
    .eq("target_type", "issue")
    .eq("target_id", issueId)
    .maybeSingle();
  if (!request) return { ok: false, error: "REQUEST_NOT_FOUND" };

  const displayName =
    ((request.metadata as Record<string, unknown> | null)?.display_name as string | undefined) ?? "新成员";
  const stakeholderType = normalizeJoinRole(
    (request.metadata as Record<string, unknown> | null)?.stakeholder_type
  );

  if (decision === "approved") {
    const { error: memberError } = await admin
      .from("issue_members")
      .upsert(
        { issue_id: issueId, user_id: request.actor_id, stakeholder_type: stakeholderType },
        { onConflict: "issue_id,user_id", ignoreDuplicates: true }
      );
    if (memberError) return { ok: false, error: memberError.message };
    await admin.from("room_messages").insert({
      issue_id: issueId,
      sender_id: request.actor_id,
      message_type: "system",
      body: `『${resolveDisplayName(displayName, request.actor_id as string)}』加入了议题。`,
    });
  }

  await admin.from("audit_logs").insert({
    actor_id: actorId,
    action: decision === "approved" ? "join_request_approved" : "join_request_rejected",
    target_type: "issue",
    target_id: issueId,
    metadata: { request_id: requestId, user_id: request.actor_id },
  });

  return { ok: true };
}
