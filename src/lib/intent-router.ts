/**
 * 第七十二阶段：总管家小议的统一意图路由（纯函数，零运行时依赖，可单测）。
 * 所有输入框先经过这里识别“用户想做什么”，再调用对应既有智能体；
 * 用户不需要自己选择智能体。
 */
import type { AgentId, AgentScene, AgentSurface } from "@/lib/agent-router";
import { COMMUNITIES } from "./community.ts";

export type MasterIntent =
  | "move_out"
  | "create_issue"
  | "kb_query"
  | "precedent_lookup"
  | "fidelity_nudge"
  | "fidelity_check"
  | "mediation_script"
  | "silent_care"
  | "compliance_check"
  | "switch_community"
  | "personal_whisper";

export interface MasterRoute {
  intent: MasterIntent;
  label: string;
  agent: AgentId;
  scene: AgentScene;
  requires_confirmation: boolean;
  /** 强意图由确定性模板/数据直答；其余自由输入交给模型并带上下文 */
  deterministic: boolean;
}

const INTENT_LABELS: Record<MasterIntent, string> = {
  move_out: "搬离 / 退出小区",
  create_issue: "发起议题",
  kb_query: "查依据",
  precedent_lookup: "问判例",
  fidelity_nudge: "催办",
  fidelity_check: "我的履约",
  mediation_script: "调解话术",
  silent_care: "沉默者关怀",
  compliance_check: "合规红线",
  switch_community: "切换小区",
  personal_whisper: "议小伴私聊",
};

function clean(text: string): string {
  return (text ?? "").replace(/\s+/g, " ").trim();
}

/** 匹配顺序从“明确动作”到“泛化聊天”，避免「调解话术」被当成普通话术。 */
export function detectMasterIntent(rawText: string): MasterIntent {
  const text = clean(rawText);
  if (!text) return "personal_whisper";
  if (/(搬离|搬走|搬出|迁出|退出小区|退小区|离开小区|要退群|搬去别的小区)/.test(text)) return "move_out";
  if (
    /(切换小区|切换社区|换小区|换社区|改小区|换个小区|换一个小区|切换.{0,12}(?:小区|社区)|切到.{0,12}(?:小区|社区)|换到.{0,12}(?:小区|社区)|回到.{0,12}(?:小区|社区))/.test(
      text
    )
  ) {
    return "switch_community";
  }
  if (
    /(?:发起|新建|创建|建个|建一个|开个|开一个|提个|提一个|发成|发个)[^。！？]{0,8}议题/.test(text) ||
    /(?:发起议题|新建议题|建议题群|发起一个议题)/.test(text)
  ) {
    return "create_issue";
  }
  if (/(合规|红线|双过半|比价|留痕|证据链|程序违规|程序自查)/.test(text)) return "compliance_check";
  if (
    /(沉默者|沉默.{0,4}(关怀|关心|照顾)|关怀.{0,4}沉默|长期未发声|很久没说话.{0,4}(关心|关怀|看看))/.test(text)
  ) {
    return "silent_care";
  }
  if (/(催办|督办|催一催|催一下|帮我催|催一下进度|提醒.{0,6}(完成|兑现|履行))/.test(text)) return "fidelity_nudge";
  if (/(我的履约|履约情况|履约进度|承诺履约|我的承诺|我答应|我的任务|兑现率|履约台账|查履约|承诺.{0,4}(到期|兑现|履行|没)|到期了)/.test(text)) {
    return "fidelity_check";
  }
  if (
    /(查依据|政策依据|查政策|查法规|查条例|政策规定|法规规定|什么规定|依据是什么|有没有依据|条文|适用政策|有哪些规定|维修基金|维修资金|专项维修|能不能用|能不能动|可不可以)/.test(
      text
    )
  ) {
    return "kb_query";
  }
  if (/(判例|案例)/.test(text)) return "precedent_lookup";
  if (/(调解话术|调解|劝和|台阶话术|给.{0,3}台阶|缓和.{0,3}气氛)/.test(text)) return "mediation_script";
  return "personal_whisper";
}

