/**
 * 第六十三阶段：微信生态群聊嵌入协议（纯函数 + 架构预留）。
 *
 * 目标：让微信群机器人 / 小程序 / 企微侧边栏都能用同一套协议唤起议见：
 *   群内唤起议见 → 自动建议题 → 抽分歧 → 拉立场 → 推共识。
 *
 * 安全底线：所有写入议见的动作都停在确认卡（requires_confirmation = true），
 * 智能体不在群里替任何人表态，也不自动宣布共识达成。
 *
 * 不做真实微信 SDK 调用，只定义协议与应答；当前 Web 端用 /community 群聊入口内联卡片接入同一协议。
 */

import { createHash } from "node:crypto";

export const WECHAT_PROTOCOL_VERSION = "yijian-wechat-embed/1.0";

export type WechatChannel = "group_bot" | "miniprogram" | "wecom_sidebar";

export type WechatCommand =
  | "summon"
  | "suggest_issue"
  | "extract_divergence"
  | "pull_positions"
  | "push_consensus"
  | "help";

export interface WechatInbound {
  channel: WechatChannel;
  community_code?: string | null;
  group_id?: string | null;
  sender_id?: string | null;
  sender_name?: string | null;
  text: string;
  timestamp?: number;
}

export interface WechatCardAction {
  label: string;
  href?: string;
  action?: string;
  payload?: Record<string, unknown>;
}

export interface WechatReplyCard {
  id: string;
  kind: "wechat_handoff" | "confirm" | "review" | "status";
  tone: "urgent" | "review" | "calm" | "info" | "action" | "confirm";
  title: string;
  detail: string;
  requires_confirmation: boolean;
  confirm_label?: string;
  primary?: WechatCardAction;
  secondary?: WechatCardAction;
}

export interface WechatReply {
  protocol_version: string;
  command: WechatCommand;
  reply: string;
  card: WechatReplyCard | null;
  deep_link: string | null;
  next_step: "await_confirmation" | "open_link" | "chat";
}

export const WECHAT_CHANNELS: Array<{ id: WechatChannel; name: string; entry: string }> = [
  { id: "group_bot", name: "微信群机器人", entry: "群内 @小议 或发送 /议见 + 一句话" },
  { id: "miniprogram", name: "微信小程序", entry: "小程序内嵌议见 H5，携带 community_code" },
  { id: "wecom_sidebar", name: "企业微信侧边栏", entry: "侧边栏唤起议见，自动带入当前群与发送人" },
];

export const WECHAT_COMMANDS: Array<{ id: WechatCommand; name: string; example: string }> = [
  { id: "summon", name: "唤起议见", example: "@小议" },
  { id: "suggest_issue", name: "自动建议题", example: "@小议 帮我把这件事发成议题" },
  { id: "extract_divergence", name: "抽取分歧", example: "@小议 抽一下大家吵的分歧" },
  { id: "pull_positions", name: "拉取立场", example: "@小议 请大家亮一下底线" },
  { id: "push_consensus", name: "推送共识", example: "@小议 推一下共识" },
  { id: "help", name: "帮助", example: "@小议 怎么用" },
];

const COMMAND_RULES: Array<{ command: WechatCommand; pattern: RegExp }> = [
  { command: "suggest_issue", pattern: /(发起|建议题|建个?议题|提个?议题|开个?议题|发成议题|发个?议题|反映|报修|上报|立项)/ },
  { command: "extract_divergence", pattern: /(分歧|拆一下|拆分歧|吵什么|卡在哪|抽取|提取)/ },
  { command: "pull_positions", pattern: /(立场|表态|怎么看|底线|站队|亮一下|亮底线)/ },
  { command: "push_consensus", pattern: /(共识|谈拢|定下来|总结|汇总|推一下)/ },
  { command: "help", pattern: /(帮助|怎么用|说明|命令|hello|hi|在吗)/ },
  { command: "summon", pattern: /(@小议|\/议见|议见)/ },
];

/** 解析群聊消息应触发的议见动作；识别不了就回落到需要唤起语，避免误触发 */
export function parseWechatCommand(text: string): WechatCommand | null {
  const value = (text ?? "").trim();
  if (!value) return null;
  for (const rule of COMMAND_RULES) {
    if (rule.pattern.test(value)) return rule.command;
  }
  return null;
}

function encode(value: string): string {
  return encodeURIComponent(value.slice(0, 120));
}

function quoteExcerpt(text: string): string {
  const compact = text.replace(/\s+/g, " ").trim();
  if (!compact) return "（暂无内容）";
  return compact.length > 48 ? `${compact.slice(0, 48)}…` : compact;
}

export interface WechatIssueDraft {
  title: string;
  template_type: string;
  description: string;
  source_text: string;
}

