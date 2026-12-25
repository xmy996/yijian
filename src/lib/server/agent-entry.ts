import type { createAdminClient } from "../supabase/admin.ts";
import { detectMasterIntent, routeMasterIntent } from "../intent-router.ts";
import {
  makeActionCard,
  routeAgent,
  validateActionCard,
  type ActionCard,
  type ActionCardKind,
  type AgentRoute,
  type AgentScene,
  type AgentSurface,
} from "../agent-router.ts";
import { chatJsonDetailed } from "../llm.ts";
import { attachHandoffToCards, recordIssueLaunchFlow } from "./handoff-flow.ts";
import { recordHandoffOnce, type HandoffAgent } from "../agent-handoff.ts";
import { relayForScene } from "../service-relay.ts";
import {
  normalizeEntryText,
  type AgentRunRow,
  type AgentStep,
  type EntryClarify,
  type EntryHandoff,
  type EntryRequest,
  type EntryResponse,
} from "../agent-entry-types.ts";

type Admin = ReturnType<typeof createAdminClient>;

export interface EntryUser {
  id: string;
  communityId?: string | null;
  role?: string | null;
  displayName?: string | null;
}

export const AGENT_SCENES: AgentScene[] = [
  "group_hosting",
  "issue_framing",
  "position_draft",
  "consensus_draft",
  "personal_whisper",
  "personal_template",
  "console_triage",
  "console_overdue",
  "console_silent",
  "console_redline",
  "console_verify",
  "kb_query",
  "precedent_lookup",
  "compliance_check",
  "fidelity_check",
  "wechat_group",
];

const MODEL_CONFIDENCE_THRESHOLD = 0.65;
const MODEL_TIMEOUT_MS = 4000;
const UUID_RE = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

/** agent_handoffs 只接受这六个智能体；议管家没有议题上下文时不落库 */
const RELAY_DB_AGENTS: HandoffAgent[] = ["xiaoyi", "companion", "director", "knowledge", "compliance", "fidelity"];

/**
 * 服务窗交接落库：只有已有议题且两端都是既有智能体时才写。
 * 失败不影响本次响应，前台照常显示交接票。
 */
async function persistServiceHandoff(
  admin: Admin,
  params: { communityId: string; issueId: string; runId: string; handoff: EntryHandoff }
): Promise<EntryHandoff> {
  const { handoff } = params;
  if (!RELAY_DB_AGENTS.includes(handoff.from as HandoffAgent) || !RELAY_DB_AGENTS.includes(handoff.to as HandoffAgent)) {
    return { ...handoff, handoff_id: null };
  }
  try {
    const record = await recordHandoffOnce(
      admin,
      {
        communityId: params.communityId,
        issueId: params.issueId,
        runId: params.runId,
        fromAgent: handoff.from as HandoffAgent,
        toAgent: handoff.to as HandoffAgent,
        triggerEvent: handoff.trigger,
        reason: handoff.reason,
        payload: {
          summary: handoff.summary,
          next_action: handoff.next_action,
          matter: handoff.matter ?? null,
          source: "service",
        },
      },
      `service:${handoff.trigger}`,
      12
    );
    return { ...handoff, handoff_id: record?.id ?? null };
  } catch (error) {
    console.error("[entry] service handoff persist failed", error);
    return { ...handoff, handoff_id: null };
  }
}

const CLASSIFIER_SYSTEM = [
  "你是“议见”社区议事平台统一入口的意图分类器。",
  "只做意图分类，不回答用户问题，不替任何人表态，不做裁决。",
  "只能输出 JSON 对象，格式：{\"intent\":\"...\",\"confidence\":0到1的小数,\"slots\":{}}。",
  `intent 必须严格属于以下 16 类之一：${AGENT_SCENES.join(", ")}。`,
  "slots 可包含 issue_ref、target_user、deadline、amount 等字段，没有就留空对象。",
  "不确定时把 confidence 调低，不要编造意图。",
].join("\n");

const WRITE_CARD_KIND: Partial<Record<AgentScene, ActionCardKind>> = {
  console_overdue: "nudge",
  console_silent: "nudge",
  console_redline: "compliance",
  wechat_group: "wechat_handoff",
};