const SCENE_BY_INTENT: Record<MasterIntent, { resident: AgentScene; management: AgentScene }> = {
  move_out: { resident: "personal_template", management: "personal_template" },
  create_issue: { resident: "issue_framing", management: "issue_framing" },
  kb_query: { resident: "kb_query", management: "kb_query" },
  precedent_lookup: { resident: "precedent_lookup", management: "precedent_lookup" },
  fidelity_nudge: { resident: "fidelity_check", management: "console_overdue" },
  fidelity_check: { resident: "fidelity_check", management: "console_overdue" },
  mediation_script: { resident: "group_hosting", management: "console_silent" },
  silent_care: { resident: "personal_whisper", management: "console_silent" },
  compliance_check: { resident: "compliance_check", management: "console_redline" },
  switch_community: { resident: "personal_template", management: "personal_template" },
  personal_whisper: { resident: "personal_whisper", management: "console_triage" },
};

const AGENT_BY_INTENT: Record<MasterIntent, { resident: AgentId; management: AgentId }> = {
  move_out: { resident: "companion", management: "director" },
  create_issue: { resident: "xiaoyi", management: "director" },
  kb_query: { resident: "knowledge", management: "knowledge" },
  precedent_lookup: { resident: "knowledge", management: "knowledge" },
  fidelity_nudge: { resident: "fidelity", management: "fidelity" },
  fidelity_check: { resident: "fidelity", management: "fidelity" },
  mediation_script: { resident: "xiaoyi", management: "director" },
  silent_care: { resident: "companion", management: "director" },
  compliance_check: { resident: "compliance", management: "compliance" },
  switch_community: { resident: "companion", management: "director" },
  personal_whisper: { resident: "companion", management: "director" },
};

const CONFIRM_INTENTS = new Set<MasterIntent>([
  "move_out",
  "create_issue",
  "fidelity_nudge",
  "mediation_script",
  "silent_care",
  "switch_community",
]);

export function routeMasterIntent(input: {
  text: string;
  side?: AgentSurface;
  hasIssueContext?: boolean;
}): MasterRoute {
  const side: AgentSurface = input.side === "management" ? "management" : "resident";
  const intent = detectMasterIntent(input.text);
  const deterministic = intent !== "personal_whisper";
  let agent = AGENT_BY_INTENT[intent][side];
  let scene = SCENE_BY_INTENT[intent][side];
  // 议题群里的私聊类请求：默认由议小伴私下接住，不抢主持人身份
  if (side === "resident" && input.hasIssueContext && intent === "personal_whisper") {
    agent = "companion";
    scene = "personal_whisper";
  }
  return {
    intent,
    label: INTENT_LABELS[intent],
    agent,
    scene,
    requires_confirmation: CONFIRM_INTENTS.has(intent),
    deterministic,
  };
}

/**
 * 群聊 / 议题群 / 私聊是否把这句话交给“小议”：
 * 明确 @小议 / 点名小议，或带清晰指令意图（帮我查、发起议题、催办、我的履约等）。
 * 普通讨论（“我同意”“大家怎么看”）继续作为普通消息，不被截胡。
 */
export function isAssistantDirected(rawText: string): boolean {
  const text = clean(rawText);
  if (!text) return false;
  if (/(@小议|@议见|小议|议见助手)/.test(text)) return true;
  if (/^(帮我|请帮|麻烦|请问|请小议|让小议|问小议|帮我处理|让小议接住)/.test(text)) return true;
  if (/^(查一下|查查|看看判例|问判例|看判例|发起议题|新建议题|建个议题|我的履约|查履约|催办|调解话术|沉默者关怀|切换小区|切换社区|我要搬离|我想搬离)/.test(text)) {
    return true;
  }
  return detectMasterIntent(text) !== "personal_whisper";
}

export interface CrossCommunityHit {
  communityId: string;
  communityName: string;
}

const COMMUNITY_ALIASES: Array<{ id: string; names: string[] }> = [
  { id: "sunshine_garden", names: ["阳光花园小区", "阳光花园"] },
  { id: "xingfu_li", names: ["幸福里社区", "幸福里"] },
  { id: "cuihu_yuan", names: ["翠湖苑社区", "翠湖苑"] },
];

