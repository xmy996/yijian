import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getUserCommunityAccess, resolveCommunityName } from "@/lib/server/community-store";
import { getCommunityMembership } from "@/lib/server/community-membership";
import { isManagementRole } from "@/lib/roles";
import {
  AGENT_ROSTER,
  buildRouteLog,
  makeActionCard,
  routeAgent,
  routeByText,
  sanitizeCards,
  type ActionCard,
  type AgentScene,
  type AgentSurface,
  type TextRoute,
} from "@/lib/agent-router";
import {
  buildManagementReply,
  buildResidentReply,
  loadDirectorCards,
  loadResidentCards,
} from "@/lib/server/agent-feed";
import { buildWechatReply } from "@/lib/wechat-embed";
import { getTodayPatrol } from "@/lib/server/agent-patrol";
import { chatConfigured, chatJsonDetailed } from "@/lib/llm";
import { contextPrefix, type CompanionContext } from "@/lib/companion-context";
import { issueBelongsToCommunity, loadCommunityIssues } from "@/lib/server/community-scope";
import { loadAgentPromptContext } from "@/lib/server/agent-context";
import { loadMemoryPromptLine } from "@/lib/server/personal-memory";
import {
  detectCrossCommunityRequest,
  extractIssueTitle,
  routeMasterIntent,
  type MasterRoute,
} from "@/lib/intent-router";
import {
  failureNotice,
  fallbackPrefix,
  providerFromOutcome,
  sourceLabel,
  strongIntentOf,
  type AgentReplyProvider,
  type AgentReplySource,
} from "@/lib/agent-source";

function originOf(request: Request): string {
  try {
    return new URL(request.url).origin;
  } catch {
    return "";
  }
}

const RESIDENT_AGENTS = ["companion", "xiaoyi", "knowledge", "compliance", "fidelity"] as const;
type ResidentAgent = (typeof RESIDENT_AGENTS)[number];

const RESIDENT_SYSTEM = [
  "你是“议见”社区议事平台的议事助手（议小伴 / 小议）。",
  "铁律：",
  "1. 你不替任何用户做决定、不投票、不评价谁对谁错、不宣布共识达成，也不声称已替用户发送或发布。",
  "2. 不编造政策条文、金额、案例或人物背景；不确定就说不确定，并建议人工核实。",
  "3. 必须结合下面提供的当前上下文（社区、用户身份/楼栋/产权、当前议题与阶段）回答，禁止忽略上下文裸答。",
  "4. 回复口语、简短、可执行（不超过 220 字）；需要用户补全处保留 XX 占位。",
  '5. 只输出 JSON：{"agent":"companion|xiaoyi|knowledge|compliance|fidelity","reply":"给用户看的正文","suggestions":["可选追问1","可选追问2"]}。',
].join("\n");

const MANAGEMENT_SYSTEM = [
  "你是“议见”平台的主任台助手，服务对象是居委会 / 物业主持人。",
  "铁律：",
  "1. 只能基于下方提供的当前社区、用户身份、今日行动卡摘要回答，不得编造数据、人名或议题。",
  "2. 不替主任执行任何处置（催办、发布、核实都必须由主任在确认卡上确认）。",
  "3. 不评价居民对错，不公开点名批评。",
  "4. 结合上下文给出简洁、可执行的建议（不超过 220 字）。",
  '5. 只输出 JSON：{"reply":"给主任看的正文","suggestions":["可选追问1","可选追问2"]}。',
].join("\n");

const GROUP_SYSTEM = [
  "你是“议见”平台的社区大群助手“小议”。",
  "铁律：",
  "1. 结合下方当前社区、当前用户身份与楼栋产权回答群友；不确定就说不确定，不编造政策或案例。",
  "2. 不替任何人表态、不评价谁对谁错、不宣布共识达成，也不声称已创建议题。",
  "3. 如果居民想发起议题，提醒他说“@小议 发起议题：一句话说清楚”，需要他自己点确认卡才会创建。",
  "4. 回复简短口语（不超过 160 字），适合微信群阅读。",
  '5. 只输出 JSON：{"reply":"给群友看的正文","suggestions":["可选建议1"]}。',
].join("\n");

interface RoutingResult {
  route: TextRoute;
  source: "rule" | "llm" | "fallback";
  degraded: boolean;
}

function strongRoute(message: string): TextRoute | null {
  const intent = strongIntentOf(message);
  if (!intent) return null;
  if (intent === "kb_query") return { ...routeAgent("kb_query"), matched: "查依据" };
  if (intent === "precedent_lookup") return { ...routeAgent("precedent_lookup"), matched: "案例/判例" };
  return { ...routeAgent("fidelity_check"), matched: "履约" };
}

function isIssueCreateCommand(text: string): boolean {
  return /(发起|建个?议题|提个?议题|开个?议题|发成议题|发个?议题|建议题)/.test(text);
}

async function logRoute(
  admin: ReturnType<typeof createAdminClient>,
  actorId: string,
  input: {
    intent: string;
    surface: AgentSurface;
    scene: AgentScene;
    agent: ActionCard["agent"];
    elapsed_ms: number;
    degraded: boolean;
    source: "rule" | "llm" | "fallback";
    reply_source?: AgentReplySource;
    provider?: AgentReplyProvider;
  }
) {
  try {
    const entry = buildRouteLog({
      intent: input.intent,
      surface: input.surface,
      scene: input.scene,
      agent: input.agent,
      elapsed_ms: input.elapsed_ms,
      degraded: input.degraded,
      confirmed: false,
      adopted: false,
      source: input.source,
    });
    await admin.from("audit_logs").insert({
      actor_id: actorId,
      action: "agent_route_log",
      target_type: "agent_route",
      target_id: input.agent,
      metadata: {
        ...entry,
        reply_source: input.reply_source ?? null,
        provider: input.provider ?? null,
      },
    });
  } catch {
    // 路由日志失败不影响主流程
  }
}

