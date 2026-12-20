import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { loadIssueContext } from "@/lib/server/issue-context";
import { loadAgentPromptContext } from "@/lib/server/agent-context";
import { loadPublishedCards } from "@/lib/server/stage3-data";
import { chatJsonDetailed } from "@/lib/llm";
import { guardAiRequest } from "@/lib/server/ai-quota";
import {
  buildFramingNodes,
  buildFramingSummary,
  validateFramingNodes,
  type DivergenceNode,
} from "@/lib/agents/framing";
import { scenarioGuide } from "@/lib/scenario-guide";

const SYSTEM_PROMPT = `你是“议见”平台的议题塑形智能体 agent_issue_framing。
你的唯一任务：把议题拆成“要不要做 / 怎么做 / 谁承担”三层分歧，输出分歧地图。
必须只输出 JSON 对象：{"nodes":[{"description":"...","involved_parties":["..."],"divergence_type":"principle|distribution|missing_info"}]}

硬性禁止：
1. 不得给方案、不得评价任何一方对错、不得预测结果。
2. 不得对分歧排序、标重要性、推荐优先处理哪个。
3. 不得在节点中输出 priority / rank / key / recommended / score / order 等字段。
4. 每个节点必须写清 description、至少一个 involved_parties、合法的 divergence_type。
5. 只描述分歧结构，不替任何人表态。
6. 分歧要基于输入中真实出现的讨论内容与立场卡，不得凭空编造没有出现过的争议点。
7. 必须贴合该议题的场景焦点（见输入中的 scenario），不同场景的分歧结构应明显不同，不得套用通用模板。`;

const TYPE_LABEL: Record<string, string> = {
  resource_allocation: "资源分配",
  behavior_norms: "行为规约",
  public_repair: "公共维修",
  public_funds: "公共资金",
  elevator: "加装电梯",
  parking: "停车位",
  pet: "宠物管理",
  noise: "噪音",
  public_space: "公共空间",
  property_fee: "物业费",
};

export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const context = await loadIssueContext(id);
  if (!context) {
    return NextResponse.json({ error: "UNAUTHORIZED_OR_NOT_FOUND" }, { status: 401 });
  }
  const canOperate = context.isHost || context.role === "facilitator" || context.role === "admin";
  if (!canOperate) {
    return NextResponse.json(
      { error: "FORBIDDEN", message: "只有议题发起人、主持人或管理员可以生成分歧地图" },
      { status: 403 }
    );
  }
  const limited = await guardAiRequest(context.userId);
  if (limited) return limited;
  if (context.issue.current_stage !== "FRAMING") {
    return NextResponse.json(
      {
        error: "STAGE_NOT_FRAMING",
        message: `当前阶段为 ${context.issue.current_stage}，只能在 FRAMING 阶段生成分歧地图`,
      },
      { status: 409 }
    );
  }

  const admin = createAdminClient();
  const [{ data: issue }, { data: members }, { data: messages }, { data: latest }, publishedCards] =
    await Promise.all([
      admin.from("issues").select("title, description, template_type").eq("id", id).maybeSingle(),
      admin.from("issue_members").select("user_id").eq("issue_id", id),
      admin
        .from("room_messages")
        .select("body, message_type, created_at")
        .eq("issue_id", id)
        .order("created_at", { ascending: false })
        .limit(60),
      admin
        .from("divergence_maps")
        .select("stage_version")
        .eq("issue_id", id)
        .order("stage_version", { ascending: false })
        .limit(1)
        .maybeSingle(),
      loadPublishedCards(admin, id),
    ]);

  const memberIds = (members ?? []).map((row) => row.user_id as string);
  const { data: profiles } = memberIds.length
    ? await admin.from("profiles").select("id, display_name").in("id", memberIds)
    : { data: [] as Array<{ id: string; display_name: string }> };

  const memberNames = (profiles ?? []).map((profile) => profile.display_name as string);
  const recentText = (messages ?? [])
    .filter((row) => row.message_type === "text" && typeof row.body === "string")
    .reverse()
    .map((row) => `- ${row.body}`)
    .join("\n");

  const title = (issue?.title as string) ?? "未命名议题";
  const templateType = (issue?.template_type as string) ?? "public_space";
  const scenario = scenarioGuide(templateType);

  let nodes: DivergenceNode[] = [];
  let source: "llm" | "rule_fallback" = "rule_fallback";
  let fallbackReason = "";

  const promptContext = await loadAgentPromptContext(admin, {
    userId: context.userId,
    communityId: context.communityId,
    issueId: id,
    surfaceLabel: "议题塑形与分歧识别",
    profile: { display_name: context.displayName, role: context.role },
  });
  const llm = await chatJsonDetailed(
    SYSTEM_PROMPT,
    JSON.stringify({
      session_context: promptContext.promptBlock,
      issue: { title, description: issue?.description ?? "", template_type: templateType },
      template_label: TYPE_LABEL[templateType] ?? templateType,
      scenario: {
        focus: scenario.focus,
        stakeholders: scenario.stakeholders,
        suggested_rules: scenario.rules,
        reference_practice: scenario.icebreaker,
      },
      members: memberNames,
      recent_messages: recentText.slice(0, 4000),
      published_positions: publishedCards.map((card) => ({
        author: card.author_name,
        position: card.position,
        reasons: card.reasons,
        acceptable_boundaries: card.boundaries,
      })),
    }),
    undefined,
    context.communityId
  );

  if (llm.data) {
    const validation = validateFramingNodes(llm.data.nodes);
    if (validation.ok) {
      nodes = validation.nodes;
      source = "llm";
    } else {
      fallbackReason = validation.errors.join("；");
    }
  } else {
    fallbackReason = llm.notice ?? llm.error ?? "生成模型未返回可用结果，已使用规则版分歧结构";
  }

  if (source === "rule_fallback") {
    nodes = buildFramingNodes(templateType, title);
  }

  const stageVersion = ((latest?.stage_version as number) ?? 0) + 1;
  const summary = buildFramingSummary(nodes);

  const { data: map, error } = await admin
    .from("divergence_maps")
    .insert({ issue_id: id, stage_version: stageVersion, nodes })
    .select()
    .single();

  if (error) {
    return NextResponse.json({ error: "DIVERGENCE_MAP_INSERT_FAILED", message: error.message }, { status: 400 });
  }

  const { data: message } = await admin
    .from("room_messages")
    .insert({
      issue_id: id,
      sender_id: context.userId,
      message_type: "system",
      body: summary,
      payload: {
        kind: "divergence_map",
        map_id: map.id,
        stage_version: stageVersion,
        nodes,
        framing_summary: summary,
        source,
      },
    })
    .select()
    .single();

  await admin.from("audit_logs").insert({
    actor_id: context.userId,
    action: "divergence_map_generated",
    target_type: "issue",
    target_id: id,
    metadata: {
      map_id: map.id,
      stage_version: stageVersion,
      source,
      fallback_reason: fallbackReason || null,
      node_count: nodes.length,
      published_card_count: publishedCards.length,
    },
  });

  return NextResponse.json(
    {
      map,
      message,
      nodes,
      framing_summary: summary,
      source,
      fallback_reason: fallbackReason || null,
    },
    { status: 201 }
  );
}
