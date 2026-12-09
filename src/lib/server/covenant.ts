import type { createAdminClient } from "@/lib/supabase/admin";
import { communityName } from "@/lib/community";
import { buildCovenant, type CovenantMinority, type CovenantDraft } from "@/lib/covenant";
import { getIssueCommunityMap, resolveIssueCommunity } from "@/lib/server/community-store";

type Admin = ReturnType<typeof createAdminClient>;

export const COVENANT_ACTION = "community_covenant_generated";

function asArray<T>(value: unknown): T[] {
  return Array.isArray(value) ? (value as T[]) : [];
}

/** 只有“行为规约”类议题、且已结案并有真实共识时，才提炼公约草案 */
export async function buildIssueCovenant(
  admin: Admin,
  issueId: string
): Promise<CovenantDraft | null> {
  const { data: issue } = await admin
    .from("issues")
    .select("id, title, description, template_type, current_stage, created_at, closed_at")
    .eq("id", issueId)
    .maybeSingle();
  if (!issue) return null;
  if (issue.template_type !== "behavior_norms" || issue.current_stage !== "CLOSED") return null;

  const [{ data: consensusRow }, { data: pauseRow }] = await Promise.all([
    admin
      .from("consensus_cards")
      .select("content, status, confirmed_at")
      .eq("issue_id", issueId)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    admin
      .from("pause_reports")
      .select("minority_opinions")
      .eq("issue_id", issueId)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);

  const content = (consensusRow?.content ?? null) as {
    consensus_items?: unknown;
    conditions?: unknown;
    agreeing_parties?: unknown;
    minority_opinions?: unknown;
  } | null;

  const items = asArray<string>(content?.consensus_items).filter((item) => typeof item === "string");
  const conditions = asArray<string>(content?.conditions).filter((item) => typeof item === "string");
  if (items.length === 0 && conditions.length === 0) return null;

  const consensusMinority = asArray<CovenantMinority>(content?.minority_opinions);
  const pauseMinority = asArray<CovenantMinority>(pauseRow?.minority_opinions);
  const minority = consensusMinority.length > 0 ? consensusMinority : pauseMinority;

  const issueCommunityMap = await getIssueCommunityMap(admin, [issueId]);
  const communityId = resolveIssueCommunity(issueId, issueCommunityMap);

  return buildCovenant({
    community_name: communityName(communityId),
    issue: {
      id: issue.id as string,
      title: issue.title as string,
      description: (issue.description as string | null) ?? null,
      template_type: issue.template_type as string,
      created_at: issue.created_at as string,
      closed_at: (issue.closed_at as string | null) ?? null,
    },
    consensus: {
      items,
      conditions,
      agreeing_parties: asArray<string>(content?.agreeing_parties).filter(
        (item) => typeof item === "string"
      ),
      confirmed_at: (consensusRow?.confirmed_at as string | null) ?? null,
      status: (consensusRow?.status as string | null) ?? null,
    },
    minority,
  });
}

export interface CovenantSyncResult {
  created: boolean;
  title: string;
  clause_count: number;
}

/** 结案后自动记录一次公约草案生成（幂等），供治理台审计追溯 */
export async function syncCovenant(
  admin: Admin,
  issueId: string,
  actorId: string
): Promise<CovenantSyncResult | null> {
  try {
    const draft = await buildIssueCovenant(admin, issueId);
    if (!draft) return null;

    const { data: existing } = await admin
      .from("audit_logs")
      .select("id")
      .eq("action", COVENANT_ACTION)
      .eq("target_type", "issue")
      .eq("target_id", issueId)
      .limit(1);
    if (existing && existing.length > 0) {
      return { created: false, title: draft.title, clause_count: draft.clauses.length };
    }

    const issueCommunityMap = await getIssueCommunityMap(admin, [issueId]);
    const communityId = resolveIssueCommunity(issueId, issueCommunityMap);

    const { error } = await admin.from("audit_logs").insert({
      actor_id: actorId,
      action: COVENANT_ACTION,
      target_type: "issue",
      target_id: issueId,
      metadata: {
        title: draft.title,
        clause_count: draft.clauses.length,
        community_id: communityId,
        auto: true,
      },
    });
    if (error) {
      console.error("[covenant] insert failed", error.message);
      return null;
    }

    return { created: true, title: draft.title, clause_count: draft.clauses.length };
  } catch (reason) {
    console.error("[covenant] sync failed", reason);
    return null;
  }
}
