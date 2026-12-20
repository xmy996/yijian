import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { CLOSURE_TYPES, ISSUE_STAGES, type IssueStage } from "@/lib/stage-machine";
import { syncExperienceCard } from "@/lib/server/experience";
import { syncPrecedentForIssue } from "@/lib/server/precedent-store";
import { syncCovenant } from "@/lib/server/covenant";
import { recordEvidence } from "@/lib/server/evidence";
import { generateCommunityMemory } from "@/lib/community-memory";
import { syncMediationStory } from "@/lib/server/mediation-story";
import { getIssueCommunityMap, getUserCommunity, resolveCommunityForIssue } from "@/lib/server/community-store";
import { validateConsensusContent } from "@/lib/consensus-card";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  }

  let body: { next_stage?: unknown; closure_type?: unknown; note?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "INVALID_JSON" }, { status: 400 });
  }

  const nextStage = body.next_stage as IssueStage;
  if (!ISSUE_STAGES.includes(nextStage)) {
    return NextResponse.json({ error: "INVALID_NEXT_STAGE" }, { status: 400 });
  }

  let closureType: (typeof CLOSURE_TYPES)[number] | null = null;
  if (body.closure_type !== undefined && body.closure_type !== null) {
    if (!CLOSURE_TYPES.includes(body.closure_type as (typeof CLOSURE_TYPES)[number])) {
      return NextResponse.json({ error: "INVALID_CLOSURE_TYPE" }, { status: 400 });
    }
    closureType = body.closure_type as (typeof CLOSURE_TYPES)[number];
  }

  const admin = createAdminClient();
  // 第七十阶段：推进阶段前校验议题属于当前用户社区，阻止跨小区越权推进
  const [userCommunity, issueCommunityMap] = await Promise.all([
    getUserCommunity(admin, user.id),
    getIssueCommunityMap(admin, [id]),
  ]);
  const issueOwnerCommunity = issueCommunityMap.get(id) ?? "sunshine_garden";
  if (issueOwnerCommunity !== userCommunity) {
    return NextResponse.json({ error: "ISSUE_NOT_FOUND" }, { status: 404 });
  }
  const { data: beforeIssue } = await admin.from("issues").select("current_stage").eq("id", id).maybeSingle();
  const fromStage = (beforeIssue?.current_stage as string | undefined) ?? null;
  if (nextStage === "CLOSED" && closureType === "closed_with_consensus") {
    const { data: card } = await admin
      .from("consensus_cards")
      .select("content, status")
      .eq("issue_id", id)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    const validation = card ? validateConsensusContent(card.content) : null;
    if (card?.status !== "confirmed" || !validation?.ok) {
      return NextResponse.json(
        {
          error: "CONFIRMED_CONSENSUS_CARD_REQUIRED",
          message: "有共识结案前，必须由全体相关方逐项确认谈拢卡；少数意见不得为空或被删除",
        },
        { status: 409 }
      );
    }
  }

  const { data, error } = await admin.rpc("advance_issue_stage", {
    p_issue_id: id,
    p_next_stage: nextStage,
    p_actor: user.id,
    p_closure_type: closureType,
    p_metadata: typeof body.note === "string" ? { note: body.note } : {},
  });

  if (error) {
    // 42501 = 越权推进；P0001 = 非法转换 / 恢复目标错误 / 缺少结案类型
    const status = error.code === "42501" ? 403 : error.code === "P0001" ? 409 : 400;
    return NextResponse.json(
      { error: error.message, code: error.code, details: error.details },
      { status }
    );
  }

  // 阶段闯关：推进成功后在聊天流中间留一张仪式感总结卡（含人数、最大分歧、下一步）
  if (fromStage && fromStage !== nextStage) {
    const summary = await buildStageSummary(admin, id, fromStage, nextStage);
    await admin.from("room_messages").insert({
      issue_id: id,
      sender_id: user.id,
      message_type: "system",
      body: `🎉 ${celebrationText(nextStage)}`,
      payload: { kind: "stage_summary", ...summary },
    });
  }

  // 结案后自动复盘：生成“社区经验卡片”进入知识库案例层待审核
  let experience = null;
  let precedent = null;
  let covenant = null;
  let memory = null;
  let mediationStory = null;
  if (nextStage === "CLOSED") {
    experience = await syncExperienceCard(admin, id, user.id);
    // 第六十一阶段：把这次谈拢沉淀为本小区判例（含暂停复会的场景）
    precedent = await syncPrecedentForIssue(admin, id, user.id);
    // 行为规约类议题：自动提炼《社区公约（草案）》，并记录一次生成审计
    covenant = await syncCovenant(admin, id, user.id);

    // 证据链：结案时对最新谈拢卡固化一次 SHA-256 指纹（操作者 + 时间 + 核心内容）
    const { data: consensus } = await admin
      .from("consensus_cards")
      .select("content, status, confirmed_at")
      .eq("issue_id", id)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (consensus) {
      await recordEvidence(admin, {
        issueId: id,
        scope: "consensus_card",
        actorId: user.id,
        core: {
          content: consensus.content,
          status: consensus.status,
          confirmed_at: consensus.confirmed_at ?? null,
        },
      });
    }

    // 社区文化墙：结案后生成一段可被记住的社区大事记，写入消息流供“我们的社区”聚合
    const { data: issueMeta } = await admin
      .from("issues")
      .select("title, created_at")
      .eq("id", id)
      .maybeSingle();
    const content = (consensus?.content ?? {}) as Record<string, unknown>;
    const minorities = Array.isArray(content.minority_opinions) ? content.minority_opinions.length : 0;
    const days = issueMeta?.created_at
      ? Math.max(1, Math.ceil((Date.now() - new Date(issueMeta.created_at as string).getTime()) / 86400000))
      : 1;
    const communityId = await resolveCommunityForIssue(admin, id, user.id);
    memory = await generateCommunityMemory(
      {
        title: (issueMeta?.title as string | null) ?? "这次社区议事",
        days,
        hasConsensus: Boolean(consensus),
        minorityCount: minorities,
        stageNote: typeof body.note === "string" ? body.note : null,
      },
      communityId
    );
    await admin.from("room_messages").insert({
      issue_id: id,
      sender_id: user.id,
      message_type: "system",
      body: memory.poem,
      payload: { kind: "community_memory", author_name: "小议 · 社区大事记", host_ai: true, ...memory },
    });

    // 非虚构叙事：依据完整结案档案生成《社区调停手记》，失败不影响结案。
    mediationStory = await syncMediationStory(admin, id, user.id);
  }

  return NextResponse.json({ issue: data, experience, precedent, covenant, memory, mediation_story: mediationStory });
}

