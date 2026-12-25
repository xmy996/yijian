import { AGENT_PROFILES, type AgentId } from "./agent-router.ts";

/**
 * 服务员（前台岗位）定义。
 *
 * 约定：
 * - 不修改 agent-router.ts 里的 AgentId 六元联合类型，避免破坏既有调用点与 519 项测试；
 * - 「议管家」是本次新增的门迎岗位，只做接待与指路，不属于 AgentId；
 * - 其余六个岗位直接复用 AGENT_PROFILES 的 name/title/mission/capabilities/forbidden，
 *   这里只补前台站位、口吻、开场白与场景标签，避免两套角色定义打架。
 */

export type WaiterId = "concierge" | AgentId;

/** 页面场景（服务窗据此换服务员与一句话） */
export type ServiceScene =
  | "lobby"
  | "messages"
  | "issues"
  | "issue"
  | "kb"
  | "me"
  | "console"
  | "demo"
  | "login"
  | "other";

export interface WaiterProfile {
  id: WaiterId;
  /** 前台显示名 */
  name: string;
  /** 岗位名（门迎 / 大厅主持 / 私人参谋 ……） */
  post: string;
  emoji: string;
  title: string;
  /** 职责（六个现有智能体与 AGENT_PROFILES 保持一致） */
  mission: string;
  /** 站位：通常出现在哪个页面 */
  station: string;
  /** 一句服务范围（卡片上显示） */
  dutyLine: string;
  /** 展开后的职责说明 */
  dutyDetail: string;
  /** 口吻 */
  tone: string;
  /** 开场白 */
  opening: string;
  /** 常驻场景 */
  scenes: ServiceScene[];
  capabilities: string[];
  forbidden: string[];
}

/** 议管家单独定义：门迎 / 领位，不替用户表态，不创建议题 */
export const CONCIERGE_PROFILE: WaiterProfile = {
  id: "concierge",
  name: "议管家",
  post: "门迎 / 领位",
  emoji: "🛎️",
  title: "议见服务大厅门迎",
  mission: "在门厅接待第一次来访的人：问清来意、指路分流，不替用户表态，不创建议题。",
  station: "服务大厅（/）",
  dutyLine: "第一次来、不知道从哪开始，先跟我说一句就行。",
  dutyDetail: "负责迎宾、问来意、指路与分流：带你找小区、看公开议题、进演示沙盘。需要创建议题或表态时，会把你的情况交给下一位服务员。",
  tone: "先安顿情绪，再只问一个关键问题",
  opening: "欢迎来到议见。你今天想办哪件事？不用想流程，我带你走。",
  scenes: ["lobby", "login"],
  capabilities: ["迎宾问来意", "指路分流", "介绍服务员", "带你找小区"],
  forbidden: ["替用户表态", "替用户创建议题", "替用户投票"],
};

type AgentFrontDesk = Pick<WaiterProfile, "post" | "station" | "dutyLine" | "dutyDetail" | "tone" | "opening" | "scenes">;

