import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { loadIssueContext } from "@/lib/server/issue-context";
import { translatePositionCardWithLLm } from "@/lib/agents/position-translator";
import { normalizeBoundaries } from "@/lib/position-card";
import { loadAgentPromptContext } from "@/lib/server/agent-context";

/** 破冰提示：引导用户把“底线”写成“如果…则…”的条件，而不是硬碰硬 */
function buildBufferHint(boundaries: string[]): string {
  if (boundaries.length === 0) {
    return "试着把底线写成“如果…则…”的条件，例如“如果给予一次性补偿，则可以接受施工”，更容易谈拢。";
  }
  return "你已给出条件，可以再补一句“如果…则…”的让步空间，给对方一个台阶，也为下次复会留余地。";
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const context = await loadIssueContext(id);
  if (!context) {
    return NextResponse.json({ error: "UNAUTHORIZED_OR_NOT_FOUND" }, { status: 401 });
  }
  if (!context.isMember && !context.isHost) {
    return NextResponse.json({ error: "NOT_ISSUE_MEMBER", message: "你不是该议题成员，无法提交立场卡" }, { status: 403 });
  }
  if (context.issue.current_stage !== "POSITIONING") {
    return NextResponse.json(
      {
        error: "STAGE_NOT_POSITIONING",
        message: `当前阶段为 ${context.issue.current_stage}，只能在 POSITIONING 阶段提交立场卡`,
      },
      { status: 409 }
    );
  }

  let body: { raw_text?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "INVALID_JSON" }, { status: 400 });
  }

  const rawText = typeof body.raw_text === "string" ? body.raw_text.trim() : "";
  if (!rawText) {
    return NextResponse.json({ error: "EMPTY_INPUT", message: "请先写下你的想法，再整理立场卡" }, { status: 400 });
  }

  const admin = createAdminClient();

  // 加载用户表达风格，让 AI 整理措辞更贴合该用户；未设置则传 undefined
  const { data: negotiation } = await admin
    .from("negotiation_profiles")
    .select("expression_style")
    .eq("user_id", context.userId)
    .maybeSingle();

  // 第七十阶段：立场卡整理 prompt 注入当前社区 / 用户身份 / 楼栋产权 / 议题 / 阶段
  const promptContext = await loadAgentPromptContext(admin, {
    userId: context.userId,
    communityId: context.communityId,
    issueId: id,
    surfaceLabel: "帮我组织立场卡",
    profile: { display_name: context.displayName, role: context.role },
  });
  const { draft, source, fallback_reason } = await translatePositionCardWithLLm(
    rawText,
    (negotiation?.expression_style as string | undefined) ?? undefined,
    context.communityId,
    promptContext.promptBlock
  );

  const { data: card, error } = await admin
    .from("position_cards")
    .insert({
      issue_id: id,
      user_id: context.userId,
      position: draft.position,
      reasons: draft.reasons,
      acceptable_boundaries: normalizeBoundaries(draft.acceptable_boundaries),
      status: "draft",
      round_number: 1,
    })
    .select()
    .single();

  if (error) {
    return NextResponse.json({ error: "DRAFT_INSERT_FAILED", message: error.message }, { status: 400 });
  }

  await admin.from("audit_logs").insert({
    actor_id: context.userId,
    action: "position_card_draft_created",
    target_type: "position_card",
    target_id: card.id,
    metadata: { issue_id: id, missing_fields: draft.missing_fields, source, fallback_reason: fallback_reason || null },
  });

  return NextResponse.json(
    {
      card_id: card.id,
      draft,
      status: "draft",
      source,
      fallback_reason: fallback_reason || null,
      buffer_hint: buildBufferHint(draft.acceptable_boundaries),
    },
    { status: 201 }
  );
}
