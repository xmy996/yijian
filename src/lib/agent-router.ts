/**
 * 第六十三阶段：多智能体路由器（纯函数，零运行时依赖，可单测）。
 *
 * 范式切换后的核心：前台不再堆功能入口，所有能力由六个单一职责的智能体承接：
 * - xiaoyi     公共主持人（议见厅、群聊里的台阶与提醒）
 * - companion  私人议小伴（私下递话术、模板、陪伴）
 * - director   管理主任智能体（今日行动卡、统筹）
 * - knowledge  知识判例智能体（规范/案例/程序/判例）
 * - compliance 合规证据智能体（红线、程序、留痕、合规报告）
 * - fidelity   履约执行智能体（承诺台账、逾期督办、催办话术）
 *
 * 所有智能体输出统一行动卡片（ActionCard）；需要人类确认的动作必须停在确认卡，
 * 智能体永远不替用户发布、表态或宣布共识。
 */

export type AgentId = "xiaoyi" | "companion" | "director" | "knowledge" | "compliance" | "fidelity";

export type AgentScene =
  | "group_hosting"
  | "issue_framing"
  | "position_draft"
  | "consensus_draft"
  | "personal_whisper"
  | "personal_template"
  | "console_triage"
  | "console_overdue"
  | "console_silent"
  | "console_redline"
  | "console_verify"
  | "kb_query"
  | "precedent_lookup"
  | "compliance_check"
  | "fidelity_check"
  | "wechat_group";

export interface AgentProfile {
  id: AgentId;
  name: string;
  emoji: string;
  title: string;
  mission: string;
  capabilities: string[];
  forbidden: string[];
}

/** 六个智能体的职责与禁止能力：避免能力过载，禁止越权替人做决定 */
export const AGENT_PROFILES: Record<AgentId, AgentProfile> = {
  xiaoyi: {
    id: "xiaoyi",
    name: "小议",
    emoji: "🫧",
    title: "公共主持人智能体",
    mission: "在议见厅和群聊里维持议事秩序：破除僵局、主动给台阶、提醒偏题，但不替任何人表态。",
    capabilities: ["分歧拆解", "破冰与台阶", "阶段主持", "会议总结"],
    forbidden: ["替用户投票", "评价谁对谁错", "自行宣布共识"],
  },
  companion: {
    id: "companion",
    name: "议小伴",
    emoji: "🌱",
    title: "私人陪伴智能体",
    mission: "只对用户一个人说话：在用户犹豫、被怼、不知道怎么开口时，私下递话术和模板。",
    capabilities: ["私下话术", "表达模板", "情绪接住", "立场梳理"],
    forbidden: ["把私聊内容公开", "替用户发布立场", "替用户降低底线"],
  },
  director: {
    id: "director",
    name: "主任智能体",
    emoji: "🧭",
    title: "管理主任智能体",
    mission: "每天早上把社区里需要人管的事整理成今日行动卡片：静默、待确认、待核实、统筹。",
    capabilities: ["今日行动卡", "静默巡检", "议题统筹", "治理战报"],
    forbidden: ["绕过人工直接处置", "公开点名批评居民", "编造统计数据"],
  },
  knowledge: {
    id: "knowledge",
    name: "知识判例智能体",
    emoji: "📚",
    title: "知识判例智能体",
    mission: "负责规范层、案例层、程序层与本小区判例的召回，每条依据必须带可溯源引用。",
    capabilities: ["政策检索", "判例召回", "案例复刻", "程序规则"],
    forbidden: ["无溯源时编造依据", "把未核实判例当正式判例引用"],
  },
  compliance: {
    id: "compliance",
    name: "合规证据智能体",
    emoji: "🛡️",
    title: "合规证据智能体",
    mission: "盯住程序红线、双过半、比价、证据链与合规报告，只提示风险，不替代正式审查。",
    capabilities: ["红线扫描", "程序校验", "证据指纹", "合规报告"],
    forbidden: ["判定方案合法有效", "替居民签字确认", "删除审计记录"],
  },
  fidelity: {
    id: "fidelity",
    name: "履约执行智能体",
    emoji: "🤝",
    title: "履约执行智能体",
    mission: "把谈拢卡和任务变成承诺台账，统计兑现率，逾期时生成温和的催办话术。",
    capabilities: ["承诺台账", "兑现率", "逾期提醒", "催办话术"],
    forbidden: ["做惩罚性评分", "公开羞辱逾期者", "自动判定违约"],
  },
};