/** 六个现有智能体的前台补充信息；name/title/mission/capabilities/forbidden 一律取自 AGENT_PROFILES */
const AGENT_FRONT_DESK: Record<AgentId, AgentFrontDesk> = {
  xiaoyi: {
    post: "大厅主持",
    station: "议事厅 / 议题页",
    dutyLine: "把一件事变成议题、推进阶段、总结分歧、找下一位服务员。",
    dutyDetail: "在议见厅和议题页主持协商：拆分歧、给台阶、总结进展。所有写操作都停在确认卡，等你点头。",
    tone: "温和、克制、不说教",
    opening: "我是小议。你把事情说清楚，我帮你把分歧拆开，但不替任何人下结论。",
    scenes: ["messages", "issue", "demo"],
  },
  companion: {
    post: "私人参谋",
    station: "私人会客厅（议小伴侧栏）",
    dutyLine: "只想私下想想、不知道怎么开口时，我陪你理思路。",
    dutyDetail: "只在私下对你一个人说话：起草话术、预演对话、接住情绪。内容不公开，也不会替你发出去。",
    tone: "先共情，再一起理思路",
    opening: "我是议小伴，只对你一个人说话。想怎么说、怕说错，都可以先跟我过一遍。",
    scenes: ["me"],
  },
  knowledge: {
    post: "资料员",
    station: "资料室（知识检索）",
    dutyLine: "查政策、查判例、查「以前怎么判」，每条都给来源。",
    dutyDetail: "在规范层、案例层、程序层和本小区判例里找依据，逐条带可溯源引用；找不到就直接说建议人工核实。",
    tone: "先给依据，再给结论",
    opening: "我是资料员。你问政策还是判例？我把能找到的原文摆出来，找不到就说找不到。",
    scenes: ["kb"],
  },
  compliance: {
    post: "公证员",
    station: "公证台（红线提示 / 证据页）",
    dutyLine: "红线提醒、证据固化、程序风险，我只提示，不当裁判。",
    dutyDetail: "盯住双过半、比价、证据链这些程序红线，提示风险并留痕；最终是否合规仍由人工审查确认。",
    tone: "明确、简短、不吓唬人",
    opening: "我是公证员。程序上有风险我直说，但不会替你判定谁对谁错。",
    scenes: ["issue"],
  },
  fidelity: {
    post: "跟单员",
    station: "进度墙（履约台账）",
    dutyLine: "承诺登记、到期提醒、兑现率，我帮你盯到底。",
    dutyDetail: "把谈拢卡和任务变成承诺台账，到期前提醒、逾期后生成温和的催办话术，但不公开点名、不做惩罚性评分。",
    tone: "先确认情况，再提期限",
    opening: "我是跟单员。哪件承诺到期了、谁还没回话，我帮你记着。",
    scenes: ["issues"],
  },
  director: {
    post: "值班经理",
    station: "值班室（/console 主任台）",
    dutyLine: "今日最优先事项、逾期催办、社区巡检，我来排优先级。",
    dutyDetail: "每天早上把静默、待确认、待核实、逾期整理成行动卡，按紧急程度排序并给出触发依据。",
    tone: "短句、给优先级、给依据",
    opening: "我是值班经理。今天最该处理哪一件，我先替你排好，做不做你定。",
    scenes: ["console"],
  },
};

function buildAgentWaiter(id: AgentId): WaiterProfile {
  const base = AGENT_PROFILES[id];
  const front = AGENT_FRONT_DESK[id];
  return {
    id,
    name: base.name,
    post: front.post,
    emoji: base.emoji,
    title: base.title,
    mission: base.mission,
    station: front.station,
    dutyLine: front.dutyLine,
    dutyDetail: front.dutyDetail,
    tone: front.tone,
    opening: front.opening,
    scenes: front.scenes,
    capabilities: base.capabilities,
    forbidden: base.forbidden,
  };
}

export const WAITER_PROFILES: Record<WaiterId, WaiterProfile> = {
  concierge: CONCIERGE_PROFILE,
  xiaoyi: buildAgentWaiter("xiaoyi"),
  companion: buildAgentWaiter("companion"),
  director: buildAgentWaiter("director"),
  knowledge: buildAgentWaiter("knowledge"),
  compliance: buildAgentWaiter("compliance"),
  fidelity: buildAgentWaiter("fidelity"),
};

/** 大厅岗位展示顺序：门迎在最前，其余按事项链路排 */
export const WAITER_ORDER: WaiterId[] = [
  "concierge",
  "xiaoyi",
  "companion",
  "knowledge",
  "compliance",
  "fidelity",
  "director",
];

export function getWaiterProfile(id: WaiterId): WaiterProfile {
  return WAITER_PROFILES[id] ?? CONCIERGE_PROFILE;
}

export interface SceneMeta {
  scene: ServiceScene;
  label: string;
  waiter: WaiterId;
  line: string;
}

