import type { createAdminClient } from "@/lib/supabase/admin";
import { getIssueCommunityMap, resolveIssueCommunity } from "@/lib/server/community-store";
import { templateLabel } from "@/lib/app-options";
import {
  buildPrecedent,
  normalizePrecedentRecord,
  precedentKey,
  precedentQuote,
  precedentScore,
  type PrecedentRecord,
  type PrecedentStatus,
  type PrecedentTrigger,
} from "@/lib/precedent";

type Admin = ReturnType<typeof createAdminClient>;

/**
 * 判例库不新增表：沿用 audit_logs。
 * - precedent_extracted：metadata { community_id, trigger, title, scenario, stuck_points, compromise, procedure, content, source_issue_id, source_issue_title }
 * - precedent_verified：metadata { precedent_id, community_id }
 */
export const PRECEDENT_EXTRACTED_ACTION = "precedent_extracted";
export const PRECEDENT_VERIFIED_ACTION = "precedent_verified";

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function stringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}

export async function savePrecedentDraft(
  admin: Admin,
  input: {
    communityId: string;
    actorId: string;
    draft: ReturnType<typeof buildPrecedent>;
  }
): Promise<{ id: string; created: boolean } | null> {
  const { draft } = input;
  if (!draft) return null;
  const key = precedentKey(draft.trigger, draft.source_issue_id);
  const { data: existingRows } = await admin
    .from("audit_logs")
    .select("id, metadata")
    .eq("action", PRECEDENT_EXTRACTED_ACTION)
    .eq("target_id", draft.source_issue_id)
    .order("created_at", { ascending: false })
    .limit(20);
  for (const row of existingRows ?? []) {
    const meta = record(row.metadata);
    if (text(meta.key) === key) return { id: row.id as string, created: false };
  }

  const { data, error } = await admin
    .from("audit_logs")
    .insert({
      actor_id: input.actorId,
      action: PRECEDENT_EXTRACTED_ACTION,
      target_type: "issue",
      target_id: draft.source_issue_id,
      metadata: {
        key,
        community_id: input.communityId,
        trigger: draft.trigger,
        title: draft.title,
        scenario: draft.scenario,
        stuck_points: draft.stuck_points,
        compromise: draft.compromise,
        procedure: draft.procedure,
        content: draft.content,
        source_issue_id: draft.source_issue_id,
        source_issue_title: draft.source_issue_title,
      },
    })
    .select("id")
    .single();
  if (error) {
    console.error("[precedent] insert failed", error.message);
    return null;
  }
  return { id: data.id as string, created: true };
}

export async function listPrecedents(
  admin: Admin,
  communityId: string,
  options: { status?: PrecedentStatus | "all"; query?: string; limit?: number } = {}
): Promise<PrecedentRecord[]> {
  const limit = Math.max(1, Math.min(200, options.limit ?? 100));
  const [{ data: rows }, { data: verifiedRows }] = await Promise.all([
    admin
      .from("audit_logs")
      .select("id, metadata, created_at")
      .eq("action", PRECEDENT_EXTRACTED_ACTION)
      .order("created_at", { ascending: false })
      .limit(400),
    admin
      .from("audit_logs")
      .select("metadata, created_at")
      .eq("action", PRECEDENT_VERIFIED_ACTION)
      .order("created_at", { ascending: false })
      .limit(400),
  ]);

  const verifiedAt = new Map<string, string>();
  for (const row of verifiedRows ?? []) {
    const meta = record(row.metadata);
    const id = text(meta.precedent_id);
    if (id && !verifiedAt.has(id)) verifiedAt.set(id, row.created_at as string);
  }

  const keyword = (options.query ?? "").trim().toLowerCase();
  const wanted = options.status ?? "all";
  return (rows ?? [])
    .map((row) => {
      const meta = record(row.metadata);
      if (text(meta.community_id) !== communityId) return null;
      return normalizePrecedentRecord(
        row.id as string,
        row.metadata,
        row.created_at as string,
        verifiedAt.get(row.id as string) ?? null
      );
    })
    .filter((item): item is PrecedentRecord => Boolean(item))
    .filter((item) => (wanted === "all" ? true : item.status === wanted))
    .filter((item) =>
      keyword
        ? `${item.title} ${item.scenario} ${item.stuck_points.join(" ")} ${item.compromise.join(" ")}`
            .toLowerCase()
            .includes(keyword)
        : true
    )
    .slice(0, limit);
}

