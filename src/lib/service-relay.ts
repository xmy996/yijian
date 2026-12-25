import { routeAgent, type AgentScene } from "./agent-router.ts";
import { getWaiterProfile, type WaiterId } from "./agent-persona.ts";

/**
 * 事项 → 服务员的接力映射（纯函数，零运行时依赖，可单测）。
 *
 * 约定：
 * - 不新增第二套路由：下一棒永远由 `routeAgent(scene)` 决定，这里只补前台怎么交接；
 * - 用户只说事，不选智能体；同一岗位不自己交接给自己（避免来回踢皮球）；
 * - 摘要必须带「用户说的事」，下一位服务员据此复述，不让用户再说一遍；
 * - 没有议题上下文时只在客户端展示交接票，不伪造数据库记录。
 */

export const SERVICE_ENTRY_SOURCE = "service" as const;

export const RELAY_MATTER_MAX = 40;

export interface ServiceRelayAction {
  label: string;
  /** 站内深链（可选）；前端只按 ui-actions 白名单使用 */
  href?: string;
}

export interface ServiceHandoff {
  from: WaiterId;
  to: WaiterId;
  trigger: string;
  reason: string;
  /** 交接摘要：下一位服务员的第一句话必须复述它 */
  summary: string;
  next_action: ServiceRelayAction;
  /** 用户说的事（40 字内），供预填草稿与回访 */
  matter: string;
  /** 仅当已有 issue_id 且符合既有交接约束时才有值 */
  handoff_id?: string | null;
}

export interface RelaySpec {
  trigger: string;
  reason: string;
  /** 拼进摘要的动作词：交给知识判例「查可溯源依据」 */
  task: string;
  next_action: ServiceRelayAction;
}

/** 事项场景 → 下一棒（目标岗位仍由 routeAgent 决定，避免和智能体路由打架） */
const SCENE_RELAY: Partial<Record<AgentScene, RelaySpec>> = {
  kb_query: {
    trigger: "kb_query_requested",
    reason: "需要查可溯源的规范与案例依据",
    task: "查可溯源依据",
    next_action: { label: "去资料室看依据", href: "/kb" },
  },
  precedent_lookup: {
    trigger: "precedent_lookup_requested",
    reason: "需要看同类判例怎么处理",
    task: "查同类判例",
    next_action: { label: "去资料室看判例", href: "/kb" },
  },
  compliance_check: {
    trigger: "compliance_check_requested",
    reason: "涉及程序红线、双过半与证据链",
    task: "查红线",
    next_action: { label: "看红线提示" },
  },
  fidelity_check: {
    trigger: "fidelity_check_requested",
    reason: "要登记承诺并盯住到期时间",
    task: "登记承诺与履约",
    next_action: { label: "去我的履约台账", href: "/me" },
  },
  personal_whisper: {
    trigger: "companion_draft_requested",
    reason: "先私下把话想清楚再说",
    task: "私下起草",
    next_action: { label: "去议小伴私聊", href: "/messages?c=companion" },
  },
  personal_template: {
    trigger: "companion_template_requested",
    reason: "先准备一句怎么说",
    task: "准备话术",
    next_action: { label: "去议小伴私聊", href: "/messages?c=companion" },
  },
  position_draft: {
    trigger: "position_draft_requested",
    reason: "立场卡要先私下整理，再由本人确认",
    task: "私下整理立场卡",
    next_action: { label: "去议小伴起草", href: "/messages?c=companion" },
  },
  console_overdue: {
    trigger: "console_overdue_requested",
    reason: "逾期承诺要转到履约台账继续盯",
    task: "核对履约台账",
    next_action: { label: "去履约台账", href: "/me" },
  },
  console_redline: {
    trigger: "console_redline_requested",
    reason: "程序红线要由公证员先出风险提示",
    task: "核对程序红线",
    next_action: { label: "看红线提示" },
  },
  console_verify: {
    trigger: "console_verify_requested",
    reason: "知识与判例要人工核实后才算正式依据",
    task: "核实知识与判例",
    next_action: { label: "去资料室核实", href: "/kb" },
  },
};

function truncateMatter(text: string): string {
  const clean = (text ?? "").replace(/\s+/g, " ").trim();
  const chars = Array.from(clean);
  if (chars.length <= RELAY_MATTER_MAX) return clean;
  return `${chars.slice(0, RELAY_MATTER_MAX).join("")}…`;
}

/** 用户说的事（标题级摘要） */
export function relayMatter(text: string): string {
  return truncateMatter(text);
}

export interface RelaySummaryInput {
  fromName: string;
  toName: string;
  matter: string;
  task: string;
  nextLabel: string;
}

/** 交接摘要：谁、把什么事、交给谁办什么、下一步点哪 */
export function buildRelaySummary(input: RelaySummaryInput): string {
  const matter = input.matter || "这件事";
  return `${input.fromName}把你在办的「${matter}」交给${input.toName}${input.task}。下一步：${input.nextLabel}。`;
}

export interface RelayOptions {
  /** 当前服务员（前台岗位），未登录是议管家，登录后按页面场景 */
  from: WaiterId;
  /** 用户原话 */
  matter: string;
}

/** 根据真实场景算出一张交接票；不需要换岗时返回 null */
export function relayForScene(scene: AgentScene, options: RelayOptions): ServiceHandoff | null {
  const spec = SCENE_RELAY[scene];
  if (!spec) return null;
  const to = routeAgent(scene).agent as WaiterId;
  if (to === options.from) return null;
  const matter = relayMatter(options.matter);
  return {
    from: options.from,
    to,
    trigger: spec.trigger,
    reason: spec.reason,
    summary: buildRelaySummary({
      fromName: getWaiterProfile(options.from).name,
      toName: getWaiterProfile(to).name,
      matter,
      task: spec.task,
      nextLabel: spec.next_action.label,
    }),
    next_action: spec.next_action,
    matter,
  };
}

/** 下一位服务员的第一句话：复述上下文，不让用户再说一遍 */
export function restateHandoff(handoff: ServiceHandoff): string {
  return `我是${getWaiterProfile(handoff.to).name}。${handoff.summary}`;
}

/** 交接票上的一句话轨迹，例如「议管家 → 小议 → 知识判例」 */
export function handoffTrail(handoffs: ServiceHandoff[]): string[] {
  const names: string[] = [];
  for (const handoff of handoffs) {
    const fromName = getWaiterProfile(handoff.from).name;
    const toName = getWaiterProfile(handoff.to).name;
    if (names.length === 0) names.push(fromName);
    if (names[names.length - 1] !== toName) names.push(toName);
  }
  return names;
}