const READ_ONLY_CARD: Partial<Record<AgentScene, { kind: ActionCardKind; tone: ActionCard["tone"]; title: string; detail: string }>> = {
  kb_query: {
    kind: "kb_answer",
    tone: "info",
    title: "查依据（只读检索）",
    detail: "检索规范层、案例层、程序层的可溯源依据；每条都带来源，找不到时会明确提示人工核实。",
  },
  precedent_lookup: {
    kind: "precedent",
    tone: "info",
    title: "查判例（只读召回）",
    detail: "只召回本小区已核实的相似判例；没有可溯源结果时不会编造案例。",
  },
  fidelity_check: {
    kind: "fidelity",
    tone: "info",
    title: "查看履约台账",
    detail: "只读统计你的承诺事项与兑现率；逾期只提醒，不做惩罚性评分。",
  },
  compliance_check: {
    kind: "status",
    tone: "info",
    title: "合规红线自查",
    detail: "只读扫描程序红线、双过半、比价与留痕，只提示风险，不替代正式审查。",
  },
};

const REPLY_BY_SCENE: Record<AgentScene, string> = {
  group_hosting: "如果群里出现重复争论、情绪升级或冷场，我会先给一句台阶话术；确认后才会在议题里发出。",
  issue_framing: "这件事可以整理成议题草稿。确认后才会创建议题与议题群，我不会替任何人表态。",
  position_draft: "立场卡必须由你确认后才发布；我只帮你整理草稿，不代填、不降低你的底线。",
  consensus_draft: "谈拢卡只是草稿，必须相关方逐项确认后才生效；未采纳的少数意见会完整保留。",
  personal_whisper: "我在，只对你一个人说话。这条回应只有你能看到，不会自动发到群里。",
  personal_template: "我先给你一份表达模板或话术草稿，是否使用、要不要修改都由你决定。",
  console_triage: "我先把需要主任处理的事项整理出来；任何处置都会停在确认卡，确认前不会执行。",
  console_overdue: "逾期履约已整理成催办卡，催办话术先共情再给期限；确认后才会以小议身份发出。",
  console_silent: "静默议题可以发一条温和提醒，不点名、不催表态；是否发出由您确认。",
  console_redline: "红线与程序风险只做提示，不能替代住建/司法等正式审查；核实后再决定下一步。",
  console_verify: "知识与判例需要人工核实后才算正式依据；核实前不会被小议当作正式依据引用。",
  kb_query: "我来帮你查可溯源的规范、案例与程序依据；每条都会带来源，找不到时会明确提示人工核实。",
  precedent_lookup: "我来检索本小区已核实的相似判例；没有可溯源结果时不会拼凑相似故事。",
  compliance_check: "我来做一次合规红线自查：维修基金用途、双过半、比价与留痕。只提示风险，不替代正式审查。",
  fidelity_check: "我来核对你的承诺台账与兑现率；逾期只做提醒，有困难可以在议见厅说明并重新约定时间。",
  wechat_group: "从微信群/小程序唤起后，任何写入议见的动作都会停在确认卡，确认前不会创建议题或发布内容。",
};

interface ClassificationResult {
  scene: AgentScene | null;
  confidence: number;
}

function newRunId(): string {
  try {
    return crypto.randomUUID();
  } catch {
    return `${Date.now().toString(16)}-0000-4000-8000-${Math.random().toString(16).slice(2, 14).padEnd(12, "0")}`;
  }
}

function buildClarify(surface: AgentSurface): EntryClarify {
  if (surface === "management") {
    return {
      question: "您希望我先处理哪件事？",
      options: ["查看今日行动卡", "督办逾期履约", "检查合规红线"],
    };
  }
  return {
    question: "你希望我帮你做哪件事？",
    options: ["发起议题", "查依据", "找议小伴私聊"],
  };
}