export const AGENT_ORDER: AgentId[] = ["xiaoyi", "companion", "director", "knowledge", "compliance", "fidelity"];

export const AGENT_ROSTER: AgentProfile[] = AGENT_ORDER.map((id) => AGENT_PROFILES[id]);

export interface AgentRoute {
  agent: AgentId;
  scene: AgentScene;
  tools: string[];
  requires_confirmation: boolean;
  reason: string;
}

const SCENE_ROUTES: Record<AgentScene, Omit<AgentRoute, "scene">> = {
  group_hosting: {
    agent: "xiaoyi",
    tools: ["room_messages", "behavior_intel", "stage_machine", "host_messages"],
    requires_confirmation: true,
    reason: "群聊/议见厅里的台阶、提醒、破冰，必须由主持人确认后再发出。",
  },
  issue_framing: {
    agent: "xiaoyi",
    tools: ["issues", "divergence_maps", "stage_machine", "knowledge_search"],
    requires_confirmation: true,
    reason: "分歧地图是草稿，需发起人/主持人确认后写入。",
  },
  position_draft: {
    agent: "companion",
    tools: ["position_cards", "position_validator", "companion_advisor"],
    requires_confirmation: true,
    reason: "立场卡必须由用户确认后才发布，AI 不代填、不代发。",
  },
  consensus_draft: {
    agent: "xiaoyi",
    tools: ["consensus_cards", "minority_protection", "tasks"],
    requires_confirmation: true,
    reason: "谈拢卡必须相关方逐项确认后才生效，AI 不宣布共识。",
  },
  personal_whisper: {
    agent: "companion",
    tools: ["companion_advisor", "behavior_intel", "templates"],
    requires_confirmation: true,
    reason: "私下话术仅供用户选用，不会自动发送到群里。",
  },
  personal_template: {
    agent: "companion",
    tools: ["templates", "position_validator", "companion_advisor"],
    requires_confirmation: true,
    reason: "模板是给用户改写的骨架，必须用户自己确认后发出。",
  },
  console_triage: {
    agent: "director",
    tools: ["issues", "room_messages", "consensus_cards", "kb_entries", "care_radar"],
    requires_confirmation: true,
    reason: "任何处置动作（催办、通知）都停在确认卡，由主任确认执行。",
  },
  console_overdue: {
    agent: "fidelity",
    tools: ["tasks", "fidelity_ledger", "audit_logs", "nudge_draft"],
    requires_confirmation: true,
    reason: "逾期催办话术由智能体起草，必须经主任确认后再发送。",
  },
  console_silent: {
    agent: "director",
    tools: ["issues", "room_messages", "issue_lifecycle", "nudge"],
    requires_confirmation: true,
    reason: "静默议题的温和提醒需主任确认后以“小议”身份发出。",
  },
  console_redline: {
    agent: "compliance",
    tools: ["compliance_redline", "compliance_trace", "precedents", "audit_logs"],
    requires_confirmation: true,
    reason: "红线提示只是风险预警，不能替代住建/司法部门正式审查。",
  },
  console_verify: {
    agent: "knowledge",
    tools: ["kb_entries", "precedents", "verify_queue"],
    requires_confirmation: true,
    reason: "知识条目与判例必须经人工核实后才算正式依据。",
  },
  kb_query: {
    agent: "knowledge",
    tools: ["kb_entries", "match_kb_entries", "kb_citations"],
    requires_confirmation: false,
    reason: "只读检索：每条结果必须带来源与层级，无结果时明确说“建议人工核实”。",
  },
  precedent_lookup: {
    agent: "knowledge",
    tools: ["precedents", "practices", "kb_entries"],
    requires_confirmation: false,
    reason: "只读召回本小区已核实判例与全国优秀案例。",
  },
  compliance_check: {
    agent: "compliance",
    tools: ["compliance_redline", "compliance_trace", "audit_logs"],
    requires_confirmation: false,
    reason: "只读扫描与证据核对，不替人做决定。",
  },
  fidelity_check: {
    agent: "fidelity",
    tools: ["tasks", "consensus_cards", "fidelity_ledger"],
    requires_confirmation: false,
    reason: "只读统计兑现率与承诺台账，不做惩罚性评分。",
  },
  wechat_group: {
    agent: "xiaoyi",
    tools: ["wechat_bridge", "issues", "divergence_maps", "position_cards", "consensus_cards"],
    requires_confirmation: true,
    reason: "微信群/小程序/企微侧边栏唤起后，任何写入议见的动作都停在确认卡。",
  },
};