function pickManagementCards(cards: ActionCard[], message: string): ActionCard[] {
  if (/(逾期|催办|督办)/.test(message)) return cards.filter((card) => card.id.startsWith("overdue-")).slice(0, 4);
  if (/(静默|安静|冷场|死群)/.test(message)) return cards.filter((card) => card.id.startsWith("silent-")).slice(0, 4);
  if (/(红线|合规)/.test(message)) return cards.filter((card) => card.agent === "compliance").slice(0, 4);
  if (/(判例|核实|审核|知识)/.test(message)) return cards.filter((card) => card.agent === "knowledge").slice(0, 4);
  return cards.slice(0, 3);
}

function suggestionList(value: unknown, fallback: string[]): string[] {
  if (!Array.isArray(value)) return fallback;
  const list = value.filter((item): item is string => typeof item === "string" && item.trim().length > 0);
  return list.slice(0, 4).map((item) => item.trim().slice(0, 40));
}

/** 统一行动卡片信息流：GET /api/agent?side=resident|management */
export async function GET(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });

  const { searchParams } = new URL(request.url);
  const side = searchParams.get("side") === "management" ? "management" : "resident";
  const admin = createAdminClient();
  const [{ data: profile }, access] = await Promise.all([
    admin.from("profiles").select("role, display_name").eq("id", user.id).maybeSingle(),
    getUserCommunityAccess(admin, user.id),
  ]);

  if (side === "management" && !isManagementRole(profile?.role as string | undefined)) {
    return NextResponse.json({ error: "FORBIDDEN" }, { status: 403 });
  }
  if (side === "management" && access.needsCommunity) {
    return NextResponse.json(
      { error: "NEEDS_COMMUNITY", message: "请先选择 / 申请加入小区，通过后再使用主任台" },
      { status: 403 }
    );
  }
  if (side === "management" && access.communityId) {
    const membership = await getCommunityMembership(admin, user.id, access.communityId);
    if (membership !== "joined") {
      return NextResponse.json(
        { error: "NOT_JOINED", message: "加入申请通过后才能使用主任台", cards: [], empty: true, needs_community: true },
        { status: 403 }
      );
    }
  }

  const communityId = access.communityId ?? "";
  const communityIssues = access.communityId ? await loadCommunityIssues(admin, access.communityId) : [];
  let cards: ActionCard[] = [];
  if (side === "management") {
    if (access.communityId) {
      // 主任台读取路径优先读取/触发当天巡检；巡检失败回退现有 loadDirectorCards，页面不报错
      try {
        await getTodayPatrol(admin, access.communityId);
      } catch (reason) {
        console.error("[patrol] management cards patrol failed", reason);
      }
      try {
        cards = await loadDirectorCards(admin, access.communityId);
      } catch (reason) {
        console.error("[patrol] management cards fallback failed", reason);
        cards = [];
      }
    }
  } else if (access.communityId) {
    cards = await loadResidentCards(admin, user.id, access.communityId);
  }

  // 服务端 schema 校验后才上屏
  return NextResponse.json({
    side,
    cards: sanitizeCards(cards),
    roster: AGENT_ROSTER,
    community_id: access.communityId,
    needs_community: access.needsCommunity,
    // 空社区判定：本社区一个议题都没有；前端据此显示空社区引导而不是别人小区数据
    empty: access.needsCommunity || communityIssues.length === 0,
    generated_at: new Date().toISOString(),
  });
}

