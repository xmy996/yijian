import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { loadIssueContext } from "@/lib/server/issue-context";
import { composeBundlesWithLLm, validateBundleDrafts, conditionKey, type BundleBasisEntry } from "@/lib/bundle";
import { embedQuery } from "@/lib/embeddings";
import { normalizeBoundaries } from "@/lib/position-card";
import { buildAbsenteeNote } from "@/lib/absentee";
import { generateNpcVoice } from "@/lib/npc-voice";
import { getIssueBudgets } from "@/lib/server/resource-store";
import { estimateBundleBudget } from "@/lib/resource-pool";
import { guardAiRequest } from "@/lib/server/ai-quota";

async function retrieveCaseEntries(
  admin: ReturnType<typeof createAdminClient>,
  title: string,
  communityId: string
): Promise<BundleBasisEntry[]> {
  const embedding = await embedQuery(`${title} 社区议事 案例`, communityId);
  if (!embedding) return [];
  const { data, error } = await admin.rpc("match_kb_entries", {
    query_embedding: `[${embedding.join(",")}]`,
    target_layer: "case",
    match_threshold: 0.7,
    match_count: 5,
  });
  if (error || !Array.isArray(data)) return [];
  return data.map((row) => ({ id: row.id as string, title: row.title as string }));
}

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const context = await loadIssueContext(id);
  if (!context) return NextResponse.json({ error: "UNAUTHORIZED_OR_NOT_FOUND" }, { status: 401 });
  if (!context.isMember && !context.isHost) {
    return NextResponse.json({ error: "NOT_ISSUE_MEMBER" }, { status: 403 });
  }

  const admin = createAdminClient();
  const [{ data: bundles }, { data: members }, { data: issueRow }, budgetMap] = await Promise.all([
    admin
      .from("proposal_bundles")
      .select("id, bundle_label, satisfies, unmet, basis, created_at")
      .eq("issue_id", id)
      .order("created_at", { ascending: true }),
    admin.from("issue_members").select("user_id").eq("issue_id", id),
    admin.from("issues").select("title, template_type").eq("id", id).maybeSingle(),
    getIssueBudgets(admin, [id]),
  ]);

  const bundleIds = (bundles ?? []).map((row) => row.id as string);
  const budgetCap = budgetMap.get(id) ?? null;
  const { data: evaluations } = bundleIds.length
    ? await admin
        .from("bundle_evaluations")
        .select("bundle_id, user_id, evaluation")
        .in("bundle_id", bundleIds)
    : { data: [] as Array<{ bundle_id: string; user_id: string; evaluation: string }> };

  const rows = (bundles ?? []).map((bundle) => {
    const bundleId = bundle.id as string;
    const own = (evaluations ?? []).find(
      (row) => row.bundle_id === bundleId && row.user_id === context.userId
    );
    const counts = { acceptable: 0, discussable: 0, unacceptable: 0, total: 0 };
    for (const row of evaluations ?? []) {
      if (row.bundle_id !== bundleId) continue;
      counts.total += 1;
      if (row.evaluation === "acceptable") counts.acceptable += 1;
      if (row.evaluation === "discussable") counts.discussable += 1;
      if (row.evaluation === "unacceptable") counts.unacceptable += 1;
    }

    const satisfies = Array.isArray(bundle.satisfies) ? bundle.satisfies : [];
    const unmet = Array.isArray(bundle.unmet) ? bundle.unmet : [];

    return {
      id: bundleId,
      bundle_label: bundle.bundle_label,
      satisfies: bundle.satisfies,
      unmet: bundle.unmet,
      basis: bundle.basis,
      budget_estimate: estimateBundleBudget(budgetCap, satisfies.length, satisfies.length + unmet.length),
      my_evaluation: own?.evaluation ?? null,
      // 盲评：提交自己的评价之前不展示任何聚合结果，避免影响判断
      stats: own ? counts : null,
      evaluated: Boolean(own),
    };
  });

  return NextResponse.json({
    bundles: rows,
    related_party_count: (members ?? []).length,
    budget_cap: budgetCap,
    can_manage: context.isHost || context.role === "facilitator" || context.role === "admin",
    stage: context.issue.current_stage,
    consensus_threshold: context.issue.consensus_threshold,
    absentee_note: buildAbsenteeNote({
      templateType: (issueRow?.template_type as string | null) ?? null,
      title: (issueRow?.title as string | null) ?? null,
    }),
  });
}