const SCENE_META: Record<ServiceScene, Omit<SceneMeta, "scene">> = {
  lobby: {
    label: "服务大厅",
    waiter: "concierge",
    line: "你在服务大厅。想去哪、想办哪件事，跟我说一句就行。",
  },
  messages: {
    label: "议事厅",
    waiter: "xiaoyi",
    line: "你在议事厅。发起议题、推进阶段，我在这儿接着。",
  },
  issues: {
    label: "公开议题",
    waiter: "xiaoyi",
    line: "你在公开议题区。先看看邻居们在议什么，再决定从哪件入手。",
  },
  issue: {
    label: "议事桌",
    waiter: "xiaoyi",
    line: "你在议事桌。这张议题卡住时，我可以帮你把分歧拆开。",
  },
  kb: {
    label: "资料室",
    waiter: "knowledge",
    line: "你在资料室。政策、判例、历史依据，我都能给你找源头。",
  },
  me: {
    label: "我的",
    waiter: "companion",
    line: "你在我的页面。把偏好设好，我说话会更贴合你。",
  },
  console: {
    label: "值班室",
    waiter: "director",
    line: "你在值班室。今天最优先的事，我帮你排好。",
  },
  demo: {
    label: "沙盘",
    waiter: "xiaoyi",
    line: "你在演示沙盘。这里可以放心试，不会影响真实社区。",
  },
  login: {
    label: "登记处",
    waiter: "concierge",
    line: "你在登记处。需要登记才能创建议题或表态，我带你走完。",
  },
  other: {
    label: "议见",
    waiter: "concierge",
    line: "不管在哪个页面，我都能告诉你下一步点哪里。",
  },
};

/** 根据 pathname 判断当前场景 */
export function sceneForPath(pathname: string | null | undefined): ServiceScene {
  const path = (pathname ?? "/").split("?")[0] || "/";
  if (path === "/") return "lobby";
  if (path === "/login" || path.startsWith("/login/")) return "login";
  if (path.startsWith("/issue/")) return "issue";
  if (path === "/issues" || path.startsWith("/issues/")) return "issues";
  if (path.startsWith("/messages")) return "messages";
  if (path.startsWith("/kb")) return "kb";
  if (path === "/me" || path.startsWith("/me/")) return "me";
  if (path.startsWith("/console")) return "console";
  if (path === "/demo" || path.startsWith("/demo/")) return "demo";
  return "other";
}

export function metaForScene(scene: ServiceScene): SceneMeta {
  const meta = SCENE_META[scene] ?? SCENE_META.other;
  return { scene, ...meta };
}

/** 当前场景常驻服务员 */
export function waiterForScene(scene: ServiceScene): WaiterId {
  return metaForScene(scene).waiter;
}

/** 当前场景的一句话（服务窗收起态/展开态都用它） */
export function greetingForScene(scene: ServiceScene): string {
  return metaForScene(scene).line;
}

/** 当前场景中文名 */
export function sceneLabel(scene: ServiceScene): string {
  return metaForScene(scene).label;
}

/**
 * 带查询参数的场景判断。
 * `/kb` 目前会重定向到 `/messages?c=companion&tool=kb`，
 * 此时用户实际在办「查依据」，服务员应按资料室（知识判例）显示。
 */
export function sceneForLocation(
  pathname: string | null | undefined,
  tool?: string | null
): ServiceScene {
  const path = (pathname ?? "/").split("?")[0] || "/";
  if (tool === "kb" && path.startsWith("/messages")) return "kb";
  return sceneForPath(path);
}

/**
 * 服务窗当前服务员：
 * - 未登录固定议管家；
 * - 已登录按场景换岗（/kb 知识判例、/me 议小伴、/messages 与议题类页面小议）；
 * - other / login 这类没有明确岗位的场景统一由小议接。
 */
export function serviceWaiterFor(
  pathname: string | null | undefined,
  loggedIn: boolean,
  tool?: string | null
): WaiterId {
  if (!loggedIn) return "concierge";
  const scene = sceneForLocation(pathname, tool);
  if (scene === "other" || scene === "login") return "xiaoyi";
  return waiterForScene(scene);
}

/** 全局服务窗是否启用（启用后议小伴/小议的旧悬浮入口让位，保证同屏只有一个智能体入口） */
export const SERVICE_LAYER_ENABLED = true;

/**
 * 是否渲染悬浮服务窗。
 * - `/`（大厅）与 `/login`（登记处）本身已有议管家接待面板，不再重复挂悬浮窗；
 * - `/issue/*` 由服务窗承担统一入口，点击后直达议题页现有的小议抽屉；
 * - `/console` 已有主任台助手，不重复挂载；
 * - 打印/导出类页面不打扰。
 */
export function shouldShowServiceDock(pathname: string | null | undefined): boolean {
  const path = (pathname ?? "/").split("?")[0] || "/";
  if (path === "/") return false;
  if (path === "/login" || path.startsWith("/login/")) return false;
  if (path.startsWith("/console")) return false;
  if (/(poster|minutes|covenant|report)/.test(path)) return false;
  return true;
}
