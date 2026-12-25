/**
 * 访客接待规则（纯函数，可单测）。
 *
 * 约束：
 * - 不调用任何受保护 API，也不调用 /api/agent/entry（未登录会 401）；
 * - 议管家每次只回 1—2 句：先接住情绪，再给一个下一步；
 * - 不承诺“我替你发议题 / 替你投票”，需要登录的动作明确说需要先登记；
 * - nextAction 只能指向公开路径（/login、/demo、/issues、/kb、/、/issue/*）。
 */

export type GuestIntent =
  | "report_issue"
  | "find_community"
  | "view_public_issues"
  | "try_demo"
  | "login"
  | "dont_know"
  | "other";

export interface GuestNextAction {
  kind: "link" | "event";
  label: string;
  /** kind === "link" 时必填，且必须是公开路径 */
  href?: string;
  /** kind === "event" 时必填 */
  event?: string;
}

export interface GuestReply {
  intent: GuestIntent;
  reply: string;
  quickReplies: string[];
  nextAction: GuestNextAction;
}

export const GUEST_INTENTS: GuestIntent[] = [
  "report_issue",
  "find_community",
  "view_public_issues",
  "try_demo",
  "login",
  "dont_know",
  "other",
];

/** 大厅里允许跳转的公开路径（白名单，防止把访客带去受保护页面） */
const PUBLIC_EXACT_PATHS = new Set([
  "/",
  "/issues",
  "/kb",
  "/demo",
  "/login",
  "/login?redirectTo=%2Fmessages",
  // 大厅里的「社区正在发生」区块（/issues 已重定向到登录后页面，访客改回大厅内区块）
  "/#lobby-public-issues",
]);

export function isPublicLobbyPath(href: string | null | undefined): boolean {
  if (!href) return false;
  if (PUBLIC_EXACT_PATHS.has(href)) return true;
  // /issue/<uuid>/room 这类公开议题深链
  return /^\/issue\/[0-9a-zA-Z-]+\/room$/.test(href);
}

/**
 * 哪些意图必须登记才能继续办：只有这三类才值得写进一次性交接摘要。
 * 看公开议题、去演示沙盘这类访客当场能完成的意图，登录后不该再弹接手卡。
 */
export function needsLoginToContinue(intent: GuestIntent): boolean {
  return intent === "report_issue" || intent === "find_community" || intent === "login";
}

const LOGIN_ACTION: GuestNextAction = {
  kind: "link",
  label: "去登记 / 登录",
  href: "/login?redirectTo=%2Fmessages",
};

const PUBLIC_ISSUES_ACTION: GuestNextAction = {
  kind: "link",
  label: "先看公开议题",
  href: "/#lobby-public-issues",
};

const DEMO_ACTION: GuestNextAction = { kind: "link", label: "去演示沙盘", href: "/demo" };

/** 判断是否属于“需要登录才能办”的诉求：只说需要登记，不承诺代办 */
function looksLikeResidentRequest(text: string): boolean {
  return /电梯|停车|车位|噪音|吵|物业费|维修基金|漏水|垃圾|充电|门禁|绿化|投诉|反映|维权|分摊|邻居|楼上|楼下/.test(
    text
  );
}

export function receiveGuest(rawText: string): GuestReply {
  const text = (rawText ?? "").trim();
  if (!text) {
    return {
      intent: "dont_know",
      reply: "没关系，你说一句就行：是想反映小区里的一件事，还是先看看大家在议什么？",
      quickReplies: ["先看看公开议题", "先体验一下"],
      nextAction: PUBLIC_ISSUES_ACTION,
    };
  }

  // 超长输入只用于匹配前 500 字，避免规则被无关长文本带偏
  const probe = text.slice(0, 500);

  if (/体验|演示|沙盘|试试看|先看看效果/.test(probe)) {
    return {
      intent: "try_demo",
      reply: "好，先去沙盘走一遍：那里有完整的电梯议题，随便点都不会影响真实社区。",
      quickReplies: ["我住在本小区", "先看看公开议题"],
      nextAction: DEMO_ACTION,
    };
  }

  if (/登录|注册|登记|账号|密码/.test(probe)) {
    return {
      intent: "login",
      reply: "登记只要一步：填邮箱和密码就行。登记完我带你进社区，不用重新说一遍。",
      quickReplies: ["我住在本小区", "先体验一下"],
      nextAction: LOGIN_ACTION,
    };
  }

  // 「先看看小区在议什么」要优先于「找小区」，避免被“小区”抢先命中
  if (/公开议题|在议什么|在讨论|看看大家|看看小区|看议题|议题列表|有什么议题/.test(probe)) {
    return {
      intent: "view_public_issues",
      reply: "可以，先看公开议题不用登记。看到关心的那一件，我再告诉你怎么参与。",
      quickReplies: ["我住在本小区", "先体验一下"],
      nextAction: PUBLIC_ISSUES_ACTION,
    };
  }

  if (/找小区|哪个小区|小区在哪|我们小区|怎么加入|加入小区|住哪|住在/.test(probe)) {
    return {
      intent: "find_community",
      reply: "先确认你住哪个小区：这一步要登记一下，登记完我带你选小区、找楼栋。",
      quickReplies: ["先看看公开议题", "先体验一下"],
      nextAction: LOGIN_ACTION,
    };
  }

  if (looksLikeResidentRequest(probe)) {
    return {
      intent: "report_issue",
      reply: "听明白了，这件事值得认真议一议。不过创建议题要先登记，登记后我让小议接手，先替你把分歧拆清楚。",
      quickReplies: ["先看公开议题", "先体验一下"],
      nextAction: LOGIN_ACTION,
    };
  }

  if (/不知道|从哪开始|怎么开始|怎么用|帮助|不会用|看不懂/.test(probe)) {
    return {
      intent: "dont_know",
      reply: "不着急，第一次来都这样。你可以先看公开议题，或者去沙盘随便点一遍，熟悉了再登记。",
      quickReplies: ["先看看公开议题", "先体验一下"],
      nextAction: PUBLIC_ISSUES_ACTION,
    };
  }

  return {
    intent: "other",
    reply: "我记下了。你是想先看看小区在议什么，还是先体验一遍完整流程？",
    quickReplies: ["先看看公开议题", "先体验一下", "我住在本小区"],
    nextAction: PUBLIC_ISSUES_ACTION,
  };
}

/** 快捷回复按钮 → 下一句输入（保持同一套规则，不另写分支） */
export function replyForQuickReply(quickReply: string): GuestReply {
  const map: Record<string, string> = {
    先看看公开议题: "我想先看看小区在议什么",
    先体验一下: "我想先体验一下",
    我住在本小区: "我住在本小区，怎么找小区",
    "先看公开议题": "我想先看看小区在议什么",
  };
  return receiveGuest(map[quickReply] ?? quickReply);
}
