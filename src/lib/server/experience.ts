import type { createAdminClient } from "@/lib/supabase/admin";
import { embedQuery } from "@/lib/embeddings";
import { buildExperienceCard, type ExperienceMinority } from "@/lib/experience-card";
import { templateLabel } from "@/lib/app-options";
import { loadPollState } from "@/lib/server/poll-store";
import { getIssueCommunityMap, resolveIssueCommunity } from "@/lib/server/community-store";

type Admin = ReturnType<typeof createAdminClient>;

function asArray<T>(value: unknown): T[] {
  return Array.isArray(value) ? (value as T[]) : [];
}

export interface ExperienceSyncResult {
  entry_id: string;
  created: boolean;
  title: string;
  outcome: string;
}

/**
 * 议题结案后自动复盘：读取真实纪要数据生成“社区经验卡片”，写入案例层并标记待审核。
 * 幂等：同一议题只生成一张卡片（用 source_ref 中的议题 ID 去重）。
 * 失败不抛出，避免影响结案主流程。
 */
export async function syncExperienceCard(
  admin: Admin,
  issueId: string,
  actorId: string
): Promise<ExperienceSyncResult | null> {
  try {
    const { data: issue } = await admin
      .from("issues")
      .select("id, title, description, template_type, current_stage, closure_type, consensus_threshold, created_at, closed_at")
      .eq("id", issueId)
      .maybeSingle();
    if (!issue) return null;
    if (issue.current_stage !== "CLOSED") return null;

    const issueCommunityMap = await getIssueCommunityMap(admin, [issueId]);
    const communityId = resolveIssueCommunity(issueId, issueCommunityMap);

    const { data: existing } = await admin
      .from("kb_entries")
      .select("id, title")
      .eq("community_id", communityId)
      .eq("layer", "case")
      .ilike("source_ref", `%${issueId}%`)
      .limit(1);
    if (existing && existing.length > 0) {
      return {
        entry_id: existing[0].id as string,
        created: false,
        title: existing[0].title as string,
        outcome: "existing",
      };
    }

    const [{ data: consensusRow }, { data: pauseRow }, { data: bundleRows }, { data: cardRows }, { data: taskRows }] =
      await Promise.all([
        admin
          .from("consensus_cards")
          .select("content, status")
          .eq("issue_id", issueId)
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle(),
        admin
          .from("pause_reports")
          .select("trigger_reason, unresolved, missing_info")
          .eq("issue_id", issueId)
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle(),
        admin.from("proposal_bundles").select("bundle_label").eq("issue_id", issueId),
        admin.from("position_cards").select("id").eq("issue_id", issueId).eq("status", "published"),
        admin.from("tasks").select("id").eq("issue_id", issueId),
      ]);

    const consensusContent = (consensusRow?.content ?? null) as {
      consensus_items?: unknown;
      conditions?: unknown;
      minority_opinions?: unknown;
    } | null;

    // 极简表决：读取真实投票数据，避免把表决误写成“立场卡 + 方案包”
    const pollState =
      issue.template_type === "quick_poll" ? await loadPollState(admin, issueId, actorId) : null;
    const winnerRow =
      pollState && pollState.winner_index !== null
        ? pollState.results.find((row) => row.index === pollState.winner_index) ?? null
        : null;
    const pollInput =
      pollState && pollState.definition
        ? {
            question: pollState.definition.question,
            options: pollState.results.map((row) => ({ option: row.option, count: row.count })),
            total_voters: pollState.total_voters,
            member_count: pollState.member_count,
            winner: winnerRow?.option ?? null,
            winner_count: winnerRow?.count ?? 0,
            winner_share:
              winnerRow && pollState.total_voters > 0 ? winnerRow.count / pollState.total_voters : 0,
            threshold: Math.round(Number(pollState.consensus_threshold ?? 0.5) * 100),
          }
        : null;

    const draft = buildExperienceCard({
      issue: {
        id: issue.id as string,
        title: issue.title as string,
        description: (issue.description as string | null) ?? null,
        template_type: issue.template_type as string,
        closure_type: (issue.closure_type as string | null) ?? null,
        current_stage: issue.current_stage as string,
        consensus_threshold: Number(issue.consensus_threshold ?? 0.7),
        created_at: issue.created_at as string,
        closed_at: (issue.closed_at as string | null) ?? null,
      },
      template_label: templateLabel(issue.template_type as string),
      consensus: consensusRow
        ? {
            items: asArray<string>(consensusContent?.consensus_items).filter((item) => typeof item === "string"),
            conditions: asArray<string>(consensusContent?.conditions).filter((item) => typeof item === "string"),
            minority: asArray<ExperienceMinority>(consensusContent?.minority_opinions),
            status: (consensusRow.status as string | null) ?? null,
          }
        : null,
      pause: pauseRow
        ? {
            trigger_reason: (pauseRow.trigger_reason as string) ?? "",
            unresolved: asArray<{ description?: string }>(pauseRow.unresolved)
              .map((item) => (item?.description ?? "").trim())
              .filter(Boolean),
            missing_info: (pauseRow.missing_info as string | null) ?? null,
          }
        : null,
      bundleLabels: (bundleRows ?? []).map((row) => row.bundle_label as string),
      publishedCardCount: (cardRows ?? []).length,
      taskCount: (taskRows ?? []).length,
      poll: pollInput,
    });

    const embedding = await embedQuery(`${draft.title} ${draft.content}`.slice(0, 2000), communityId);

    const { data: entry, error } = await admin
      .from("kb_entries")
      .insert({
        layer: "case",
        title: draft.title,
        content: draft.content,
        source_ref: draft.source_ref,
        community_id: communityId,
        approved: false,
        review_status: "pending",
        ...(embedding ? { embedding: `[${embedding.join(",")}]` } : {}),
      })
      .select("id, title")
      .single();
    if (error) {
      console.error("[experience] insert failed", error.message);
      return null;
    }

    await admin.from("audit_logs").insert({
      actor_id: actorId,
      action: "experience_card_generated",
      target_type: "kb_entry",
      target_id: entry.id,
      metadata: {
        issue_id: issueId,
        community_id: communityId,
        outcome: draft.outcome,
        auto: true,
      },
    });

    return {
      entry_id: entry.id as string,
      created: true,
      title: entry.title as string,
      outcome: draft.outcome,
    };
  } catch (reason) {
    console.error("[experience] sync failed", reason);
    return null;
  }
}
