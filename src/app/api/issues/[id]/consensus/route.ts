import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { loadIssueContext, type IssueContext } from "@/lib/server/issue-context";
import {
  buildConsensusDraft,
  consensusConfirmationItems,
  consensusRevisionSnapshot,
  isConsensusFullyConfirmed,
  validateConsensusContent,
  type ConsensusCardContent,
} from "@/lib/consensus-card";
import type { MinorityOpinion } from "@/lib/agents/pause-reporter";
import { getOwnershipMap } from "@/lib/server/ownership-store";
import {
  buildTenantDemandText,
  canVoteInBallot,
  votingRightOf,
  type OwnershipStatus,
} from "@/lib/ownership";

type Admin = ReturnType<typeof createAdminClient>;

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function revisionOf(content: ConsensusCardContent): string {
  return createHash("sha256").update(consensusRevisionSnapshot(content)).digest("hex");
}

async function latestCard(admin: Admin, issueId: string) {
  const { data } = await admin
    .from("consensus_cards")
    .select("id, issue_id, content, status, confirmed_at, created_at")
    .eq("issue_id", issueId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  return data;
}

async function appliedBundleId(admin: Admin, issueId: string): Promise<string | null> {
  const { data } = await admin
    .from("audit_logs")
    .select("target_id")
    .eq("action", "consensus_threshold_checked")
    .eq("target_type", "proposal_bundle")
    .contains("metadata", { issue_id: issueId, applied: true })
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  return (data?.target_id as string | undefined) ?? null;
}

async function confirmationRows(admin: Admin, cardId: string) {
  const { data } = await admin
    .from("audit_logs")
    .select("actor_id, metadata, created_at")
    .eq("action", "consensus_item_confirmed")
    .eq("target_type", "consensus_card")
    .eq("target_id", cardId)
    .order("created_at", { ascending: true });
  return (data ?? []).map((row) => {
    const metadata = record(row.metadata);
    return {
      user_id: String(row.actor_id ?? ""),
      item_key: typeof metadata.item_key === "string" ? metadata.item_key : "",
      revision: typeof metadata.revision === "string" ? metadata.revision : "",
      confirmed_at: row.created_at as string,
    };
  });
}

async function statePayload(admin: Admin, issueId: string, context: IssueContext) {
  const [card, { data: memberRows }, sourceBundleId] = await Promise.all([
    latestCard(admin, issueId),
    admin.from("issue_members").select("user_id").eq("issue_id", issueId),
    appliedBundleId(admin, issueId),
  ]);
  const memberIds = (memberRows ?? []).map((row) => row.user_id as string);
  const { data: profiles } = memberIds.length
    ? await admin.from("profiles").select("id, display_name").in("id", memberIds)
    : { data: [] as Array<{ id: string; display_name: string }> };
  const names = new Map((profiles ?? []).map((row) => [row.id as string, row.display_name as string]));
  const ownershipMap = await getOwnershipMap(admin, memberIds);
  const ownerMemberIds = memberIds.filter((memberId) => canVoteInBallot(ownershipMap.get(memberId)));
  const myOwnership: OwnershipStatus | null = ownershipMap.get(context.userId) ?? null;
  const parsed = card ? validateConsensusContent(card.content) : null;
  const content = parsed?.ok ? parsed.content : null;
  const revision = content ? revisionOf(content) : null;
  const items = content ? consensusConfirmationItems(content) : [];
  const confirmations = card ? await confirmationRows(admin, card.id as string) : [];
  const currentConfirmations = confirmations.filter((row) => row.revision === revision);

  return {
    stage: context.issue.current_stage,
    can_manage: context.isHost || context.role === "facilitator" || context.role === "admin",
    source_bundle_id: sourceBundleId,
    card,
    revision,
    items,
    members: memberIds.map((userId) => ({
      user_id: userId,
      display_name: names.get(userId) ?? "居民",
      ownership: ownershipMap.get(userId) ?? "owner",
      can_confirm: canVoteInBallot(ownershipMap.get(userId)),
      confirmed_count: content
        ? new Set(currentConfirmations.filter((row) => row.user_id === userId).map((row) => row.item_key)).size
        : 0,
      complete: content
        ? isConsensusFullyConfirmed(content, [userId], confirmations, revision as string)
        : false,
    })),
    my_voting_right: votingRightOf(myOwnership),
    owner_member_count: ownerMemberIds.length,
    tenant_member_count: memberIds.length - ownerMemberIds.length,
    my_confirmed_keys: Array.from(
      new Set(
        currentConfirmations
          .filter((row) => row.user_id === context.userId)
          .map((row) => row.item_key)
      )
    ),
    fully_confirmed: content
      ? isConsensusFullyConfirmed(content, ownerMemberIds, confirmations, revision as string)
      : false,
  };
}

function canManage(context: IssueContext): boolean {
  return context.isHost || context.role === "facilitator" || context.role === "admin";
}

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const context = await loadIssueContext(id);
  if (!context) return NextResponse.json({ error: "UNAUTHORIZED_OR_NOT_FOUND" }, { status: 401 });
  if (!context.isMember && !context.isHost) {
    return NextResponse.json({ error: "NOT_ISSUE_MEMBER" }, { status: 403 });
  }
  return NextResponse.json(await statePayload(createAdminClient(), id, context));
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const context = await loadIssueContext(id);
  if (!context) return NextResponse.json({ error: "UNAUTHORIZED_OR_NOT_FOUND" }, { status: 401 });
  if (!context.isMember && !context.isHost) {
    return NextResponse.json({ error: "NOT_ISSUE_MEMBER" }, { status: 403 });
  }

  let body: { action?: unknown; card_id?: unknown; content?: unknown; item_key?: unknown; note?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "INVALID_JSON" }, { status: 400 });
  }
  const action = typeof body.action === "string" ? body.action : "";
  const admin = createAdminClient();

  if (action === "create") {
    if (!canManage(context)) {
      return NextResponse.json({ error: "FORBIDDEN", message: "只有主持人或管理员可以生成谈拢卡草稿" }, { status: 403 });
    }
    if (context.issue.current_stage !== "CONSOLIDATING") {
      return NextResponse.json({ error: "STAGE_NOT_CONSOLIDATING", message: "方案包达阈值后才能生成谈拢卡" }, { status: 409 });
    }
    if (await latestCard(admin, id)) {
      return NextResponse.json({ error: "CONSENSUS_CARD_EXISTS", message: "本议题已有谈拢卡，请编辑现有草稿" }, { status: 409 });
    }

    const bundleId = await appliedBundleId(admin, id);
    if (!bundleId) {
      return NextResponse.json(
        { error: "APPLIED_BUNDLE_REQUIRED", message: "未找到已达阈值并实际推进阶段的方案包，不能生成谈拢卡" },
        { status: 409 }
      );
    }
    const [{ data: bundle }, { data: pause }, { data: cards }] = await Promise.all([
      admin
        .from("proposal_bundles")
        .select("id, bundle_label, satisfies, unmet")
        .eq("id", bundleId)
        .eq("issue_id", id)
        .maybeSingle(),
      admin
        .from("pause_reports")
        .select("minority_opinions")
        .eq("issue_id", id)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle(),
      admin.from("position_cards").select("id, user_id").eq("issue_id", id).eq("status", "published"),
    ]);
    if (!bundle) return NextResponse.json({ error: "SOURCE_BUNDLE_NOT_FOUND" }, { status: 404 });

    const userIds = Array.from(new Set((cards ?? []).map((row) => row.user_id as string)));
    const { data: profiles } = userIds.length
      ? await admin.from("profiles").select("id, display_name").in("id", userIds)
      : { data: [] as Array<{ id: string; display_name: string }> };
    const names = new Map((profiles ?? []).map((row) => [row.id as string, row.display_name as string]));
    const cardAuthors = Object.fromEntries((cards ?? []).map((row) => [row.id as string, names.get(row.user_id as string) ?? "相关方"]));
    const content = buildConsensusDraft({
      bundle: {
        id: bundle.id as string,
        bundle_label: bundle.bundle_label as string,
        satisfies: bundle.satisfies,
        unmet: bundle.unmet,
      },
      pauseMinority: Array.isArray(pause?.minority_opinions) ? (pause.minority_opinions as MinorityOpinion[]) : [],
      cardAuthors,
    });
    const validation = validateConsensusContent(content);
    if (!validation.ok) {
      return NextResponse.json({ error: "CONSENSUS_DRAFT_INVALID", message: validation.errors.join("；") }, { status: 422 });
    }

    const { data: created, error } = await admin
      .from("consensus_cards")
      .insert({ issue_id: id, content: validation.content, status: "draft" })
      .select("id, issue_id, content, status, confirmed_at, created_at")
      .single();
    if (error) return NextResponse.json({ error: "CONSENSUS_CREATE_FAILED", message: error.message }, { status: 400 });

    await admin.from("audit_logs").insert({
      actor_id: context.userId,
      action: "consensus_card_drafted",
      target_type: "consensus_card",
      target_id: created.id,
      metadata: { issue_id: id, source_bundle_id: bundleId, revision: revisionOf(validation.content) },
    });
    await admin.from("room_messages").insert({
      issue_id: id,
      sender_id: context.userId,
      message_type: "consensus_card",
      body: "谈拢卡草稿已生成，尚未生效；请全体相关方逐项阅读并亲自确认。",
      payload: { kind: "consensus_card", card_id: created.id, status: "draft", content: validation.content },
    });
    return NextResponse.json(await statePayload(admin, id, context), { status: 201 });
  }

  const cardId = typeof body.card_id === "string" ? body.card_id : "";
  if (!cardId) return NextResponse.json({ error: "MISSING_CARD_ID" }, { status: 400 });
  const { data: card } = await admin
    .from("consensus_cards")
    .select("id, issue_id, content, status, confirmed_at, created_at")
    .eq("id", cardId)
    .eq("issue_id", id)
    .maybeSingle();
  if (!card) return NextResponse.json({ error: "CONSENSUS_CARD_NOT_FOUND" }, { status: 404 });

  if (action === "update") {
    if (!canManage(context)) {
      return NextResponse.json({ error: "FORBIDDEN", message: "只有主持人或管理员可以编辑谈拢卡" }, { status: 403 });
    }
    if (context.issue.current_stage !== "CONSOLIDATING" || card.status !== "draft") {
      return NextResponse.json({ error: "CONSENSUS_CARD_NOT_EDITABLE", message: "已生效或已结案的谈拢卡不能修改" }, { status: 409 });
    }
    const validation = validateConsensusContent(body.content);
    if (!validation.ok) {
      return NextResponse.json({ error: "CONSENSUS_CONTENT_INVALID", message: validation.errors.join("；") }, { status: 422 });
    }
    const previous = validateConsensusContent(card.content);
    const previousContent = previous.ok ? previous.content : null;
    const content: ConsensusCardContent = {
      ...validation.content,
      source_bundle_id: previousContent?.source_bundle_id ?? "",
      source_bundle_label: previousContent?.source_bundle_label ?? "",
      agreeing_parties: [],
    };
    const previousRevision = previousContent ? revisionOf(previousContent) : null;
    const { error } = await admin.from("consensus_cards").update({ content, confirmed_at: null }).eq("id", cardId).eq("status", "draft");
    if (error) return NextResponse.json({ error: "CONSENSUS_UPDATE_FAILED", message: error.message }, { status: 400 });
    await admin.from("audit_logs").insert({
      actor_id: context.userId,
      action: "consensus_card_updated",
      target_type: "consensus_card",
      target_id: cardId,
      metadata: {
        issue_id: id,
        previous_revision: previousRevision,
        revision: revisionOf(content),
        note: "内容版本变化后，旧版本逐项确认不再计入生效条件",
      },
    });
    return NextResponse.json(await statePayload(admin, id, context));
  }

  if (action === "confirm") {
    if (context.issue.current_stage !== "CONSOLIDATING" || card.status !== "draft") {
      return NextResponse.json({ error: "CONSENSUS_CARD_NOT_CONFIRMABLE", message: "当前谈拢卡不能确认" }, { status: 409 });
    }
    const validation = validateConsensusContent(card.content);
    if (!validation.ok) {
      return NextResponse.json({ error: "CONSENSUS_CONTENT_INVALID", message: validation.errors.join("；") }, { status: 422 });
    }
    const content = validation.content;
    const itemKey = typeof body.item_key === "string" ? body.item_key : "";
    if (!consensusConfirmationItems(content).some((item) => item.key === itemKey)) {
      return NextResponse.json({ error: "CONFIRMATION_ITEM_NOT_FOUND" }, { status: 404 });
    }
    const revision = revisionOf(content);
    const { data: memberRows } = await admin.from("issue_members").select("user_id").eq("issue_id", id);
    const memberIds = (memberRows ?? []).map((row) => row.user_id as string);
    const ownershipMap = await getOwnershipMap(admin, memberIds);
    const ownerMemberIds = memberIds.filter((memberId) => canVoteInBallot(ownershipMap.get(memberId)));

    // 第五十九阶段：租户在谈拢卡确认环节同样只表达诉求，不计入确认完成度
    if (!canVoteInBallot(ownershipMap.get(context.userId))) {
      const itemLabel = consensusConfirmationItems(content).find((item) => item.key === itemKey)?.text ?? itemKey;
      const note = typeof body.note === "string" ? body.note.replace(/\s+/g, " ").trim().slice(0, 200) : "";
      await admin.from("audit_logs").insert({
        actor_id: context.userId,
        action: "consensus_tenant_demand",
        target_type: "consensus_card",
        target_id: cardId,
        metadata: { issue_id: id, item_key: itemKey, revision, has_note: Boolean(note) },
      });
      await admin.from("room_messages").insert({
        issue_id: id,
        sender_id: context.userId,
        message_type: "text",
        body: buildTenantDemandText(`谈拢卡事项「${itemLabel}」`, note || "租户无表决权，诉求已记录"),
        payload: {
          kind: "tenant_demand",
          option: itemLabel,
          demand: note || null,
          anonymous: false,
          host_ai: false,
          scene: "consensus",
        },
      });
      return NextResponse.json({
        ...(await statePayload(admin, id, context)),
        tenant_demand_recorded: true,
        message: "你的诉求已记录为“租户心声”，将随谈拢卡与纪要一并留存；业主确认环节不受影响。",
      });
    }

    let confirmations = await confirmationRows(admin, cardId);
    const already = confirmations.some(
      (row) => row.user_id === context.userId && row.item_key === itemKey && row.revision === revision
    );
    if (!already) {
      const { error } = await admin.from("audit_logs").insert({
        actor_id: context.userId,
        action: "consensus_item_confirmed",
        target_type: "consensus_card",
        target_id: cardId,
        metadata: { issue_id: id, item_key: itemKey, revision },
      });
      if (error) return NextResponse.json({ error: "CONFIRMATION_FAILED", message: error.message }, { status: 400 });
      confirmations = await confirmationRows(admin, cardId);
    }

    const complete = isConsensusFullyConfirmed(content, ownerMemberIds, confirmations, revision);
    if (complete) {
      const { data: profiles } = await admin.from("profiles").select("id, display_name").in("id", memberIds);
      const confirmedContent: ConsensusCardContent = {
        ...content,
        agreeing_parties: memberIds.map((userId) =>
          (profiles ?? []).find((row) => row.id === userId)?.display_name ?? "居民"
        ),
      };
      const confirmedAt = new Date().toISOString();
      const { error } = await admin
        .from("consensus_cards")
        .update({ content: confirmedContent, status: "confirmed", confirmed_at: confirmedAt })
        .eq("id", cardId)
        .eq("status", "draft");
      if (error) return NextResponse.json({ error: "CONSENSUS_CONFIRM_FAILED", message: error.message }, { status: 400 });

      if (content.tasks.length > 0) {
        await admin.from("tasks").insert(
          content.tasks.map((task) => ({
            issue_id: id,
            consensus_card_id: cardId,
            assignee: null,
            assignee_type: task.assignee_type,
            description: task.description,
            due_date: task.due_date,
            status: "pending",
          }))
        );
      }
      await admin.from("audit_logs").insert({
        actor_id: context.userId,
        action: "consensus_card_confirmed",
        target_type: "consensus_card",
        target_id: cardId,
        metadata: { issue_id: id, revision, member_count: memberIds.length, item_count: consensusConfirmationItems(content).length },
      });
      await admin.from("room_messages").insert({
        issue_id: id,
        sender_id: context.userId,
        message_type: "consensus_card",
        body: "谈拢卡已由全体相关方逐项确认并生效；少数意见与执行任务一并保留。",
        payload: { kind: "consensus_card", card_id: cardId, status: "confirmed", content: confirmedContent },
      });
    }
    return NextResponse.json({ ...(await statePayload(admin, id, context)), just_completed: complete });
  }

  return NextResponse.json({ error: "INVALID_ACTION", message: "action 只能是 create / update / confirm" }, { status: 400 });
}