const TEMPLATE_RULES: Array<{ pattern: RegExp; template: string }> = [
  { pattern: /(电梯)/, template: "elevator" },
  { pattern: /(停车|车位|地锁|车辆)/, template: "parking" },
  { pattern: /(宠物|遛狗|狗|猫|犬)/, template: "pet" },
  { pattern: /(噪音|噪声|吵|扰民|装修声)/, template: "noise" },
  { pattern: /(公共空间|广场|绿地|健身器材|活动室)/, template: "public_space" },
  { pattern: /(物业费|物业|收费|涨价)/, template: "property_fee" },
  { pattern: /(维修基金|公共收益|公共资金|经费)/, template: "public_funds" },
  { pattern: /(维修|漏水|外墙|路灯|管道|化粪池|修缮)/, template: "public_repair" },
  { pattern: /(表决|投票|选一个|二选一)/, template: "quick_poll" },
  { pattern: /(公约|规范|养宠|作息)/, template: "behavior_norms" },
  { pattern: /(分配|资源|场地|排班)/, template: "resource_allocation" },
];

const COMMAND_NOISE: RegExp[] = [
  /@小议/g,
  /\/议见/g,
  /(请|麻烦)?(帮我|帮忙|把|将)/g,
  /(发成|发个|发起|建个|建一个|提个|提一个|开个|开一个|立个|上报|反映成)(议题|问题)?/g,
  /(这件事|这个事|这事儿|这事情|问题|事情|情况)/g,
  /(想在群里|在群里|群里)?(议一议|讨论一下|讨论|聊一聊|议一议)/g,
  /(吧|呢|啊|呀|哈)$/g,
];

/**
 * 微信生态群内“@小议 发起议题”的草稿推断（纯函数）。
 * 只整理标题/模板/描述，是否创建议题仍由确认卡决定。
 */
