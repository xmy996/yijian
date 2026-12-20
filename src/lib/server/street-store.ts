import type { createAdminClient } from "@/lib/supabase/admin";
import {
  isStreetTokenActive,
  streetExpiry,
  streetFilingNote,
  STREET_TOKEN_TTL_HOURS,
  type StreetEmergencyRow,
  type StreetRedlineRow,
} from "@/lib/street-access";
import { getIssueCommunityMap, resolveIssueCommunity } from "@/lib/server/community-store";
import { EMERGENCY_ARCHIVED_ACTION } from "@/lib/server/emergency-store";

type Admin = ReturnType<typeof createAdminClient>;

/**
 * 街道办穿透监管不新增表：沿用 audit_logs。
 * - street_access_granted：target_id = token（即本条记录 id），metadata { community_id, note, ttl_hours }
 * - emergency_filing_confirmed：target_id = 议题 id，metadata { community_id, token, note }
 */
export const STREET_ACCESS_ACTION = "street_access_granted";
export const STREET_FILING_ACTION = "emergency_filing_confirmed";
export const REDLINE_BLOCKED_ACTION = "compliance_redline_blocked";

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

export interface StreetGrantView {
  token: string;
  community_id: string;
  created_at: string;
  expires_at: string;
  note: string;
  active: boolean;
}

export async function grantStreetAccess(
  admin: Admin,
  input: { communityId: string; actorId: string; note?: string | null }
): Promise<StreetGrantView> {
  const { data, error } = await admin
    .from("audit_logs")
    .insert({
      actor_id: input.actorId,
      action: STREET_ACCESS_ACTION,
      target_type: "community",
      target_id: null,
      metadata: {
        community_id: input.communityId,
        note: input.note ?? null,
        ttl_hours: STREET_TOKEN_TTL_HOURS,
      },
    })
    .select("id, created_at")
    .single();
  if (error) throw error;
  const createdAt = data.created_at as string;
  return {
    token: data.id as string,
    community_id: input.communityId,
    created_at: createdAt,
    expires_at: streetExpiry(createdAt),
    note: input.note ?? "",
    active: true,
  };
}

export async function getStreetGrant(admin: Admin, token: string): Promise<StreetGrantView | null> {
  const { data } = await admin
    .from("audit_logs")
    .select("id, metadata, created_at")
    .eq("action", STREET_ACCESS_ACTION)
    .eq("id", token)
    .maybeSingle();
  if (!data) return null;
  const meta = record(data.metadata);
  const createdAt = data.created_at as string;
  return {
    token: data.id as string,
    community_id: text(meta.community_id),
    created_at: createdAt,
    expires_at: streetExpiry(createdAt),
    note: text(meta.note),
    active: isStreetTokenActive(createdAt),
  };
}

export async function listStreetGrants(admin: Admin, communityId: string): Promise<StreetGrantView[]> {
  const { data } = await admin
    .from("audit_logs")
    .select("id, metadata, created_at")
    .eq("action", STREET_ACCESS_ACTION)
    .order("created_at", { ascending: false })
    .limit(100);
  return (data ?? [])
    .map((row) => {
      const meta = record(row.metadata);
      if (text(meta.community_id) !== communityId) return null;
      const createdAt = row.created_at as string;
      return {
        token: row.id as string,
        community_id: communityId,
        created_at: createdAt,
        expires_at: streetExpiry(createdAt),
        note: text(meta.note),
        active: isStreetTokenActive(createdAt),
      };
    })
    .filter((item): item is StreetGrantView => Boolean(item))
    .slice(0, 10);
}

export interface StreetSnapshot {
  community_id: string;
  issues: Array<{ id: string; title: string; current_stage: string; closure_type: string | null; closed_at: string | null }>;
  redlines: StreetRedlineRow[];
  emergencies: StreetEmergencyRow[];
}