export function routeAgent(scene: AgentScene): AgentRoute {
  const route = SCENE_ROUTES[scene];
  return { ...route, scene };
}

export type AgentSurface = "resident" | "management";

const RESIDENT_RULES: Array<{ pattern: RegExp; scene: AgentScene; label: string }> = [
  { pattern: /(判例|案例|别人|相似|全国|复刻)/, scene: "precedent_lookup", label: "案例/判例" },
  { pattern: /(查依据|依据|政策|法规|规定|条例|合法|规范|程序层|能不能做|什么规定|维修基金|维修资金|专项维修|能不能用)/, scene: "kb_query", label: "查依据" },
  { pattern: /(履约|承诺|兑现|台账|逾期|我答应|任务进度|我的任务)/, scene: "fidelity_check", label: "履约" },
  { pattern: /(合规|红线|双过半|表决|纪要|留痕|审计|证据)/, scene: "compliance_check", label: "合规" },
  { pattern: /(怎么写|怎么开口|话术|不知道|帮我组织|帮我写|被怼|委屈|不敢说|犹豫|模板)/, scene: "personal_template", label: "话术模板" },
  { pattern: /(别吵|台阶|火药味|情绪|重复|偏题|冷场|没人说话|劝一下)/, scene: "group_hosting", label: "主持介入" },
];

const MANAGEMENT_RULES: Array<{ pattern: RegExp; scene: AgentScene; label: string }> = [
  { pattern: /(逾期|督办|催办|没完成|拖了|兑现)/, scene: "console_overdue", label: "逾期督办" },
  { pattern: /(静默|休眠|冷场|没人说话|死群|沉默|归档)/, scene: "console_silent", label: "静默巡检" },
  { pattern: /(红线|合规|违规|双过半|程序|风险|比价)/, scene: "console_redline", label: "红线合规" },
  { pattern: /(待核实|待审|审核|判例|知识|复盘|核实)/, scene: "console_verify", label: "待核实" },
];

export interface TextRoute extends AgentRoute {
  matched: string | null;
}

/** 确定性文本路由：同样的输入永远路由到同一个智能体（不依赖模型判断） */
export function routeByText(text: string, surface: AgentSurface = "resident"): TextRoute {
  const value = (text ?? "").trim();
  const rules = surface === "management" ? MANAGEMENT_RULES : RESIDENT_RULES;
  for (const rule of rules) {
    if (rule.pattern.test(value)) {
      return { ...routeAgent(rule.scene), matched: rule.label };
    }
  }
  if (surface === "management") return { ...routeAgent("console_triage"), matched: null };
  return { ...routeAgent("personal_whisper"), matched: null };
}

export type ActionCardTone = "urgent" | "review" | "calm" | "info" | "action" | "confirm";

export type ActionCardKind =
  | "nudge"
  | "confirm"
  | "review"
  | "kb_answer"
  | "precedent"
  | "compliance"
  | "fidelity"
  | "whisper"
  | "template"
  | "stepdown"
  | "restart"
  | "export"
  | "wechat_handoff"
  | "status";

export interface ActionCardAction {
  label: string;
  /** 跳转到站内页面 */
  href?: string;
  /** 确认类动作的机器可读标识，由 /api/agent/action 处理 */
  action?: string;
  payload?: Record<string, unknown>;
}

export interface ActionCardEvidence {
  label: string;
  source_ref?: string;
  layer?: "normative" | "case" | "procedural";
}