const NEXT_ACTIONS: Record<string, string> = {
  FRAMING: "补充事实，把分歧地图看清楚",
  POSITIONING: "提交你的立场卡，写清底线条件",
  HYBRIDIZING: "完成方案盲评，看看哪个更合理",
  CONSOLIDATING: "逐条确认谈拢卡，别让少数意见被漏掉",
  CLOSED: "按任务清单执行，按时复盘",
  PAUSED: "先补关键事实，再恢复讨论",
  PAUSED_REPORT: "围绕阶段报告补齐缺口",
};

function celebrationText(nextStage: string): string {
  switch (nextStage) {
    case "FRAMING":
      return "大家开始梳理分歧了，先把事实摆清楚！";
    case "POSITIONING":
      return "大家已完成分歧梳理，进入提出主张阶段！";
    case "HYBRIDIZING":
      return "大家已完成立场表达，进入方案盲评阶段！";
    case "CONSOLIDATING":
      return "方案已达到共识阈值，进入谈拢卡确认阶段！";
    case "CLOSED":
      return "议题已结案，感谢每一位认真表达的邻居！";
    default:
      return "议题已进入新阶段，继续往前推进。";
  }
}

/** 阶段总结：核心支持/反对人数、最大分歧 TOP1、下一步动作 */
async function buildStageSummary(
  admin: ReturnType<typeof createAdminClient>,
  issueId: string,
  fromStage: string,
  toStage: string
) {
  const [{ data: messages }, { data: cards }, { data: map }] = await Promise.all([
    admin.from("room_messages").select("payload").eq("issue_id", issueId).eq("message_type", "position_card"),
    admin.from("position_cards").select("id").eq("issue_id", issueId).eq("status", "published"),
    admin
      .from("divergence_maps")
      .select("nodes")
      .eq("issue_id", issueId)
      .order("stage_version", { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);

  let support = 0;
  let oppose = 0;
  let abstain = 0;
  for (const row of messages ?? []) {
    const payload = (row.payload ?? {}) as Record<string, unknown>;
    if (payload.quick_stance !== true) continue;
    if (payload.stance === "support") support += 1;
    else if (payload.stance === "oppose") oppose += 1;
    else if (payload.stance === "abstain") abstain += 1;
  }

  const nodes = Array.isArray(map?.nodes) ? (map.nodes as Array<Record<string, unknown>>) : [];
  const top =
    nodes.find((node) => node.divergence_type === "principle") ??
    nodes.find((node) => typeof node.description === "string") ??
    null;

  return {
    from_stage: fromStage,
    to_stage: toStage,
    support,
    oppose,
    abstain,
    card_count: (cards ?? []).length,
    top_divergence: typeof top?.description === "string" ? top.description : "暂无记录",
    next_action: NEXT_ACTIONS[toStage] ?? "继续推进议题",
  };
}