export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const context = await loadIssueContext(id);
  if (!context) return NextResponse.json({ error: "UNAUTHORIZED_OR_NOT_FOUND" }, { status: 401 });

  const canOperate = context.isHost || context.role === "facilitator" || context.role === "admin";
  if (!canOperate) {
    return NextResponse.json(
      { error: "FORBIDDEN", message: "只有议题发起人、主持人或管理员可以生成方案包" },
      { status: 403 }
    );
  }
  const limited = await guardAiRequest(context.userId);
  if (limited) return limited;
  if (context.issue.current_stage !== "HYBRIDIZING") {
    return NextResponse.json(
      {
        error: "STAGE_NOT_HYBRIDIZING",
        message: `当前阶段为 ${context.issue.current_stage}，只能在 HYBRIDIZING 阶段生成方案包`,
      },
      { status: 409 }
    );
  }

  const admin = createAdminClient();
  const [{ data: issue }, { data: cardRows }, { data: existing }] = await Promise.all([
    admin.from("issues").select("title, template_type").eq("id", id).maybeSingle(),
    admin
      .from("position_cards")
      .select("id, user_id, position, acceptable_boundaries")
      .eq("issue_id", id)
      .eq("status", "published"),
    admin.from("proposal_bundles").select("id").eq("issue_id", id).limit(1),
  ]);

  if (existing && existing.length > 0) {
    return NextResponse.json(
      { error: "BUNDLES_ALREADY_EXIST", message: "本议题已生成过方案包，请直接进入盲评" },
      { status: 409 }
    );
  }

  const cards = (cardRows ?? []).map((row) => ({
    id: row.id as string,
    // 用 user_id 作为“条件提出方”的稳定标识，避免同名导致条件被误判为多方共通
    author_name: row.user_id as string,
    boundaries: normalizeBoundaries(row.acceptable_boundaries),
  }));

  const entries = await retrieveCaseEntries(admin, (issue?.title as string) ?? "议题", context.communityId);
  const composed = await composeBundlesWithLLm({ cards, entries }, context.communityId);
  if (!composed.ok || composed.bundles.length < 2) {
    return NextResponse.json(
      {
        error: "COMPOSE_INSUFFICIENT_CONDITIONS",
        message: composed.fallback_reason ?? "已发布立场卡中的可交换条件不足，无法生成方案包",
        note: composed.note,
        source: composed.source,
      },
      { status: 422 }
    );
  }

  const allowedConditionKeys = new Set<string>();
  for (const card of cards) {
    for (const boundary of card.boundaries) {
      allowedConditionKeys.add(conditionKey(card.id, boundary));
    }
  }
  const allowedEntryIds = new Set(entries.map((entry) => entry.id));

  const validation = validateBundleDrafts(composed.bundles, allowedConditionKeys, allowedEntryIds);
  if (!validation.ok) {
    return NextResponse.json(
      { error: "BUNDLE_VALIDATION_FAILED", message: validation.errors.join("；") },
      { status: 500 }
    );
  }

  const inserted: Array<{ id: string; bundle_label: string; satisfies: unknown; unmet: unknown; basis: unknown }> = [];
  for (const draft of validation.bundles) {
    const { data, error } = await admin
      .from("proposal_bundles")
      .insert({
        issue_id: id,
        bundle_label: draft.bundle_label,
        satisfies: draft.satisfies,
        unmet: draft.unmet,
        basis: draft.basis,
      })
      .select()
      .single();
    if (error) {
      return NextResponse.json({ error: "BUNDLE_INSERT_FAILED", message: error.message }, { status: 400 });
    }
    inserted.push(data);
  }

  const citationRows: Array<{ entry_id: string; cited_in_type: string; cited_in_id: string }> = [];
  for (const bundle of inserted) {
    for (const item of (bundle.basis as Array<{ entry_id?: string }>) ?? []) {
      if (item?.entry_id) {
        citationRows.push({
          entry_id: item.entry_id,
          cited_in_type: "proposal_bundle",
          cited_in_id: bundle.id,
        });
      }
    }
  }
  if (citationRows.length > 0) {
    await admin.from("kb_citations").insert(citationRows);
  }

  for (const bundle of inserted) {
    await admin.from("room_messages").insert({
      issue_id: id,
      sender_id: context.userId,
      message_type: "proposal_bundle",
      body: `${bundle.bundle_label} 已生成，请对方案包本身进行盲评。`,
      payload: {
        kind: "proposal_bundle",
        bundle_id: bundle.id,
        bundle_label: bundle.bundle_label,
        satisfies: bundle.satisfies,
        unmet: bundle.unmet,
        basis: bundle.basis,
      },
    });
  }

  // 缺席者视角：替没有出现在会议室里的租户、上班族等群体问一句，只提醒、不裁决
  const absenteeNote = buildAbsenteeNote({
    templateType: (issue?.template_type as string | null) ?? null,
    title: (issue?.title as string | null) ?? null,
  });
  await admin.from("room_messages").insert({
    issue_id: id,
    sender_id: context.userId,
    message_type: "system",
    body: absenteeNote,
    payload: { kind: "absentee_note", author_name: "小议", host_ai: true },
  });

  // 强制引入被忽略的第三方：让 AI 扮演缺席方，对刚生成的方案提出尖锐追问
  const npc = await generateNpcVoice(
    {
      templateType: (issue?.template_type as string | null) ?? null,
      title: (issue?.title as string | null) ?? "社区议题",
      bundleLabels: inserted.map((bundle) => String(bundle.bundle_label ?? "方案包")),
      positions: (cardRows ?? []).map((row) => String(row.position ?? "")).filter(Boolean),
    },
    context.communityId
  );
  const npcMessage = await admin
    .from("room_messages")
    .insert({
      issue_id: id,
      sender_id: context.userId,
      message_type: "system",
      body: `${npc.voice.role}：${npc.voice.concern} 小议追问：${npc.voice.question}`,
      payload: {
        kind: "npc_voice",
        author_name: "小议 · 缺席方视角",
        host_ai: true,
        source: npc.source,
        ...npc.voice,
      },
    })
    .select("id")
    .single();

  await admin.from("audit_logs").insert({
    actor_id: context.userId,
    action: "proposal_bundles_generated",
    target_type: "issue",
    target_id: id,
    metadata: {
      bundle_count: inserted.length,
      case_basis_count: entries.length,
      source: composed.source,
      fallback_reason: composed.fallback_reason || null,
    },
  });

  return NextResponse.json(
    {
      bundles: inserted,
      note: composed.note,
      case_basis_count: entries.length,
      source: composed.source,
      fallback_reason: composed.fallback_reason || null,
      absentee_note: absenteeNote,
      npc_voice: npc.voice,
      npc_source: npc.source,
      npc_message_id: npcMessage.data?.id ?? null,
    },
    { status: 201 }
  );
}