export async function buildStreetSnapshot(admin: Admin, communityId: string): Promise<StreetSnapshot> {
  const { data: issueRows } = await admin
    .from("issues")
    .select("id, title, current_stage, closure_type, closed_at, created_at")
    .order("created_at", { ascending: false })
    .limit(600);
  const map = await getIssueCommunityMap(admin, (issueRows ?? []).map((row) => row.id as string));
  const issues = (issueRows ?? [])
    .filter((row) => resolveIssueCommunity(row.id as string, map) === communityId)
    .map((row) => ({
      id: row.id as string,
      title: (row.title as string) ?? "未命名议题",
      current_stage: (row.current_stage as string) ?? "DRAFT",
      closure_type: (row.closure_type as string | null) ?? null,
      closed_at: (row.closed_at as string | null) ?? null,
    }));
  const issueIds = issues.map((issue) => issue.id);
  const titleOf = new Map(issues.map((issue) => [issue.id, issue.title]));
  if (issueIds.length === 0) {
    return { community_id: communityId, issues, redlines: [], emergencies: [] };
  }

  const [{ data: redlineRows }, { data: archiveRows }, { data: filingRows }] = await Promise.all([
    admin
      .from("audit_logs")
      .select("target_id, metadata, created_at")
      .eq("action", REDLINE_BLOCKED_ACTION)
      .in("target_id", issueIds)
      .order("created_at", { ascending: false })
      .limit(200),
    admin
      .from("audit_logs")
      .select("target_id, metadata, created_at")
      .eq("action", EMERGENCY_ARCHIVED_ACTION)
      .in("target_id", issueIds)
      .order("created_at", { ascending: false })
      .limit(200),
    admin
      .from("audit_logs")
      .select("target_id, created_at")
      .eq("action", STREET_FILING_ACTION)
      .in("target_id", issueIds)
      .order("created_at", { ascending: false })
      .limit(200),
  ]);

  const filedAt = new Map<string, string>();
  for (const row of filingRows ?? []) {
    const id = row.target_id as string;
    if (!filedAt.has(id)) filedAt.set(id, row.created_at as string);
  }

  const redlines: StreetRedlineRow[] = (redlineRows ?? []).map((row) => {
    const meta = record(row.metadata);
    return {
      issue_id: row.target_id as string,
      issue_title: titleOf.get(row.target_id as string) ?? "未命名议题",
      codes: Array.isArray(meta.codes) ? meta.codes.filter((code): code is string => typeof code === "string") : [],
      at: row.created_at as string,
    };
  });

  const emergencies: StreetEmergencyRow[] = (archiveRows ?? []).map((row) => {
    const meta = record(row.metadata);
    const issueId = row.target_id as string;
    return {
      issue_id: issueId,
      issue_title: titleOf.get(issueId) ?? "未命名议题",
      at: row.created_at as string,
      agrees: Number(meta.agrees ?? 0),
      required: Number(meta.required ?? 0),
      filed: filedAt.has(issueId),
      filed_at: filedAt.get(issueId) ?? null,
    };
  });

  return { community_id: communityId, issues, redlines, emergencies };
}

export async function confirmEmergencyFiling(
  admin: Admin,
  input: {
    token: string;
    communityId: string;
    issueId: string;
    issueTitle: string;
    actorId: string | null;
    note?: string | null;
  }
): Promise<{ ok: boolean; reason?: string }> {
  const { data: archived } = await admin
    .from("audit_logs")
    .select("id")
    .eq("action", EMERGENCY_ARCHIVED_ACTION)
    .eq("target_id", input.issueId)
    .limit(1)
    .maybeSingle();
  if (!archived) return { ok: false, reason: "NOT_ARCHIVED" };

  const { data: existing } = await admin
    .from("audit_logs")
    .select("id")
    .eq("action", STREET_FILING_ACTION)
    .eq("target_id", input.issueId)
    .limit(1)
    .maybeSingle();
  if (existing) return { ok: true };

  await admin.from("audit_logs").insert({
    actor_id: input.actorId,
    action: STREET_FILING_ACTION,
    target_type: "issue",
    target_id: input.issueId,
    metadata: {
      community_id: input.communityId,
      token: input.token,
      note: input.note ?? null,
      via: "street_readonly",
    },
  });
  await admin.from("room_messages").insert({
    issue_id: input.issueId,
    sender_id: null,
    message_type: "system",
    body: streetFilingNote(input.issueTitle),
    payload: {
      kind: "street_filing",
      host_ai: false,
      author_name: "街道办 · 备案",
      official: true,
      official_role: "street",
    },
  });
  return { ok: true };
}
