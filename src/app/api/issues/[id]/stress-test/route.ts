import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { loadIssueContext } from "@/lib/server/issue-context";
import { loadAgentPromptContext } from "@/lib/server/agent-context";
import {
  buildStressTestWithLLm,
  evaluateConvergence,
  type ConvergenceCardInput,
  type StressProfileInput,
} from "@/lib/agents/convergence";
import { loadLatestDivergenceMap, loadPublishedCards } from "@/lib/server/stage3-data";
import { translatePositionCardWithLLm } from "@/lib/agents/position-translator";
import { normalizeBoundaries } from "@/lib/position-card";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const context = await loadIssueContext(id);
  if (!context) return NextResponse.json({ error: "UNAUTHORIZED_OR_NOT_FOUND" }, { status: 401 });
  if (!context.isMember && !context.isHost) {
    return NextResponse.json({ error: "NOT_ISSUE_MEMBER", message: "只有议题成员可以使用压力测试" }, { status: 403 });
  }
  if (!["POSITIONING", "HYBRIDIZING"].includes(context.issue.current_stage)) {
    return NextResponse.json(
      {
        error: "STAGE_NOT_SUPPORTED",
        message: `当前阶段为 ${context.issue.current_stage}，压力测试仅用于 POSITIONING / HYBRIDIZING`,
      },
      { status: 409 }
    );
  }

  let body: { card_id?: unknown; raw_text?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "INVALID_JSON" }, { status: 400 });
  }

  const admin = createAdminClient();

  // 加载当前用户的议见分身偏好，让追问结合其价值标签与表达风格
  const [{ data: negotiation }, map, cards] = await Promise.all([
    admin
      .from("negotiation_profiles")
      .select("value_tags, concern_domains, expression_style")
      .eq("user_id", context.userId)
      .maybeSingle(),
    loadLatestDivergenceMap(admin, id),
    loadPublishedCards(admin, id),
  ]);

  const profile: StressProfileInput = {
    value_tags: Array.isArray(negotiation?.value_tags) ? (negotiation.value_tags as string[]) : [],
    concern_domains: Array.isArray(negotiation?.concern_domains) ? (negotiation.concern_domains as string[]) : [],
    expression_style: (negotiation?.expression_style as string | undefined) ?? "未设置",
  };

  let target: ConvergenceCardInput | null = null;

  if (typeof body.card_id === "string" && body.card_id) {
    const { data: card } = await admin
      .from("position_cards")
      .select("id, user_id, position, acceptable_boundaries")
      .eq("id", body.card_id)
      .eq("issue_id", id)
      .maybeSingle();
    if (!card) {
      return NextResponse.json({ error: "CARD_NOT_FOUND" }, { status: 404 });
    }
    if (card.user_id !== context.userId) {
      return NextResponse.json(
        { error: "NOT_CARD_OWNER", message: "压力测试只针对你自己的立场卡，不能用来评判他人" },
        { status: 403 }
      );
    }
    target = {
      id: card.id as string,
      author_name: context.displayName,
      position: (card.position as string) ?? "",
      boundaries: normalizeBoundaries(card.acceptable_boundaries),
    };
  } else if (typeof body.raw_text === "string" && body.raw_text.trim()) {
    const promptContext = await loadAgentPromptContext(admin, {
      userId: context.userId,
      communityId: context.communityId,
      issueId: id,
      surfaceLabel: "压力测试",
      profile: { display_name: context.displayName, role: context.role },
    });
    const parsed = await translatePositionCardWithLLm(
      body.raw_text,
      profile.expression_style,
      context.communityId,
      promptContext.promptBlock
    );
    target = {
      id: "draft",
      author_name: context.displayName,
      position: parsed.draft.position || body.raw_text.trim(),
      boundaries: normalizeBoundaries(parsed.draft.acceptable_boundaries),
    };
  }

  if (!target) {
    return NextResponse.json(
      { error: "MISSING_CARD", message: "请先提交立场卡，或写下你想压力测试的表达" },
      { status: 400 }
    );
  }

  const convergence = evaluateConvergence({ nodes: map?.nodes ?? [], cards });
  const stress = await buildStressTestWithLLm(
    { card: target, signals: convergence.signals, profile },
    context.communityId
  );

  await admin.from("audit_logs").insert({
    actor_id: context.userId,
    action: "position_stress_tested",
    target_type: "position_card",
    target_id: target.id === "draft" ? null : target.id,
    metadata: {
      issue_id: id,
      question_count: stress.result.questions.length,
      source: stress.source,
      fallback_reason: stress.fallback_reason || null,
      value_tags: profile.value_tags,
    },
  });

  return NextResponse.json({
    card: target,
    stress_test: stress.result,
    convergence: { signals: convergence.signals, summary: convergence.summary, note: convergence.note },
    source: stress.source,
    fallback_reason: stress.fallback_reason || null,
    profile_used: profile,
  });
}