async function classifyWithModel(
  text: string,
  surface: AgentSurface,
  communityId: string | null
): Promise<ClassificationResult> {
  try {
    const outcome = await chatJsonDetailed(
      CLASSIFIER_SYSTEM,
      [`surface: ${surface}`, `用户原话：${text}`, "请只输出 JSON，不要输出其他文字。"].join("\n"),
      AbortSignal.timeout(MODEL_TIMEOUT_MS),
      communityId || undefined
    );
    if (!outcome.configured || outcome.error || !outcome.data) {
      return { scene: null, confidence: 0 };
    }
    const data = outcome.data;
    const rawIntent = typeof data.intent === "string" ? data.intent.trim() : "";
    const rawConfidence =
      typeof data.confidence === "number"
        ? data.confidence
        : typeof data.confidence === "string"
          ? Number(data.confidence)
          : NaN;
    const confidence = Number.isFinite(rawConfidence) ? rawConfidence : 0;
    if (
      !AGENT_SCENES.includes(rawIntent as AgentScene) ||
      !Number.isFinite(rawConfidence) ||
      rawConfidence < 0 ||
      rawConfidence > 1 ||
      rawConfidence < MODEL_CONFIDENCE_THRESHOLD
    ) {
      return { scene: null, confidence };
    }
    return { scene: rawIntent as AgentScene, confidence };
  } catch {
    // 模型异常 / 超时：退回澄清卡，绝不抛错到前端
    return { scene: null, confidence: 0 };
  }
}

function buildCards(input: {
  scene: AgentScene;
  route: AgentRoute;
  request: EntryRequest;
  text: string;
  runId: string;
  clarify: EntryClarify | null;
}): ActionCard[] {
  const { scene, route, request, text, runId, clarify } = input;
  if (clarify) return [];

  const basePayload: Record<string, unknown> = {
    issue_id: request.issue_id ?? null,
    source: request.source,
    text_excerpt: text.slice(0, 120),
  };

  if (!route.requires_confirmation) {
    const meta = READ_ONLY_CARD[scene] ?? {
      kind: "status" as ActionCardKind,
      tone: "info" as const,
      title: "只读查询",
      detail: "只读查询，不会写入任何业务表。",
    };
    const card = makeActionCard({
      id: `entry-${scene}-${runId.slice(0, 8)}`,
      agent: route.agent,
      kind: meta.kind,
      tone: meta.tone,
      title: meta.title,
      detail: meta.detail,
      basis: `统一入口规则路由到 ${route.agent} / ${scene}（只读）`,
      requires_confirmation: false,
      meta: { scene, source: request.source },
    });
    return validateActionCard(card) ? [card] : [];
  }

  const kind = WRITE_CARD_KIND[scene] ?? "confirm";
  const isIssueLaunch = scene === "issue_framing";
  const card = makeActionCard({
    id: `entry-${scene}-${runId.slice(0, 8)}`,
    agent: route.agent,
    kind,
    tone: kind === "nudge" ? "urgent" : "confirm",
    title: isIssueLaunch ? "确认创建议题草稿" : "确认后才会执行",
    detail: `${REPLY_BY_SCENE[scene]} 本入口不会直接写入业务表，只在确认卡上等待你确认。`,
    basis: `统一入口路由到 ${route.agent} / ${scene}，涉及写入或对外发送`,
    requires_confirmation: true,
    confirm_label: "确认",
    primary: {
      label: isIssueLaunch ? "确认发起" : "确认",
      action: isIssueLaunch ? "create_issue" : "acknowledge",
      payload: isIssueLaunch
        ? { ...basePayload, source_text: text.slice(0, 300) }
        : basePayload,
    },
    secondary: { label: "取消" },
    meta: { scene, source: request.source },
  });
  return validateActionCard(card) ? [card] : [];
}

/**
 * 统一入口编排（设计文档 1.1）：
 * 归一化 → 规则优先 → 模型分类 → routeAgent → 回复与行动卡片 → 只写 agent_runs → 返回。
 * 本函数不写 issues / room_messages / tasks 等任何业务表。
 */
