import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { loadIssueContext } from "@/lib/server/issue-context";
import { checkPublishable, validatePositionCard } from "@/lib/position-card";
import { loadPublishedCards } from "@/lib/server/stage3-data";
import { summarizeMeeting } from "@/lib/server/host-messages";
import { isUserMuted } from "@/lib/server/moderation-store";
import { getLatestDelegationRecords } from "@/lib/server/delegation-store";
import { canRepresent } from "@/lib/delegation";
import { getCommunitySettings } from "@/lib/server/community-store";
import { evaluateEvidenceGate, isPhotoEvidenceRequired } from "@/lib/photo-evidence";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const context = await loadIssueContext(id);
  if (!context) {
    return NextResponse.json({ error: "UNAUTHORIZED_OR_NOT_FOUND" }, { status: 401 });
  }

  let body: {
    card_id?: unknown;
    position?: unknown;
    reasons?: unknown;
    acceptable_boundaries?: unknown;
    interest_values?: unknown;
    confirmed?: unknown;
    on_behalf_of?: unknown;
  };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "INVALID_JSON" }, { status: 400 });
  }

  const cardId = typeof body.card_id === "string" ? body.card_id : "";
  if (!cardId) {
    return NextResponse.json({ error: "MISSING_CARD_ID" }, { status: 400 });
  }

  const admin = createAdminClient();
  if (await isUserMuted(admin, id, context.userId)) {
    return NextResponse.json(
      { error: "MUTED", message: "你已被主持人设为只读，暂时不能发布立场卡。" },
      { status: 403 }
    );
  }

  // 委托投票：代理人可在委托人有效委托下，代其发布立场卡
  const onBehalfId =
    typeof body.on_behalf_of === "string" && body.on_behalf_of && body.on_behalf_of !== context.userId
      ? body.on_behalf_of
      : "";
  let onBehalfName: string | null = null;
  if (onBehalfId) {
    const records = await getLatestDelegationRecords(admin, id);
    if (!canRepresent(records, onBehalfId, context.userId)) {
      return NextResponse.json(
        { error: "NO_DELEGATION", message: "对方没有把投票权委托给你，或委托已撤销" },
        { status: 403 }
      );
    }
    const { data: profile } = await admin
      .from("profiles")
      .select("display_name")
      .eq("id", onBehalfId)
      .maybeSingle();
    onBehalfName = (profile?.display_name as string | undefined) ?? "居民";
  }

  const { data: card } = await admin
    .from("position_cards")
    .select("id, issue_id, user_id, status")
    .eq("id", cardId)
    .eq("issue_id", id)
    .maybeSingle();

  if (!card) {
    return NextResponse.json({ error: "CARD_NOT_FOUND" }, { status: 404 });
  }
  if (card.user_id !== context.userId) {
    return NextResponse.json({ error: "NOT_CARD_OWNER", message: "只能发布自己的立场卡" }, { status: 403 });
  }

  const validation = validatePositionCard({
    position: body.position,
    reasons: body.reasons,
    acceptable_boundaries: body.acceptable_boundaries,
    interest_values: body.interest_values,
  });

  const publishable = checkPublishable({
    status: card.status,
    confirmed: body.confirmed === true,
    validation,
  });
  if (!publishable.ok) {
    return NextResponse.json({ error: publishable.code, message: publishable.message }, { status: publishable.status });
  }

  // 第五十八阶段：验真模式——公共维修议题开启后，没有现场照片不能发布立场卡
  const communitySettings = await getCommunitySettings(admin, context.communityId);
  if (isPhotoEvidenceRequired(communitySettings, context.issue.template_type)) {
    const { data: photoRows } = await admin
      .from("room_messages")
      .select("payload")
      .eq("issue_id", id)
      .eq("sender_id", context.userId)
      .eq("message_type", "attachment")
      .order("created_at", { ascending: false })
      .limit(30);
    const hasPhoto = (photoRows ?? []).some((row) => {
      const attachment = (row.payload as Record<string, unknown> | null)?.attachment;
      return (
        Boolean(attachment && typeof attachment === "object") &&
        (attachment as Record<string, unknown>).kind === "image"
      );
    });
    const gate = evaluateEvidenceGate({ required: true, hasPhoto });
    if (!gate.ok) {
      return NextResponse.json({ error: gate.code, message: gate.message }, { status: 403 });
    }
  }

  if (context.issue.current_stage !== "POSITIONING") {
    return NextResponse.json(
      {
        error: "STAGE_NOT_POSITIONING",
        message: `当前阶段为 ${context.issue.current_stage}，立场卡已无法发布，请等待恢复 POSITIONING`,
      },
      { status: 409 }
    );
  }

  const storedBoundaries = validation.cleaned.interest_values.length > 0
    ? { boundaries: validation.cleaned.acceptable_boundaries, metrics: validation.cleaned.interest_values }
    : validation.cleaned.acceptable_boundaries;

  const { data: published, error } = await admin
    .from("position_cards")
    .update({
      position: validation.cleaned.position,
      reasons: validation.cleaned.reasons,
      acceptable_boundaries: storedBoundaries,
      status: "published",
      confirmed_by_user_at: new Date().toISOString(),
    })
    .eq("id", cardId)
    .select()
    .single();

  if (error) {
    const frozen = error.message.includes("POSITION_CARD_PUBLISH_NOT_ALLOWED_IN_STAGE");
    return NextResponse.json(
      {
        error: frozen ? "STAGE_NOT_POSITIONING" : "PUBLISH_FAILED",
        message: frozen ? "当前阶段不允许发布立场卡" : error.message,
      },
      { status: frozen ? 409 : 400 }
    );
  }

  const { data: message } = await admin
    .from("room_messages")
    .insert({
      issue_id: id,
      sender_id: context.userId,
      message_type: "position_card",
      body: validation.cleaned.position,
      payload: {
        card_id: cardId,
        status: "published",
        position: validation.cleaned.position,
        reasons: validation.cleaned.reasons,
        acceptable_boundaries: validation.cleaned.acceptable_boundaries,
        interest_values: validation.cleaned.interest_values,
        author_id: context.userId,
        author_name: context.displayName,
        ...(onBehalfId && onBehalfName
          ? { on_behalf_of_id: onBehalfId, on_behalf_of_name: onBehalfName, delegated: true }
          : {}),
      },
    })
    .select()
    .single();

  await admin.from("audit_logs").insert({
    actor_id: context.userId,
    action: "position_card_published",
    target_type: "position_card",
    target_id: cardId,
    metadata: {
      issue_id: id,
      from: "draft",
      to: "published",
      message_id: message?.id ?? null,
      ...(onBehalfId ? { on_behalf_of: onBehalfId } : {}),
    },
  });

  // 小议总结语：发布立场卡后，用一句话把各方诉求“接住”，给台阶
  const allCards = await loadPublishedCards(admin, id);
  const hostSummary = await summarizeMeeting(
    admin,
    id,
    (context.issue.created_by as string | null) ?? context.userId,
    allCards.map((item) => ({
      author_name: item.author_name,
      position: item.position,
      boundaries: item.boundaries,
    })),
    context.issue.current_stage
  );

  return NextResponse.json({ card: published, message, status: "published", host_summary: hostSummary }, { status: 200 });
}
