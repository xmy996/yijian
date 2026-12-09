import { createAdminClient } from "@/lib/supabase/admin";
import { normalizeBoundaries } from "@/lib/position-card";
import type { DivergenceNode } from "@/lib/agents/framing";
import type { RoundSnapshot } from "@/lib/pause-rules";

type Admin = ReturnType<typeof createAdminClient>;

export interface PublishedCard {
  id: string;
  user_id: string;
  author_name: string;
  position: string;
  reasons: string;
  boundaries: string[];
  created_at: string;
}

export async function loadPublishedCards(admin: Admin, issueId: string): Promise<PublishedCard[]> {
  const { data: cards } = await admin
    .from("position_cards")
    .select("id, user_id, position, reasons, acceptable_boundaries, created_at")
    .eq("issue_id", issueId)
    .eq("status", "published")
    .order("created_at", { ascending: true });

  const rows = cards ?? [];
  if (rows.length === 0) return [];

  const userIds = [...new Set(rows.map((row) => row.user_id as string))];
  const { data: profiles } = await admin.from("profiles").select("id, display_name").in("id", userIds);
  const nameMap = new Map((profiles ?? []).map((profile) => [profile.id as string, profile.display_name as string]));

  return rows.map((row) => ({
    id: row.id as string,
    user_id: row.user_id as string,
    author_name: nameMap.get(row.user_id as string) ?? "议题成员",
    position: (row.position as string) ?? "",
    reasons: (row.reasons as string) ?? "",
    boundaries: normalizeBoundaries(row.acceptable_boundaries),
    created_at: row.created_at as string,
  }));
}

export interface LatestDivergenceMap {
  id: string;
  stage_version: number;
  nodes: DivergenceNode[];
  created_at: string;
}

export async function loadLatestDivergenceMap(admin: Admin, issueId: string): Promise<LatestDivergenceMap | null> {
  const { data } = await admin
    .from("divergence_maps")
    .select("id, stage_version, nodes, created_at")
    .eq("issue_id", issueId)
    .order("stage_version", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (!data) return null;
  return {
    id: data.id as string,
    stage_version: data.stage_version as number,
    nodes: (data.nodes ?? []) as DivergenceNode[],
    created_at: data.created_at as string,
  };
}

export async function loadRoundSnapshots(admin: Admin, issueId: string): Promise<RoundSnapshot[]> {
  const { data } = await admin
    .from("room_messages")
    .select("round_number, body, message_type, created_at")
    .eq("issue_id", issueId)
    .eq("message_type", "text")
    .order("created_at", { ascending: true })
    .limit(400);

  const grouped = new Map<number, string[]>();
  for (const row of data ?? []) {
    const round = (row.round_number as number) ?? 1;
    const body = typeof row.body === "string" ? row.body : "";
    if (!grouped.has(round)) grouped.set(round, []);
    grouped.get(round)!.push(body);
  }

  return [...grouped.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([round, contents]) => ({ round, contents }));
}

/** 最近一次有效活动时间：普通消息或已发布立场卡 */
export async function loadLastActivityAt(admin: Admin, issueId: string): Promise<string | null> {
  const [{ data: message }, { data: card }] = await Promise.all([
    admin
      .from("room_messages")
      .select("created_at")
      .eq("issue_id", issueId)
      .eq("message_type", "text")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    admin
      .from("position_cards")
      .select("created_at")
      .eq("issue_id", issueId)
      .eq("status", "published")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);

  const values = [message?.created_at, card?.created_at].filter((value): value is string => typeof value === "string");
  if (values.length === 0) return null;
  return values.sort().at(-1) ?? null;
}