/** 统一入口：POST /api/agent { message, side?, scene?, context? } → LLM 优先 / 强意图直答 / 规则兜底 */
export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });

  let body: { message?: unknown; side?: unknown; scene?: unknown; context?: unknown; community_id?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "INVALID_JSON" }, { status: 400 });
  }
  const message = typeof body.message === "string" ? body.message.trim().slice(0, 2000) : "";
  if (!message) return NextResponse.json({ error: "EMPTY_MESSAGE" }, { status: 400 });
  const side: AgentSurface = body.side === "management" ? "management" : "resident";
  const scene = typeof body.scene === "string" ? body.scene : null;

  const admin = createAdminClient();
  const [{ data: profile }, access] = await Promise.all([
    admin.from("profiles").select("role, display_name").eq("id", user.id).maybeSingle(),
    getUserCommunityAccess(admin, user.id),
  ]);
  if (side === "management" && !isManagementRole(profile?.role as string | undefined)) {
    return NextResponse.json({ error: "FORBIDDEN" }, { status: 403 });
  }
  if (side === "management" && !access.communityId) {
    return NextResponse.json(
      { error: "NEEDS_COMMUNITY", message: "请先选择 / 申请加入小区，通过后再使用主任台" },
      { status: 403 }
    );
  }
  const communityId = access.communityId ?? "";
  const resolvedCommunityName = access.communityId
    ? await resolveCommunityName(admin, access.communityId)
    : "尚未选择小区";

  // 第七十二阶段：总管家小议先做意图路由；跨社区请求直接拒绝并写审计日志
  const rawContext = (body.context ?? {}) as Record<string, unknown>;
  const rejectCrossCommunity = async (hit: { communityId?: string | null; communityName: string; reason: string }) => {
    await admin
      .from("audit_logs")
      .insert({
        actor_id: user.id,
        action: "agent_cross_community_rejected",
        target_type: "agent_route",
        target_id: null,
        metadata: {
          community_id: access.communityId ?? null,
          current_community_name: resolvedCommunityName,
          requested_community_id: hit.communityId ?? null,
          requested_community_name: hit.communityName,
          reason: hit.reason,
          message: message.slice(0, 160),
        },
      })
      .then(
        () => undefined,
        () => undefined
      );
    return NextResponse.json(
      {
        error: "CROSS_COMMUNITY",
        message: `不能跨小区查看或操作「${hit.communityName}」，请先切换到你自己的小区（当前：${resolvedCommunityName}）。`,
        routing: {
          intent: "cross_community_rejected",
          intent_label: "跨社区拒绝",
          community_id: access.communityId ?? null,
          community_name: resolvedCommunityName,
          context: typeof rawContext.label === "string" && rawContext.label.trim() ? rawContext.label.trim() : resolvedCommunityName,
          context_kind: typeof rawContext.kind === "string" ? rawContext.kind : "community",
          surface: side,
          user: {
            id: user.id,
            display_name: (profile?.display_name as string | null | undefined) ?? "居民",
            role: (profile?.role as string | null | undefined) ?? "resident",
          },
          source: "rule",
          source_label: "规则 · 跨社区拒绝",
          degraded: false,
        },
      },
      { status: 403 }
    );
  };
  const requestedCommunity =
    (typeof body.community_id === "string" && body.community_id.trim()) ||
    (typeof rawContext.community_id === "string" && rawContext.community_id.trim()) ||
    "";
  if (requestedCommunity && requestedCommunity !== access.communityId) {
    return rejectCrossCommunity({
      communityId: requestedCommunity,
      communityName: requestedCommunity,
      reason: "explicit_community_mismatch",
    });
  }
  // 「切换小区」是官方切换流程（只打开切换面板，不读取别的小区数据），不走跨社区拒绝
  const switchIntentEarly = routeMasterIntent({ text: message, side }).intent === "switch_community";
  const crossHit = switchIntentEarly ? null : detectCrossCommunityRequest(message, access.communityId, resolvedCommunityName);
  if (crossHit) {
    return rejectCrossCommunity({
      communityId: crossHit.communityId,
      communityName: crossHit.communityName,
      reason: "text_mentions_other_community",
    });
  }

  // 第六十八阶段：T2 议小伴必须带当前上下文；标签以服务端数据为准，回复开头明确标注
  // 第七十二阶段：议题上下文跨社区 → 直接 403 拒绝（不再静默丢弃）
  let resolvedContext: CompanionContext = { key: "none", kind: "none", label: "未绑定上下文" };
  let contextIssueId: string | null = null;
  if (rawContext.kind === "issue" && typeof rawContext.id === "string" && /^[0-9a-fA-F-]{36}$/.test(rawContext.id)) {
    const allowed = await issueBelongsToCommunity(admin, rawContext.id, communityId);
    if (!allowed) {
      return rejectCrossCommunity({
        communityId: null,
        communityName: "其他小区的议题",
        reason: "context_issue_cross_community",
      });
    }
    const { data: issue } = await admin
      .from("issues")
      .select("id, title")
      .eq("id", rawContext.id)
      .maybeSingle();
    if (issue) {
      contextIssueId = rawContext.id;
      resolvedContext = {
        key: `issue:${rawContext.id}`,
        kind: "issue",
        id: rawContext.id,
        label: (issue.title as string | null) ?? "未命名议题",
      };
    }
  } else if (rawContext.kind === "community") {
    resolvedContext = {
      key: "community",
      kind: "community",
      id: "community",
      label: access.communityId ? `${resolvedCommunityName}大群` : "尚未选择小区",
    };
  } else if (rawContext.kind === "direct" && typeof rawContext.label === "string" && rawContext.label.trim()) {
    resolvedContext = { key: "direct", kind: "direct", label: `与 ${rawContext.label.trim().slice(0, 24)} 的私聊` };
  }
  const contextTag = contextPrefix(resolvedContext);

  const surfaceLabel =
    scene === "wechat_group"
      ? "社区大群 @小议"
      : side === "management"
        ? "主任台一句话输入"
        : resolvedContext.kind === "issue"
          ? "议题群问小议"
          : scene === "companion"
            ? "议小伴私聊"
            : "议见助手";
  const promptContext = await loadAgentPromptContext(admin, {
    userId: user.id,
    communityId,
    issueId: contextIssueId,
    surfaceLabel,
    profile: {
      display_name: (profile?.display_name as string | null | undefined) ?? null,
      role: (profile?.role as string | null | undefined) ?? null,
    },
  });

  // 第七十二阶段：总管家意图路由 + 跨议题个人记忆注入（只注入真实记忆，没有就不写）
  const master: MasterRoute = routeMasterIntent({
    text: message,
    side,
    hasIssueContext: Boolean(contextIssueId),
  });
  const effectiveContext: CompanionContext =
    side === "management" && resolvedContext.kind === "none"
      ? { key: "console", kind: "none", label: "主任台" }
      : resolvedContext;
  const memoryLine = access.communityId ? await loadMemoryPromptLine(admin, user.id, access.communityId) : null;
  const promptBlock = [
    promptContext.promptBlock,
    memoryLine,
    `总管家小议路由：意图=${master.label}；由对应智能体处理${master.requires_confirmation ? "；写入/发送类动作必须停在确认卡" : ""}。`,
  ]
    .filter((line): line is string => Boolean(line))
    .join("\n\n");

  const makeRouting = (input: {
    agent: string;
    scene: string;
    source: "rule" | "llm" | "fallback" | "template";
    sourceType: "template" | "ai" | "rule_fallback";
    provider?: string;
    degraded: boolean;
  }) => {
    const provider = input.provider ?? (input.sourceType === "ai" ? "platform" : "template");
    const label =
      input.sourceType === "ai"
        ? sourceLabel("ai", provider === "community" ? "community" : "platform")
        : input.sourceType === "rule_fallback"
          ? sourceLabel("rule_fallback", "rule")
          : sourceLabel("template", "template");
    return {
      intent: master.intent,
      intent_label: master.label,
      agent: input.agent,
      scene: input.scene,
      source: input.source,
      source_type: input.sourceType,
      provider,
      source_label: label,
      community_id: access.communityId ?? null,
      community_name: resolvedCommunityName,
      context: effectiveContext.label,
      context_kind: effectiveContext.kind,
      surface: side,
      user: {
        id: user.id,
        display_name: (profile?.display_name as string | null | undefined) ?? "居民",
        role: (profile?.role as string | null | undefined) ?? "resident",
      },
      requires_confirmation: master.requires_confirmation,
      degraded: input.degraded,
    };
  };

  const buildMasterResidentReply = async (): Promise<{
    agent: string;
    text: string;
    cards: ActionCard[];
    suggestions: string[];
  }> => {
    const confirmCard = (
      id: string,
      title: string,
      detail: string,
      basis: string,
      primary: ActionCard["primary"],
      confirmLabel = "确认发送"
    ): ActionCard =>
      makeActionCard({
        id,
        agent: master.agent,
        kind: "confirm",
        tone: "confirm",
        title,
        detail,
        basis,
        requires_confirmation: true,
        confirm_label: confirmLabel,
        primary,
        secondary: { label: "关闭" },
        meta: { intent: master.intent, routed_by: "xiaoyi" },
      });

    if (master.intent === "create_issue") {
      const title = extractIssueTitle(message);
      if (!title) {
        return {
          agent: master.agent,
          text: "想发起什么议题？说一句“发起议题：XXX”就行。我会先停在确认卡，不会自动创建或替你表态。",
          cards: [],
          suggestions: ["发起议题：加装电梯费用分摊", "发起议题：地面停车位轮换"],
        };
      }
      return {
        agent: master.agent,
        text: `听懂了，你想发起议题《${title}》。确认后我再为你建议题并生成议题群；不会自动替任何人加入或表态。`,
        cards: [
          confirmCard(
            `master-create-issue-${Date.now()}`,
            `发起议题《${title}》？`,
            "确认后只创建议题与议题群，不替任何居民表态；你可以随时撤回。",
            `你的原话：${message.slice(0, 80)}`,
            { label: "确认发送", action: "create_issue", payload: { source_text: message, title } }
          ),
        ],
        suggestions: ["再改一下标题", "先查相关依据"],
      };
    }
    if (master.intent === "switch_community") {
      return {
        agent: master.agent,
        text: "切换小区会改变你看到的社区、议题和履约台账。我不会自动替你切走，也不会去读取别的小区的数据；确认后打开官方的切换小区面板，按自己的小区和楼栋重新选择。",
        cards: [
          confirmCard(
            "master-switch-community",
            "打开切换小区面板？",
            "只打开官方定位/切换小区面板；不会自动退出当前小区，也不会跨社区读取任何数据。",
            "来自你的原话：切换小区",
            { label: "帮我处理", href: "/?open=location" },
            "帮我处理"
          ),
        ],
        suggestions: ["我的履约情况", "我要搬离"],
      };
    }
    if (master.intent === "move_out") {
      return {
        agent: master.agent,
        text: "搬离 / 退出小区是重要决定，我不会替你做。你可以先到个人页查看自己的数据与权利，再确认是否办理；需要的话我陪你一步步来。",
        cards: [
          confirmCard(
            "master-move-out",
            "先看看数据与权利再决定？",
            "点开后可查看退出小区、数据导出与删除入口；不会自动退出，也不会自动删除任何记录。",
            "来自你的原话：搬离 / 退出小区",
            { label: "帮我处理", href: "/me?settings=exit" },
            "帮我处理"
          ),
        ],
        suggestions: ["先看看我的数据", "我还想再想想"],
      };
    }
    if (master.intent === "silent_care") {
      return {
        agent: master.agent,
        text: "沉默者关怀只由主持人在后台看聚合数据，不点名、不公开谁没发言。你可以发一条不点名的关心；要我帮你写一句温柔的吗？",
        cards: [
          confirmCard(
            "master-silent-care",
            "去社区大群发一句不点名的关心？",
            "停在你确认后再进入大群输入；不会自动发送，也不会公开点名任何人。",
            "你提到：沉默者关怀",
            { label: "帮我处理", href: "/messages?c=community" },
            "帮我处理"
          ),
        ],
        suggestions: ["帮我写一句关心的话", "沉默者统计怎么看"],
      };
    }
    if (master.intent === "fidelity_nudge") {
      return {
        agent: master.agent,
        text: "催办会停在确认卡，不会自动在群里点名。可以这样说：「关于之前约定的事，想和你确认一下进展；如果遇到困难也可以直说，我们一起把时间再对齐。」要我帮你整理成一条给责任人的提醒吗？",
        cards: [
          confirmCard(
            "master-resident-nudge",
            "确认准备这条催办提醒？",
            "确认后只记录你的确认并整理提醒话术；不会自动发送到群里，也不会公开点名批评。",
            "来自你的原话：催办",
            { label: "确认发送", action: "acknowledge", payload: { card_id: "master-resident-nudge", kind: "nudge" } }
          ),
        ],
        suggestions: ["我的履约情况", "帮我写调解话术"],
      };
    }
    // 查依据 / 问判例 / 我的履约 / 调解话术 / 合规自查：复用既有真实数据直答
    const built = await buildResidentReply(admin, {
      userId: user.id,
      communityId,
      message,
      routeAgent: master.agent,
      routeLabel: master.label,
      scene: master.scene,
    });
    return {
      agent: built.agent ?? master.agent,
      text: built.text,
      cards: built.cards ?? [],
      suggestions: built.suggestions ?? ["查依据", "看判例", "我的履约"],
    };
  };

  /* ---------------------------- 社区大群 @小议 ---------------------------- */
  if (scene === "wechat_group") {
    if (!access.communityId) {
      return NextResponse.json(
        { error: "NEEDS_COMMUNITY", message: "请先选择 / 申请加入小区，通过后再在大群 @小议" },
        { status: 403 }
      );
    }
    const startedAt = Date.now();
    const route = routeAgent("wechat_group");

    if (isIssueCreateCommand(message)) {
      const reply = buildWechatReply(
        {
          channel: "group_bot",
          community_code: communityId,
          sender_id: user.id,
          sender_name: (profile?.display_name as string | undefined) ?? null,
          text: message,
        },
        { origin: originOf(request) }
      );
      const rawCards: ActionCard[] = [];
      if (reply.card) {
        rawCards.push(
          makeActionCard({
            id: reply.card.id,
            agent: route.agent,
            kind: reply.card.kind,
            tone: reply.card.tone,
            title: reply.card.title,
            detail: reply.card.detail,
            basis: `群内 @小议 指令：${message.slice(0, 60)}`,
            requires_confirmation: reply.card.requires_confirmation,
            confirm_label: reply.card.confirm_label,
            primary: reply.card.primary,
            secondary: reply.card.secondary,
            meta: {
              command: reply.command,
              deep_link: reply.deep_link,
              next_step: reply.next_step,
              protocol_version: reply.protocol_version,
            },
          })
        );
      }
      const cards = sanitizeCards(rawCards);
      await logRoute(admin, user.id, {
        intent: message,
        surface: side,
        scene: route.scene,
        agent: route.agent,
        elapsed_ms: Date.now() - startedAt,
        degraded: false,
        source: "rule",
        reply_source: "template",
        provider: "template",
      });
      return NextResponse.json({
        side,
        agent: route.agent,
        scene: route.scene,
        intent: master.intent,
        routing: makeRouting({
          agent: route.agent,
          scene: route.scene,
          source: "rule",
          sourceType: "template",
          degraded: false,
        }),
        context: effectiveContext,
        reply: {
          agent: route.agent,
          text: reply.reply,
          cards,
          suggestions: ["发起议题"],
          source: "template" satisfies AgentReplySource,
          provider: "template" satisfies AgentReplyProvider,
          source_label: sourceLabel("template", "template"),
          notice: null,
          retryable: false,
        },
        protocol_version: reply.protocol_version,
      });
    }

    // 自然语言强意图（查依据 / 问判例 / 调解话术 / 我的履约等）：总管家路由后由对应智能体直答
    if (master.deterministic) {
      const routedReply = await buildMasterResidentReply();
      await logRoute(admin, user.id, {
        intent: `${master.intent}:${message}`,
        surface: side,
        scene: master.scene,
        agent: master.agent,
        elapsed_ms: Date.now() - startedAt,
        degraded: false,
        source: "rule",
        reply_source: "template",
        provider: "template",
      });
      return NextResponse.json({
        side,
        agent: master.agent,
        scene: master.scene,
        intent: master.intent,
        matched: master.label,
        context: effectiveContext,
        routing: makeRouting({
          agent: master.agent,
          scene: master.scene,
          source: "rule",
          sourceType: "template",
          degraded: false,
        }),
        reply: {
          agent: master.agent,
          text: routedReply.text,
          cards: sanitizeCards(routedReply.cards),
          suggestions: routedReply.suggestions,
          source: "template" satisfies AgentReplySource,
          provider: "template" satisfies AgentReplyProvider,
          source_label: sourceLabel("template", "template"),
          notice: null,
          retryable: false,
        },
      });
    }

    // LLM 优先：自由输入不再被关键词路由提前截断
    const outcome = await chatJsonDetailed(
      GROUP_SYSTEM,
      [
        promptBlock,
        `群友这次 @小议 说：${message}`,
        "请结合当前上下文回答，只返回 JSON。",
      ].join("\n\n"),
      AbortSignal.timeout(15000),
      communityId
    );
    const aiText = typeof outcome.data?.reply === "string" ? outcome.data.reply.trim() : "";
    if (aiText) {
      const cards: ActionCard[] = [];
      await logRoute(admin, user.id, {
        intent: message,
        surface: side,
        scene: route.scene,
        agent: route.agent,
        elapsed_ms: Date.now() - startedAt,
        degraded: false,
        source: "llm",
        reply_source: "ai",
        provider: providerFromOutcome(outcome.source),
      });
      return NextResponse.json({
        side,
        agent: route.agent,
        scene: route.scene,
        intent: master.intent,
        context: effectiveContext,
        routing: makeRouting({
          agent: route.agent,
          scene: route.scene,
          source: "llm",
          sourceType: "ai",
          provider: providerFromOutcome(outcome.source),
          degraded: false,
        }),
        reply: {
          agent: route.agent,
          text: aiText.slice(0, 400),
          cards,
          suggestions: suggestionList(outcome.data?.suggestions, ["查依据", "看判例"]),
          source: "ai" satisfies AgentReplySource,
          provider: providerFromOutcome(outcome.source),
          source_label: sourceLabel("ai", providerFromOutcome(outcome.source)),
          notice: null,
          retryable: false,
        },
      });
    }

    // 模型失败 / 未配置：明确提示 + 规则版兜底 + 可重试
    const notice =
      outcome.notice ??
      failureNotice(
        { ...outcome, error: outcome.error ?? (outcome.data ? "模型未返回可用回复" : null) },
        { platformConfigured: chatConfigured() }
      );
    const fallback = buildWechatReply(
      {
        channel: "group_bot",
        community_code: communityId,
        sender_id: user.id,
        sender_name: (profile?.display_name as string | undefined) ?? null,
        text: message,
      },
      { origin: originOf(request) }
    );
    await logRoute(admin, user.id, {
      intent: message,
      surface: side,
      scene: route.scene,
      agent: route.agent,
      elapsed_ms: Date.now() - startedAt,
      degraded: true,
      source: "fallback",
      reply_source: "rule_fallback",
      provider: "rule",
    });
    return NextResponse.json({
      side,
      agent: route.agent,
      scene: route.scene,
      intent: master.intent,
      context: effectiveContext,
      routing: makeRouting({
        agent: route.agent,
        scene: route.scene,
        source: "fallback",
        sourceType: "rule_fallback",
        degraded: true,
      }),
      reply: {
        agent: route.agent,
        text: `${fallbackPrefix(notice)}\n${fallback.reply}`,
        cards: [],
        suggestions: ["再试一次", "查依据", "看判例"],
        source: "rule_fallback" satisfies AgentReplySource,
        provider: "rule" satisfies AgentReplyProvider,
        source_label: sourceLabel("rule_fallback", "rule"),
        notice,
        retryable: true,
      },
      protocol_version: fallback.protocol_version,
    });
  }

  /* ---------------------------- 主任台一句话输入 ---------------------------- */
  if (side === "management") {
    const startedAt = Date.now();
    const communityIssues = await loadCommunityIssues(admin, communityId);
    const communityEmpty = communityIssues.length === 0;
    const cards = await loadDirectorCards(admin, communityId);
    // 总管家先路由到对应智能体/场景；模型仍负责组织回复，但路由结果透明可追溯
    const baseManagementRoute = routeByText(message, "management");
    const managementSceneRoute = routeAgent(master.scene);
    const routedManagement: TextRoute = master.deterministic
      ? {
          ...baseManagementRoute,
          ...managementSceneRoute,
          agent: master.agent,
          scene: master.scene,
          matched: master.label,
        }
      : baseManagementRoute;

    // 切换小区：总管家确定性模板，只打开官方切换面板，不读取别的小区数据
    if (master.intent === "switch_community") {
      const routedReply = await buildMasterResidentReply();
      await logRoute(admin, user.id, {
        intent: `${master.intent}:${message}`,
        surface: "management",
        scene: master.scene,
        agent: master.agent,
        elapsed_ms: Date.now() - startedAt,
        degraded: false,
        source: "rule",
        reply_source: "template",
        provider: "template",
      });
      return NextResponse.json({
        side,
        agent: master.agent,
        scene: master.scene,
        matched: master.label,
        intent: master.intent,
        context: effectiveContext,
        routing: makeRouting({
          agent: master.agent,
          scene: master.scene,
          source: "rule",
          sourceType: "template",
          degraded: false,
        }),
        empty: false,
        reply: {
          agent: master.agent,
          text: routedReply.text,
          cards: sanitizeCards(routedReply.cards),
          suggestions: routedReply.suggestions,
          source: "template" satisfies AgentReplySource,
          provider: "template" satisfies AgentReplyProvider,
          source_label: sourceLabel("template", "template"),
          notice: null,
          retryable: false,
        },
      });
    }

    // 空社区：主任台只显示空社区引导，不调用模型也不显示别的小区行动卡
    if (communityEmpty) {
      const route = master.deterministic ? managementSceneRoute : routeAgent("console_triage");
      await logRoute(admin, user.id, {
        intent: message,
        surface: "management",
        scene: route.scene,
        agent: route.agent,
        elapsed_ms: Date.now() - startedAt,
        degraded: false,
        source: "rule",
        reply_source: "template",
        provider: "template",
      });
      return NextResponse.json({
        side,
        agent: route.agent,
        scene: route.scene,
        matched: master.deterministic ? master.label : null,
        intent: master.intent,
        context: effectiveContext,
        routing: makeRouting({
          agent: route.agent,
          scene: route.scene,
          source: "rule",
          sourceType: "template",
          degraded: false,
        }),
        empty: true,
        reply: {
          agent: route.agent,
          text: "本小区还没有数据，先建立社区信息 / 发起第一个议题。",
          cards: [],
          suggestions: ["去建立社区信息", "去发起第一个议题"],
          source: "template" satisfies AgentReplySource,
          provider: "template" satisfies AgentReplyProvider,
          source_label: sourceLabel("template", "template"),
          notice: null,
          retryable: false,
        },
      });
    }

    const cardsSummary = cards
      .slice(0, 8)
      .map((card, index) => `${index + 1}. ${card.title}${card.basis ? `（${card.basis}）` : ""}`)
      .join("\n");
    const outcome = await chatJsonDetailed(
      MANAGEMENT_SYSTEM,
      [
        promptBlock,
        cardsSummary ? `今日行动卡摘要（真实数据）：\n${cardsSummary}` : "今日行动卡摘要：暂无",
        `主任这次说：${message}`,
        "请结合上下文回答，只返回 JSON。",
      ].join("\n\n"),
      AbortSignal.timeout(15000),
      communityId
    );
    const aiText = typeof outcome.data?.reply === "string" ? outcome.data.reply.trim() : "";
    if (aiText) {
      const replyCards = pickManagementCards(cards, message);
      await logRoute(admin, user.id, {
        intent: message,
        surface: "management",
        scene: routedManagement.scene,
        agent: routedManagement.agent,
        elapsed_ms: Date.now() - startedAt,
        degraded: false,
        source: "llm",
        reply_source: "ai",
        provider: providerFromOutcome(outcome.source),
      });
      return NextResponse.json({
        side,
        agent: routedManagement.agent,
        scene: routedManagement.scene,
        matched: routedManagement.matched,
        intent: master.intent,
        context: effectiveContext,
        routing: makeRouting({
          agent: routedManagement.agent,
          scene: routedManagement.scene,
          source: "llm",
          sourceType: "ai",
          provider: providerFromOutcome(outcome.source),
          degraded: false,
        }),
        empty: false,
        reply: {
          agent: routedManagement.agent,
          text: aiText,
          cards: sanitizeCards(replyCards),
          suggestions: suggestionList(outcome.data?.suggestions, [
            "今天有什么要处理的？",
            "哪些议题静默了？",
            "有逾期履约吗？",
          ]),
          source: "ai" satisfies AgentReplySource,
          provider: providerFromOutcome(outcome.source),
          source_label: sourceLabel("ai", providerFromOutcome(outcome.source)),
          notice: null,
          retryable: false,
        },
      });
    }

    // 模型失败 / 未配置：明确告诉主任“当前是规则版”，并提供重试
    const notice =
      outcome.notice ??
      failureNotice(
        { ...outcome, error: outcome.error ?? (outcome.data ? "模型未返回可用回复" : null) },
        { platformConfigured: chatConfigured() }
      );
    const routed: RoutingResult = { route: routedManagement, source: "fallback", degraded: true };
    const fallbackReply = await buildManagementReply(cards, {
      message,
      routeAgent: routed.route.agent,
      scene: routed.route.scene,
    });
    await logRoute(admin, user.id, {
      intent: message,
      surface: "management",
      scene: routed.route.scene,
      agent: routed.route.agent,
      elapsed_ms: Date.now() - startedAt,
      degraded: true,
      source: "fallback",
      reply_source: "rule_fallback",
      provider: "rule",
    });
    return NextResponse.json({
      side,
      agent: routed.route.agent,
      scene: routed.route.scene,
      matched: routed.route.matched,
      intent: master.intent,
      context: effectiveContext,
      routing: makeRouting({
        agent: routed.route.agent,
        scene: routed.route.scene,
        source: "fallback",
        sourceType: "rule_fallback",
        degraded: true,
      }),
      empty: false,
      reply: {
        ...fallbackReply,
        text: `${fallbackPrefix(notice)}\n${fallbackReply.text}`,
        cards: sanitizeCards(fallbackReply.cards),
        source: "rule_fallback" satisfies AgentReplySource,
        provider: "rule" satisfies AgentReplyProvider,
        source_label: sourceLabel("rule_fallback", "rule"),
        notice,
        retryable: true,
      },
    });
  }

  /* ---------------------------- 居民端：议小伴 / 议题群 / 助手 ---------------------------- */
  const startedAt = Date.now();
  const residentDefaultAgent: ResidentAgent =
    resolvedContext.kind === "issue" ? "xiaoyi" : scene === "companion" ? "companion" : "companion";

  // 1) 总管家小议统一意图路由：查依据 / 问判例 / 我的履约 / 搬离 / 发起议题 / 催办 / 调解话术 / 沉默者关怀 / 合规红线
  if (master.deterministic) {
    const routedReply = await buildMasterResidentReply();
    await logRoute(admin, user.id, {
      intent: `${master.intent}:${message}`,
      surface: "resident",
      scene: master.scene,
      agent: master.agent,
      elapsed_ms: Date.now() - startedAt,
      degraded: false,
      source: "rule",
      reply_source: "template",
      provider: "template",
    });
    return NextResponse.json({
      side,
      agent: master.agent,
      scene: master.scene,
      matched: master.label,
      intent: master.intent,
      routing: makeRouting({
        agent: master.agent,
        scene: master.scene,
        source: "rule",
        sourceType: "template",
        degraded: false,
      }),
      context: effectiveContext,
      reply: {
        agent: master.agent,
        text: `${contextTag}\n${routedReply.text}`,
        cards: sanitizeCards(routedReply.cards),
        suggestions: routedReply.suggestions,
        source: "template" satisfies AgentReplySource,
        provider: "template" satisfies AgentReplyProvider,
        source_label: sourceLabel("template", "template"),
        notice: null,
        retryable: false,
      },
    });
  }

  // 1b) 其余明确强意图（保留原有确定性数据直答）
  const strong = strongRoute(message);
  if (strong) {
    const reply = await buildResidentReply(admin, {
      userId: user.id,
      communityId,
      message,
      routeAgent: strong.agent,
      routeLabel: strong.matched,
      scene: strong.scene,
    });
    await logRoute(admin, user.id, {
      intent: message,
      surface: "resident",
      scene: strong.scene,
      agent: strong.agent,
      elapsed_ms: Date.now() - startedAt,
      degraded: false,
      source: "rule",
      reply_source: "template",
      provider: "template",
    });
    return NextResponse.json({
      side,
      agent: strong.agent,
      scene: strong.scene,
      matched: strong.matched,
      intent: master.intent,
      routing: makeRouting({
        agent: strong.agent,
        scene: strong.scene,
        source: "rule",
        sourceType: "template",
        degraded: false,
      }),
      context: resolvedContext,
      reply: {
        ...reply,
        text: `${contextTag}\n${reply.text}`,
        cards: sanitizeCards(reply.cards),
        source: "template" satisfies AgentReplySource,
        provider: "template" satisfies AgentReplyProvider,
        source_label: sourceLabel("template", "template"),
        notice: null,
        retryable: false,
      },
    });
  }

  // 2) 其余自由输入：一律把原文 + 当前上下文交给 LLM（不再被关键词路由提前截断）
  const outcome = await chatJsonDetailed(
    RESIDENT_SYSTEM,
    [
      promptBlock,
      `当前对话上下文：${resolvedContext.label}`,
      `用户这次说：${message}`,
      "请结合上下文回答，只返回 JSON。",
    ].join("\n\n"),
    AbortSignal.timeout(15000),
    communityId
  );
  const aiText = typeof outcome.data?.reply === "string" ? outcome.data.reply.trim() : "";
  if (aiText) {
    const returnedAgent = typeof outcome.data?.agent === "string" ? outcome.data.agent : "";
    const agent: ResidentAgent = (RESIDENT_AGENTS as readonly string[]).includes(returnedAgent)
      ? (returnedAgent as ResidentAgent)
      : residentDefaultAgent;
    const aiScene: AgentScene =
      agent === "knowledge" ? "kb_query" : agent === "fidelity" ? "fidelity_check" : agent === "compliance" ? "compliance_check" : agent === "xiaoyi" ? "group_hosting" : "personal_whisper";
    const provider = providerFromOutcome(outcome.source);
    await logRoute(admin, user.id, {
      intent: message,
      surface: "resident",
      scene: aiScene,
      agent,
      elapsed_ms: Date.now() - startedAt,
      degraded: false,
      source: "llm",
      reply_source: "ai",
      provider,
    });
    return NextResponse.json({
      side,
      agent,
      scene: aiScene,
      matched: null,
      intent: master.intent,
      routing: makeRouting({
        agent,
        scene: aiScene,
        source: "llm",
        sourceType: "ai",
        provider,
        degraded: false,
      }),
      context: effectiveContext,
      reply: {
        agent,
        text: `${contextTag}\n${aiText}`,
        cards: [],
        suggestions: suggestionList(outcome.data?.suggestions, ["查依据", "看判例", "我的履约"]),
        source: "ai" satisfies AgentReplySource,
        provider,
        source_label: sourceLabel("ai", provider),
        notice: null,
        retryable: false,
      },
    });
  }

  // 3) 模型失败 / 超时 / 未配置：绝不静默“已读乱回”，明确标注规则版兜底 + 可重试
  const notice =
    outcome.notice ??
    failureNotice(
      { ...outcome, error: outcome.error ?? (outcome.data ? "模型未返回可用回复" : null) },
      { platformConfigured: chatConfigured() }
    );
  const fallbackRoute = routeByText(message, "resident");
  const fallbackReply = await buildResidentReply(admin, {
    userId: user.id,
    communityId,
    message,
    routeAgent: fallbackRoute.agent,
    routeLabel: fallbackRoute.matched,
    scene: fallbackRoute.scene,
  });
  await logRoute(admin, user.id, {
    intent: message,
    surface: "resident",
    scene: fallbackRoute.scene,
    agent: fallbackRoute.agent,
    elapsed_ms: Date.now() - startedAt,
    degraded: true,
    source: "fallback",
    reply_source: "rule_fallback",
    provider: "rule",
  });
  return NextResponse.json({
    side,
    agent: fallbackRoute.agent,
    scene: fallbackRoute.scene,
    matched: fallbackRoute.matched,
    intent: master.intent,
    routing: makeRouting({
      agent: fallbackRoute.agent,
      scene: fallbackRoute.scene,
      source: "fallback",
      sourceType: "rule_fallback",
      degraded: true,
    }),
    context: effectiveContext,
    reply: {
      ...fallbackReply,
      text: `${contextTag}\n${fallbackPrefix(notice)}\n${fallbackReply.text}`,
      cards: sanitizeCards(fallbackReply.cards),
      source: "rule_fallback" satisfies AgentReplySource,
      provider: "rule" satisfies AgentReplyProvider,
      source_label: sourceLabel("rule_fallback", "rule"),
      notice,
      retryable: true,
    },
  });
}
