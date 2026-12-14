import type { createAdminClient } from "@/lib/supabase/admin";
import type { EmergencyAction } from "@/lib/emergency";

type Admin = ReturnType<typeof createAdminClient>;

/**
 * 紧急直通车同样不新增表：
 * - emergency_declared：metadata { title, reason, community_id, building }
 * - emergency_response：metadata { action: agree|review }，同一人只取最新一次
 * - emergency_archived：metadata { agrees, owner_count, required }
 */
export const EMERGENCY_DECLARED_ACTION = "emergency_declared";
export const EMERGENCY_RESPONSE_ACTION = "emergency_response";
export const EMERGENCY_ARCHIVED_ACTION = "emergency_archived";

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

export interface EmergencyDeclaration {
  issue_id: string;
  title: string;
  reason: string;
  building: string | null;
  community_id: string;
  declared_at: string;
}

export async function declareEmergency(
  admin: Admin,
  input: {
    issueId: string;
    actorId: string;
    communityId: string;
    title: string;
    reason: string;
    building: string | null;
  }
): Promise<EmergencyDeclaration> {
  const { data, error } = await admin
    .from("audit_logs")
    .insert({
      actor_id: input.actorId,
      action: EMERGENCY_DECLARED_ACTION,
      target_type: "issue",
      target_id: input.issueId,
      metadata: {
        community_id: input.communityId,
        title: input.title,
        reason: input.reason,
        building: input.building,
      },
    })
    .select("created_at")
    .single();
  if (error) throw error;
  return {
    issue_id: input.issueId,
    title: input.title,
    reason: input.reason,
    building: input.building,
    community_id: input.communityId,
    declared_at: data.created_at as string,
  };
}

export async function getEmergencyDeclaration(
  admin: Admin,
  issueId: string
): Promise<EmergencyDeclaration | null> {
  const { data } = await admin
    .from("audit_logs")
    .select("metadata, created_at")
    .eq("action", EMERGENCY_DECLARED_ACTION)
    .eq("target_id", issueId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!data) return null;
  const metadata = record(data.metadata);
  return {
    issue_id: issueId,
    title: typeof metadata.title === "string" ? metadata.title : "紧急事项",
    reason: typeof metadata.reason === "string" ? metadata.reason : "",
    building: typeof metadata.building === "string" ? metadata.building : null,
    community_id: typeof metadata.community_id === "string" ? metadata.community_id : "",
    declared_at: data.created_at as string,
  };
}

export async function recordEmergencyResponse(
  admin: Admin,
  input: { issueId: string; actorId: string; action: EmergencyAction }
): Promise<void> {
  const { error } = await admin.from("audit_logs").insert({
    actor_id: input.actorId,
    action: EMERGENCY_RESPONSE_ACTION,
    target_type: "issue",
    target_id: input.issueId,
    metadata: { action: input.action },
  });
  if (error) throw error;
}

/** 同一业主多次点击只按最后一次计入，避免“手抖刷同意” */
export async function getEmergencyResponses(
  admin: Admin,
  issueId: string,
  userId: string
): Promise<{ agrees: string[]; reviews: string[]; myAction: EmergencyAction | null }> {
  const { data } = await admin
    .from("audit_logs")
    .select("actor_id, metadata, created_at")
    .eq("action", EMERGENCY_RESPONSE_ACTION)
    .eq("target_id", issueId)
    .order("created_at", { ascending: true });
  const latest = new Map<string, EmergencyAction>();
  for (const row of data ?? []) {
    const action = record(row.metadata).action;
    if (action === "agree" || action === "review") latest.set(row.actor_id as string, action);
  }
  const agrees: string[] = [];
  const reviews: string[] = [];
  for (const [userId, action] of latest.entries()) {
    if (action === "agree") agrees.push(userId);
    else reviews.push(userId);
  }
  return { agrees, reviews, myAction: latest.get(userId) ?? null };
}

export async function archiveEmergency(
  admin: Admin,
  input: { issueId: string; actorId: string; agrees: number; ownerCount: number; required: number }
): Promise<void> {
  const { data: existing } = await admin
    .from("audit_logs")
    .select("id")
    .eq("action", EMERGENCY_ARCHIVED_ACTION)
    .eq("target_id", input.issueId)
    .limit(1)
    .maybeSingle();
  if (existing) return;
  await admin.from("audit_logs").insert({
    actor_id: input.actorId,
    action: EMERGENCY_ARCHIVED_ACTION,
    target_type: "issue",
    target_id: input.issueId,
    metadata: {
      agrees: input.agrees,
      owner_count: input.ownerCount,
      required: input.required,
    },
  });
}

export async function getEmergencyArchive(
  admin: Admin,
  issueId: string
): Promise<{ archived: boolean; agrees: number; ownerCount: number; at: string | null }> {
  const { data } = await admin
    .from("audit_logs")
    .select("metadata, created_at")
    .eq("action", EMERGENCY_ARCHIVED_ACTION)
    .eq("target_id", issueId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!data) return { archived: false, agrees: 0, ownerCount: 0, at: null };
  const metadata = record(data.metadata);
  return {
    archived: true,
    agrees: typeof metadata.agrees === "number" ? metadata.agrees : 0,
    ownerCount: typeof metadata.owner_count === "number" ? metadata.owner_count : 0,
    at: data.created_at as string,
  };
}