export async function handleAgentEntry(
  admin: Admin,
  user: EntryUser,
  request: EntryRequest
): Promise<EntryResponse> {
  const startedAt = Date.now();
  const text = normalizeEntryText(request.text);
  const surface = request.surface;
  const source = request.source;
  const communityId = (user.communityId ?? request.community_id ?? "").trim();
  const issueId =
    typeof request.issue_id === "string" && UUID_RE.test(request.issue_id) ? request.issue_id : null;
  const runId = newRunId();

  const rulesIntent = detectMasterIntent(text);
  const ruleHit = rulesIntent !== "personal_whisper";

  let scene: AgentScene;
  let intent: string;
  let confidence: number;
  let fallback = false;
  let clarify: EntryClarify | null = null;
  let route: AgentRoute;
  let steps: AgentStep[];

  if (ruleHit) {
    const master = routeMasterIntent({ text, side: surface, hasIssueContext: Boolean(issueId) });
    scene = master.scene;
    intent = master.intent;
    confidence = 1;
    route = routeAgent(scene);
    steps = [{ agent: route.agent, summary: `规则意图命中：${master.label}` }];
  } else {
    const classified = await classifyWithModel(text, surface, communityId || null);
    if (classified.scene) {
      scene = classified.scene;
      intent = classified.scene;
      confidence = classified.confidence;
      route = routeAgent(scene);
      steps = [
        {
          agent: route.agent,
          summary: `模型意图分类：${scene}（置信度 ${classified.confidence.toFixed(2)}）`,
        },
      ];
    } else {
      scene = surface === "management" ? "console_triage" : "personal_whisper";
      intent = "clarify";
      confidence = classified.confidence;
      fallback = true;
      route = routeAgent(scene);
      clarify = buildClarify(surface);
      steps = [{ agent: route.agent, summary: "规则未命中且模型置信度不足或不可用，返回澄清卡" }];
    }
  }

  const cards = buildCards({ scene, route, request, text, runId, clarify });
  if (cards.length > 0) {
    steps = [...steps, { agent: route.agent, summary: `已生成 ${cards.length} 张行动卡片` }];
  }
  if (clarify) {
    // 安全约束：clarify 非空时 cards 必须为空
    cards.length = 0;
  }
  const reply = clarify
    ? `${clarify.question} 可以选：${clarify.options.join(" / ")}。`
    : REPLY_BY_SCENE[scene];

  const runRow: AgentRunRow = {
    id: runId,
    community_id: communityId || "unknown",
    issue_id: issueId,
    user_id: user.id || null,
    surface,
    source,
    text_excerpt: text.slice(0, 120),
    intent,
    scene,
    agent: route.agent,
    confidence: Number.isFinite(confidence) ? confidence : null,
    steps,
    card_kinds: cards.map((card) => card.kind),
    needs_confirm: cards.some((card) => card.requires_confirmation),
    confirmed: false,
    latency_ms: Math.max(0, Date.now() - startedAt),
    fallback,
  };

  try {
    await admin.from("agent_runs").insert(runRow);
  } catch {
    // 运行记录写入失败不影响本次响应
  }

  // run_id 外键指向 agent_runs，必须先写运行记录，再追加交接单
  if (scene === "issue_framing" && cards.some((card) => card.kind === "confirm" && card.requires_confirmation)) {
    const flow = await recordIssueLaunchFlow(admin, {
      communityId: communityId || "unknown",
      issueId,
      runId,
      text,
      source,
      hasKnowledgeCard: cards.some(
        (card) => card.kind === "precedent" || card.kind === "kb_answer" || card.agent === "knowledge"
      ),
    });
    attachHandoffToCards(cards, flow.handoffId, flow.handoffIds);
  }

  // 服务窗接力：按真实场景算出下一棒；没有议题时只在响应里给交接票，不写库
  let handoff: EntryHandoff | null = null;
  if (source === "service" && !clarify) {
    handoff = relayForScene(scene, { from: request.waiter_id ?? "xiaoyi", matter: text });
    if (handoff && issueId && communityId) {
      handoff = await persistServiceHandoff(admin, { communityId, issueId, runId, handoff });
    } else if (handoff) {
      // 没有议题上下文：只在响应里给交接票，明确不带数据库记录
      handoff = { ...handoff, handoff_id: null };
    }
  }

  return {
    run_id: runId,
    scene,
    agent: route.agent,
    confidence,
    reply,
    cards,
    steps,
    clarify,
    ...(handoff ? { handoff } : {}),
  };
}