/**
 * 用户输入里点名了另一个小区：直接拒绝跨社区请求。
 * 当前社区自己的名称/ID 不算；无法识别的自定义小区 ID 也会被拒绝。
 */
export function detectCrossCommunityRequest(
  rawText: string,
  currentCommunityId: string | null | undefined,
  currentCommunityName?: string | null
): CrossCommunityHit | null {
  const text = clean(rawText);
  if (!text) return null;
  const currentId = currentCommunityId ?? "";
  const currentNames = new Set<string>();
  if (currentCommunityName) currentNames.add(currentCommunityName);
  if (currentId.startsWith("custom:")) {
    const name = currentId.split(":").slice(2).join(":");
    if (name) currentNames.add(name);
  }
  for (const community of COMMUNITIES) {
    if (community.id === currentId) {
      currentNames.add(community.name);
      COMMUNITY_ALIASES.find((item) => item.id === community.id)?.names.forEach((name) => currentNames.add(name));
    }
  }
  // 1) 点名其他内置小区
  for (const item of COMMUNITY_ALIASES) {
    if (item.id === currentId) continue;
    for (const name of item.names) {
      if (currentNames.has(name)) continue;
      if (text.includes(name)) {
        const matched =
          item.names.find((alias) => alias === name) ??
          COMMUNITIES.find((community) => community.id === item.id)?.name ??
          name;
        return { communityId: item.id, communityName: matched };
      }
    }
  }
  // 2) 显式写其他自定义小区 ID
  const customMatch = /custom:[a-z0-9]+:[^\s，。！？、,;；"“”]+/i.exec(text);
  if (customMatch && customMatch[0] !== currentId) {
    const targetId = customMatch[0];
    return { communityId: targetId, communityName: targetId.split(":").slice(2).join(":") || targetId };
  }
  // 3) 文本里点名“XX小区/XX社区”且不是当前小区名称：仅在带明显“查看/去/切换到”指令时拦截，避免误伤日常讨论
  const named = /(?:查看|打开|切换到|切到|去|看看|访问)\s*[「“"']?([\u4e00-\u9fa5A-Za-z0-9]{2,16}(?:小区|社区|花园|苑))/.exec(
    text
  );
  if (named) {
    const target = named[1];
    const generic = /^(我们|本|这个|那个|自己|其他|别的|隔壁)/.test(target);
    if (!generic && !currentNames.has(target) && ![...currentNames].some((name) => name.includes(target))) {
      return { communityId: `unknown:${target}`, communityName: target };
    }
  }
  return null;
}

/** 从“发起议题：XXX”这类自然语言里提取标题；提取不到时返回 null，由页面让用户补全。 */
export function extractIssueTitle(rawText: string): string | null {
  let text = clean(rawText).replace(/@小议|@议见|议见助手/g, "").trim();
  if (!text) return null;
  const colon = /[：:]\s*(.+)$/.exec(text);
  if (colon) {
    const title = colon[1]
      .replace(/^[「“"'【\[]+|[」”"'】\]]+$/g, "")
      .replace(/^(?:发起|新建|建个|开个|提个)?议题[：:\s]*/g, "")
      .trim();
    if (title.length >= 2) return title.slice(0, 60);
  }
  text = text
    .replace(/^(?:请|麻烦|帮我|我要|我想|麻烦你)?\s*/g, "")
    .replace(/(?:帮我|请|麻烦)?(?:把|将)?(?:这件事|这个事情|这事)?\s*/g, "")
    .replace(/^(?:发起|新建|创建|建个|建一个|开个|开一个|提个|提一个)\s*(?:一个|个)?\s*(?:议题|议题群)?\s*/g, "")
    .replace(/(?:发成|做成|变成|提成)\s*议题\s*/g, "")
    .replace(/^[：:，,。.\s]+/, "")
    .trim();
  if (text.length < 2) return null;
  return text.slice(0, 60);
}

export function masterIntentLabel(intent: MasterIntent): string {
  return INTENT_LABELS[intent] ?? intent;
}