export interface ActionCard {
  id: string;
  agent: AgentId;
  kind: ActionCardKind;
  tone: ActionCardTone;
  title: string;
  detail: string;
  /** 第六十四阶段：触发依据（哪条逾期 / 静默 / 红线 / 待核实 / 状态），必须可追溯 */
  basis?: string;
  /** 需要人类确认的动作必须为 true，且必须停在确认卡 */
  requires_confirmation: boolean;
  confirm_label?: string;
  primary?: ActionCardAction;
  secondary?: ActionCardAction;
  evidence?: ActionCardEvidence[];
  meta?: Record<string, unknown>;
}

/** 这些类型的卡片涉及对外写入 / 发布 / 处置，必须经人类确认 */
export const CONFIRM_REQUIRED_KINDS: ActionCardKind[] = [
  "nudge",
  "confirm",
  "restart",
  "export",
  "compliance",
  "wechat_handoff",
];

export function requiresHumanConfirm(kind: ActionCardKind): boolean {
  return CONFIRM_REQUIRED_KINDS.includes(kind);
}

export interface ActionCardInput extends Omit<ActionCard, "requires_confirmation" | "confirm_label"> {
  requires_confirmation?: boolean;
  confirm_label?: string;
}

/** 统一构造行动卡片：默认按 kind 强制要求确认，缺省确认文案为「确认发送」 */
export function makeActionCard(input: ActionCardInput): ActionCard {
  const requires = input.requires_confirmation ?? requiresHumanConfirm(input.kind);
  return {
    ...input,
    requires_confirmation: requires,
    confirm_label: requires ? input.confirm_label ?? "确认发送" : undefined,
  };
}

const TONE_WEIGHT: Record<ActionCardTone, number> = {
  urgent: 0,
  confirm: 1,
  review: 2,
  action: 3,
  info: 4,
  calm: 5,
};

/** 按紧急程度排序并去重（同 id 只保留首个） */
export function sortActionCards(cards: ActionCard[]): ActionCard[] {
  const seen = new Set<string>();
  const unique: ActionCard[] = [];
  for (const card of cards) {
    if (seen.has(card.id)) continue;
    seen.add(card.id);
    unique.push(card);
  }
  return unique
    .slice()
    .sort((a, b) => TONE_WEIGHT[a.tone] - TONE_WEIGHT[b.tone] || (a.requires_confirmation === b.requires_confirmation ? 0 : a.requires_confirmation ? -1 : 1));
}

/** 只保留某个智能体名下的卡片（用于对话回复聚焦） */
export function cardsForAgent(cards: ActionCard[], agent: AgentId): ActionCard[] {
  return cards.filter((card) => card.agent === agent);
}

/* ------------------------------------------------------------------ */
/* 第六十四阶段：ActionCard schema 校验 + 打扰预算 + 路由日志             */
/* ------------------------------------------------------------------ */

const ACTION_CARD_KINDS: ActionCardKind[] = [
  "nudge",
  "confirm",
  "review",
  "kb_answer",
  "precedent",
  "compliance",
  "fidelity",
  "whisper",
  "template",
  "stepdown",
  "restart",
  "export",
  "wechat_handoff",
  "status",
];

const ACTION_CARD_TONES: ActionCardTone[] = ["urgent", "review", "calm", "info", "action", "confirm"];

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function isValidAction(value: unknown): boolean {
  if (!isPlainObject(value)) return false;
  const label = value.label;
  if (typeof label !== "string" || !label.trim()) return false;
  if (value.href !== undefined && typeof value.href !== "string") return false;
  if (value.action !== undefined && typeof value.action !== "string") return false;
  if (value.payload !== undefined && !isPlainObject(value.payload)) return false;
  return true;
}

/**
 * 服务端 schema 校验：智能体输出统一 ActionCard，未通过校验的卡片不得上屏。
 * 写入类 kind 若被标成 requires_confirmation=false，也会被判定为不合法。
 */