export async function verifyPrecedent(
  admin: Admin,
  input: { precedentId: string; actorId: string; communityId: string }
): Promise<{ ok: boolean; reason?: string }> {
  const { data: target } = await admin
    .from("audit_logs")
    .select("id, metadata")
    .eq("action", PRECEDENT_EXTRACTED_ACTION)
    .eq("id", input.precedentId)
    .maybeSingle();
  if (!target) return { ok: false, reason: "NOT_FOUND" };
  if (text(record(target.metadata).community_id) !== input.communityId) {
    return { ok: false, reason: "OTHER_COMMUNITY" };
  }
  const { data: existing } = await admin
    .from("audit_logs")
    .select("id")
    .eq("action", PRECEDENT_VERIFIED_ACTION)
    .contains("metadata", { precedent_id: input.precedentId })
    .limit(1);
  if (!existing || existing.length === 0) {
    await admin.from("audit_logs").insert({
      actor_id: input.actorId,
      action: PRECEDENT_VERIFIED_ACTION,
      target_type: "issue",
      target_id: null,
      metadata: { precedent_id: input.precedentId, community_id: input.communityId },
    });
  }
  return { ok: true };
}

/** 结案后自动沉淀：有暂停记录则标记为“复会谈拢”，否则为普通共识判例 */
export async function syncPrecedentForIssue(
  admin: Admin,
  issueId: string,
  actorId: string
): Promise<{ id: string; created: boolean } | null> {
  try {
    const { data: issue } = await admin
      .from("issues")
      .select("id, title, description, template_type, current_stage, created_at")
      .eq("id", issueId)
      .maybeSingle();
    if (!issue || issue.current_stage !== "CLOSED") return null;

    const [{ data: consensusRow }, { data: pauseRow }] = await Promise.all([
      admin
        .from("consensus_cards")
        .select("content, status")
        .eq("issue_id", issueId)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle(),
      admin
        .from("pause_reports")
        .select("trigger_reason, unresolved")
        .eq("issue_id", issueId)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle(),
    ]);
    if (!consensusRow) return null;
    const content = (consensusRow.content ?? {}) as Record<string, unknown>;
    const items = stringArray(content.consensus_items);
    if (items.length === 0) return null;

    const communityMap = await getIssueCommunityMap(admin, [issueId]);
    const communityId = resolveIssueCommunity(issueId, communityMap);

    const draft = buildPrecedent({
      trigger: pauseRow ? "resume" : "consensus",
      issue: {
        id: issue.id as string,
        title: (issue.title as string) ?? "未命名议题",
        description: (issue.description as string | null) ?? null,
        template_type: (issue.template_type as string | null) ?? null,
      },
      consensus: {
        items,
        conditions: stringArray(content.conditions),
        minority: (Array.isArray(content.minority_opinions) ? content.minority_opinions : []) as Array<{
          opinion?: string;
          reason?: string;
        }>,
      },
      pause: pauseRow
        ? {
            reason: (pauseRow.trigger_reason as string) ?? "",
            unresolved: (Array.isArray(pauseRow.unresolved) ? pauseRow.unresolved : [])
              .map((item: unknown) => text(record(item).description))
              .filter(Boolean),
          }
        : null,
    });
    return await savePrecedentDraft(admin, { communityId, actorId, draft });
  } catch (reason) {
    console.error("[precedent] sync failed", reason);
    return null;
  }
}

/** 红线拦截成功本身也是判例：告诉后来者“这条线不能踩” */
export async function syncRedlinePrecedent(
  admin: Admin,
  input: {
    issueId: string;
    actorId: string;
    communityId: string;
    issueTitle: string;
    issueDescription?: string | null;
    findings: Array<{ code: string; title: string }>;
  }
): Promise<{ id: string; created: boolean } | null> {
  const draft = buildPrecedent({
    trigger: "redline",
    issue: {
      id: input.issueId,
      title: input.issueTitle,
      description: input.issueDescription ?? null,
    },
    redline: {
      codes: input.findings.map((item) => item.code),
      titles: input.findings.map((item) => item.title),
    },
  });
  return savePrecedentDraft(admin, { communityId: input.communityId, actorId: input.actorId, draft });
}

/** FRAMING 阶段给小议引用：只取已核实判例，最多 2 条 */
export async function precedentsForIssue(
  admin: Admin,
  issueId: string
): Promise<Array<PrecedentRecord & { quote: string; trust: string }>> {
  const { data: issue } = await admin
    .from("issues")
    .select("id, title, description, template_type, current_stage")
    .eq("id", issueId)
    .maybeSingle();
  if (!issue || issue.current_stage !== "FRAMING") return [];
  const communityMap = await getIssueCommunityMap(admin, [issueId]);
  const communityId = resolveIssueCommunity(issueId, communityMap);
  const all = await listPrecedents(admin, communityId, { status: "verified", limit: 60 });
  const label = templateLabel((issue.template_type as string) ?? "");
  const text = `${issue.title ?? ""} ${issue.description ?? ""}`;
  return all
    .map((item) => ({ item, score: precedentScore(item, { templateLabel: label, text }) }))
    .filter((row) => row.score >= 3)
    .sort((a, b) => b.score - a.score)
    .slice(0, 2)
    .map(({ item }) => ({
      ...item,
      quote: precedentQuote(item),
      trust: item.status === "verified" ? "居委会已核实" : "待核实 · 仅作参考",
    }));
}

export type { PrecedentRecord, PrecedentTrigger };