export function draftIssueFromWechat(text: string): WechatIssueDraft {
  const source = (text ?? "").replace(/\s+/g, " ").trim();
  let cleaned = source;
  for (const pattern of COMMAND_NOISE) cleaned = cleaned.replace(pattern, " ");
  cleaned = cleaned
    .replace(/[，。！？、,.!?：:；;"'“”‘’（）()【】\[\]…—\-~]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  const matched = TEMPLATE_RULES.find((rule) => rule.pattern.test(source));
  const template = matched?.template ?? "behavior_norms";
  const titleBase = cleaned || source.slice(0, 40) || "群聊提议";
  const title = titleBase.length > 40 ? `${titleBase.slice(0, 38)}…` : titleBase;
  const description = source
    ? `来自社区大群 @小议 的一句话：${source.slice(0, 180)}。发起后先补事实、再拆分歧，不急下结论。`
    : "来自社区大群的一句话提议。发起后先补事实、再拆分歧，不急下结论。";
  return { title, template_type: template, description, source_text: source };
}

export interface WechatReplyOptions {
  origin?: string;
}

/** 统一协议应答：所有写入动作停在确认卡，返回 deep_link 供群内跳转 Web 继续 */
export function buildWechatReply(inbound: WechatInbound, options: WechatReplyOptions = {}): WechatReply {
  const origin = (options.origin ?? "").replace(/\/$/, "");
  const text = (inbound.text ?? "").trim();
  const excerpt = quoteExcerpt(text);
  const command: WechatCommand = parseWechatCommand(text) ?? "help";
  const status = inbound.sender_name ? `${inbound.sender_name}：` : "";

  switch (command) {
    case "suggest_issue": {
      const draft = draftIssueFromWechat(text);
      const href = `${origin}/messages?new=1&from=wechat&text=${encode(text)}`;
      return {
        protocol_version: WECHAT_PROTOCOL_VERSION,
        command,
        reply: `${status}我听到了。是否把这句话整理为议题草稿？确认后创建议题群，并可在群里邀请相关邻居加入；不会自动把全小区拉进来，也不会替你下结论。`,
        card: {
          id: "wechat-suggest-issue",
          kind: "wechat_handoff",
          tone: "confirm",
          title: "是否把这句话整理为议题草稿？",
          detail: `草稿标题：「${draft.title}」。确认后创建议题群，并可在群里邀请相关邻居加入；不自动拉全小区。`,
          requires_confirmation: true,
          confirm_label: "确认创建议题群",
          primary: {
            label: "确认创建议题",
            action: "create_issue_from_wechat",
            payload: {
              title: draft.title,
              template_type: draft.template_type,
              description: draft.description,
              source_text: draft.source_text,
            },
          },
          secondary: { label: "先拆分歧", action: "wechat_extract_divergence" },
        },
        deep_link: href,
        next_step: "await_confirmation",
      };
    }
    case "extract_divergence": {
      const href = `${origin}/messages?from=wechat&command=extract_divergence&text=${encode(text)}`;
      return {
        protocol_version: WECHAT_PROTOCOL_VERSION,
        command,
        reply: `${status}我可以把这段群聊拆成「要不要做 / 怎么做 / 谁承担」三层分歧，拆完先给你过目，不会替任何人下结论。`,
        card: {
          id: "wechat-extract-divergence",
          kind: "review",
          tone: "review",
          title: "先抽三层分歧",
          detail: `基于「${excerpt}」生成分歧地图草稿，确认后再同步到对应议题。`,
          requires_confirmation: true,
          confirm_label: "确认并查看分歧草稿",
          primary: { label: "去议见拆分歧", href },
        },
        deep_link: href,
        next_step: "await_confirmation",
      };
    }
    case "pull_positions": {
      const href = `${origin}/messages?from=wechat&command=pull_positions&text=${encode(text)}`;
      return {
        protocol_version: WECHAT_PROTOCOL_VERSION,
        command,
        reply: `${status}可以请大家亮立场，但立场卡必须由本人确认才能发布。我会生成一条不冒犯人的群内邀请话术，你确认后再发。`,
        card: {
          id: "wechat-pull-positions",
          kind: "confirm",
          tone: "confirm",
          title: "邀请群友亮立场",
          detail: "话术只邀请大家说「主张 + 理由 + 可接受的边界」，不点名、不催表态。",
          requires_confirmation: true,
          confirm_label: "确认生成邀请话术",
          primary: { label: "打开议见厅收集立场", href },
        },
        deep_link: href,
        next_step: "await_confirmation",
      };
    }
    case "push_consensus": {
      const href = `${origin}/messages?from=wechat&command=push_consensus&text=${encode(text)}`;
      return {
        protocol_version: WECHAT_PROTOCOL_VERSION,
        command,
        reply: `${status}共识草案可以推送预览，但只有相关方逐项确认后才会生效——议见不会替大家宣布“谈拢了”。`,
        card: {
          id: "wechat-push-consensus",
          kind: "confirm",
          tone: "confirm",
          title: "推送共识草案（不会自动生效）",
          detail: `围绕「${excerpt}」查看是否已有达阈值的方案包、待确认谈拢卡与未采纳的少数意见。`,
          requires_confirmation: true,
          confirm_label: "查看共识草案",
          primary: { label: "打开谈拢卡", href },
        },
        deep_link: href,
        next_step: "await_confirmation",
      };
    }
    case "summon": {
      const href = `${origin}/messages?c=community&wechat=1&text=${encode(text)}`;
      return {
        protocol_version: WECHAT_PROTOCOL_VERSION,
        command,
        reply: "我在。可以直接说：发起议题 / 抽分歧 / 拉立场 / 推共识；也可以把群里的一句话粘过来，我帮你接住。",
        card: {
          id: "wechat-summon",
          kind: "wechat_handoff",
          tone: "info",
          title: "群聊入口已唤起",
          detail: "当前 Web 端先提供社区大群入口 + 智能体内联卡片，不用去翻知识库或案例库。",
          requires_confirmation: false,
          primary: { label: "打开社区大群", href: `${origin}/messages?c=community` },
        },
        deep_link: href,
        next_step: "chat",
      };
    }
    default: {
      const href = `${origin}/messages?c=community`;
      return {
        protocol_version: WECHAT_PROTOCOL_VERSION,
        command: "help",
        reply: "在群里 @小议，后面跟一句话就行：发起议题 / 抽分歧 / 拉立场 / 推共识。我只做整理与提醒，不替任何人做决定。",
        card: {
          id: "wechat-help",
          kind: "wechat_handoff",
          tone: "calm",
          title: "群内可以这样唤起议见",
          detail: WECHAT_COMMANDS.map((item) => `${item.id}：${item.example}`).join("；"),
          requires_confirmation: false,
          primary: { label: "打开议见群聊入口", href },
        },
        deep_link: href,
        next_step: "chat",
      };
    }
  }
}

/** 微信公众平台风格的 sha1 签名校验：sha1(sort(token, timestamp, nonce).join("")) */
export function verifyWechatSignature(
  token: string,
  timestamp: string,
  nonce: string,
  signature: string
): boolean {
  if (!token || !timestamp || !nonce || !signature) return false;
  const raw = [token, timestamp, nonce].sort().join("");
  const expected = createHash("sha1").update(raw).digest("hex");
  return expected === signature;
}

/** 协议清单：给微信群机器人 / 小程序 / 企微侧边栏的接入方读取 */
export function buildWechatManifest(origin: string) {
  const cleanOrigin = origin.replace(/\/$/, "");
  return {
    protocol: "yijian-wechat-embed",
    version: WECHAT_PROTOCOL_VERSION,
    description:
      "议见微信生态群聊嵌入协议：群内唤起议见 → 自动建议题、抽分歧、拉立场、推共识。任何写入动作必须停在确认卡，由人类确认后执行。",
    endpoint: `${cleanOrigin}/api/integrations/wechat`,
    method: "POST",
    channels: WECHAT_CHANNELS,
    commands: WECHAT_COMMANDS,
    auth: {
      type: "sha1_signature",
      params: ["signature", "timestamp", "nonce"],
      verify: "sha1(sort(token, timestamp, nonce).join('')) === signature",
      header_token: "x-yijian-wechat-token",
    },
    inbound_example: {
      channel: "group_bot",
      community_code: "demo-community",
      group_id: "group-123",
      sender_id: "wx-openid",
      sender_name: "3号楼张阿姨",
      text: "@小议 加装电梯这个事想在群里议一议",
      timestamp: 1797650400,
    },
    outbound_example: buildWechatReply({
      channel: "group_bot",
      community_code: "demo-community",
      sender_name: "3号楼张阿姨",
      text: "@小议 帮我把加装电梯发成议题",
    }, { origin: cleanOrigin }),
  };
}