export function validateActionCard(raw: unknown): raw is ActionCard {
  if (!isPlainObject(raw)) return false;
  if (typeof raw.id !== "string" || !raw.id.trim()) return false;
  if (!AGENT_ORDER.includes(raw.agent as AgentId)) return false;
  if (!ACTION_CARD_KINDS.includes(raw.kind as ActionCardKind)) return false;
  if (!ACTION_CARD_TONES.includes(raw.tone as ActionCardTone)) return false;
  if (typeof raw.title !== "string" || !raw.title.trim()) return false;
  if (typeof raw.detail !== "string") return false;
  if (raw.basis !== undefined && typeof raw.basis !== "string") return false;
  if (typeof raw.requires_confirmation !== "boolean") return false;
  if (requiresHumanConfirm(raw.kind as ActionCardKind) && raw.requires_confirmation !== true) return false;
  if (raw.confirm_label !== undefined && typeof raw.confirm_label !== "string") return false;
  if (raw.primary !== undefined && !isValidAction(raw.primary)) return false;
  if (raw.secondary !== undefined && !isValidAction(raw.secondary)) return false;
  if (raw.evidence !== undefined) {
    if (!Array.isArray(raw.evidence)) return false;
    for (const item of raw.evidence) {
      if (!isPlainObject(item)) return false;
      if (typeof item.label !== "string") return false;
      if (item.source_ref !== undefined && typeof item.source_ref !== "string") return false;
      if (item.layer !== undefined && !["normative", "case", "procedural"].includes(item.layer as string)) return false;
    }
  }
  if (raw.meta !== undefined && !isPlainObject(raw.meta)) return false;
  return true;
}

/** 过滤掉不合法的卡片，保证只有通过 schema 校验的卡片才会上屏 */
export function sanitizeCards(raw: unknown): ActionCard[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((item): item is ActionCard => validateActionCard(item));
}

/**
 * 打扰预算：主动介入只给一张“下一步卡”，一次不甩多个面板。
 * 输入按紧急程度排序后的卡片，最多返回优先级最高的一张。
 */
export function pickNextStepCard(cards: ActionCard[]): ActionCard | null {
  const sorted = sortActionCards(sanitizeCards(cards));
  return sorted[0] ?? null;
}

export interface RouteLogInput {
  intent: string;
  surface: AgentSurface;
  scene: AgentScene;
  agent: AgentId;
  elapsed_ms: number;
  degraded: boolean;
  confirmed?: boolean;
  adopted?: boolean;
  source?: "rule" | "llm" | "fallback";
}

export interface RouteLogEntry {
  intent: string;
  surface: AgentSurface;
  scene: AgentScene;
  agent: AgentId;
  elapsed_ms: number;
  degraded: boolean;
  confirmed: boolean;
  adopted: boolean;
  source: "rule" | "llm" | "fallback";
}

/** 路由日志：意图、选中智能体、耗时、是否降级、是否人工确认、是否采纳 */
export function buildRouteLog(input: RouteLogInput): RouteLogEntry {
  return {
    intent: input.intent.replace(/\s+/g, " ").trim().slice(0, 120),
    surface: input.surface,
    scene: input.scene,
    agent: input.agent,
    elapsed_ms: Math.max(0, Math.round(input.elapsed_ms)),
    degraded: Boolean(input.degraded),
    confirmed: Boolean(input.confirmed),
    adopted: Boolean(input.adopted),
    source: input.source ?? "rule",
  };
}

export const ACTION_CARD_TONE_STYLE: Record<ActionCardTone, { box: string; chip: string; dot: string }> = {
  urgent: { box: "border-rose-200 bg-rose-50/70", chip: "bg-rose-100 text-rose-800", dot: "bg-rose-500" },
  confirm: { box: "border-amber-200 bg-amber-50/70", chip: "bg-amber-100 text-amber-800", dot: "bg-amber-500" },
  review: { box: "border-orange-200 bg-orange-50/60", chip: "bg-orange-100 text-orange-800", dot: "bg-orange-500" },
  action: { box: "border-teal-200 bg-teal-50/60", chip: "bg-teal-100 text-teal-800", dot: "bg-teal-500" },
  info: { box: "border-sky-200 bg-sky-50/50", chip: "bg-sky-100 text-sky-800", dot: "bg-sky-500" },
  calm: { box: "border-stone-200 bg-white", chip: "bg-stone-100 text-stone-600", dot: "bg-stone-400" },
};
