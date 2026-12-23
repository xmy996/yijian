/**
 * 第五十六阶段：治理台「AI 指挥中心」的纯函数层。
 *
 * 主任助手不做裁判、不编数据：所有回答与行动卡片都由真实统计数据生成；
 * 意图识别是确定性的关键词路由，保证同样的问题永远得到同样口径的答复。
 */

export type CommandIntent =
  | "nudge"
  | "review"
  | "points"
  | "care"
  | "yearbook"
  | "issues"
  | "cockpit"
  | "handover"
  | "dashboard"
  | "export"
  | "community"
  | "settings"
  | "help";

export interface CommandCardAction {
  label: string;
  /** navigate：切换治理台视图；link：打开独立页面；nudge_dying：批量催办 */
  action: "navigate" | "link" | "nudge_dying";
  target: string;
  issue_ids?: string[];
}

export interface CommandCard {
  id: string;
  tone: "urgent" | "review" | "calm" | "info" | "action";
  icon: string;
  title: string;
  detail: string;
  primary?: CommandCardAction;
  secondary?: CommandCardAction;
}

export interface CommandReply {
  text: string;
  cards: CommandCard[];
  suggestions: string[];
}

export interface GovernanceBriefing {
  community_name: string;
  scope_label?: string;
  active_issues: number;
  dying_issues: Array<{ id: string; title: string; hours: number }>;
  pending_kb: number;
  pending_redemptions: number;
  pending_reviews: number;
  care_count: number;
  closed_consensus: number;
  closed_total: number;
  month_consensus_rate: number;
  month_messages: number;
  pending_tasks: number;
}

const INTENT_RULES: Array<{ intent: CommandIntent; keywords: string[] }> = [
  { intent: "nudge", keywords: ["催办", "濒死", "静默", "死群", "没人说话", "冷场", "72"] },
  { intent: "care", keywords: ["关怀", "独居", "老人", "长者", "走访", "情绪", "孤立", "沮丧", "上门", "问候"] },
  { intent: "yearbook", keywords: ["年鉴", "年度", "回忆", "这一年", "微年鉴", "年终", "总结片"] },
  { intent: "review", keywords: ["审核", "知识", "复盘", "待审", "核实"] },
  { intent: "points", keywords: ["积分", "商城", "核销", "兑换", "洗洁精", "奖品"] },
  { intent: "handover", keywords: ["交接", "避坑", "新主任", "换届", "接手", "经验"] },
  { intent: "dashboard", keywords: ["大屏", "投屏", "全息", "展示", "电视", "会议室"] },
  { intent: "export", keywords: ["导出", "报表", "数据", "街道", "汇报"] },
  { intent: "cockpit", keywords: ["巡检", "健康", "热力", "情绪", "词频"] },
  { intent: "issues", keywords: ["议题", "议题池", "进行中", "归档", "结案"] },
  { intent: "community", keywords: ["公告", "社区动态", "互助", "发布", "金点子"] },
  { intent: "settings", keywords: ["设置", "小区名", "简介", "配置", "标签"] },
];

export function parseIntent(message: string): CommandIntent {
  const text = (message ?? "").toLowerCase();
  if (!text.trim()) return "help";
  for (const rule of INTENT_RULES) {
    if (rule.keywords.some((keyword) => text.includes(keyword.toLowerCase()))) return rule.intent;
  }
  if (/^(你好|在吗|hi|hello)/.test(text)) return "help";
  return "help";
}

function dyingCard(briefing: GovernanceBriefing): CommandCard | null {
  if (briefing.dying_issues.length === 0) return null;
  return {
    id: "dying",
    tone: "urgent",
    icon: "⏳",
    title: `主任，今天有 ${briefing.dying_issues.length} 个议题濒死`,
    detail: briefing.dying_issues
      .slice(0, 3)
      .map((issue) => `「${issue.title}」已安静 ${issue.hours} 小时`)
      .join("；"),
    primary: {
      label: "一键催办",
      action: "nudge_dying",
      target: "dying",
      issue_ids: briefing.dying_issues.map((issue) => issue.id),
    },
    secondary: { label: "查看健康巡检", action: "navigate", target: "cockpit" },
  };
}

/** 主动推送：按紧急程度排序，只推真实存在的待办。 */
export function buildProactiveCards(briefing: GovernanceBriefing): CommandCard[] {
  const cards: CommandCard[] = [];
  const dying = dyingCard(briefing);
  if (dying) cards.push(dying);

  if (briefing.care_count > 0) {
    cards.push({
      id: "care",
      tone: "review",
      icon: "🧡",
      title: `关怀雷达发现 ${briefing.care_count} 位需要看看的邻居`,
      detail: "有人很久没露面，也有人在私域里反复说撑不住。建议先私下问候，不要在群里点名。",
      primary: { label: "打开走访清单", action: "link", target: "/console/care" },
    });
  }

  if (briefing.pending_reviews > 0) {
    cards.push({
      id: "reviews",
      tone: "review",
      icon: "🧐",
      title: `${briefing.pending_reviews} 张谈拢卡等待确认`,
      detail: "相关方已有表态，但谈拢卡还没走完逐项确认。拖久了容易反复。",
      primary: { label: "去确认", action: "navigate", target: "issues" },
    });
  }

  if (briefing.pending_kb > 0) {
    cards.push({
      id: "kb",
      tone: "review",
      icon: "📚",
      title: `有 ${briefing.pending_kb} 条新知识待审核`,
      detail: "AI 复盘沉淀的案例还在等待人工核实，核实后才会进入智库。",
      primary: { label: "去核实", action: "navigate", target: "kb" },
    });
  }

  if (briefing.pending_redemptions > 0) {
    cards.push({
      id: "points",
      tone: "action",
      icon: "🎁",
      title: `积分商城有 ${briefing.pending_redemptions} 笔兑换待核销`,
      detail: "居民已生成核销码，尽快处理，别让贡献停在二维码上。",
      primary: { label: "去处理", action: "navigate", target: "points" },
    });
  }

  cards.push({
    id: "handover",
    tone: "calm",
    icon: "🗂️",
    title: "换届交接，先看《新主任避坑指南》",
    detail: "基于真实记录生成：谁最看重程序、哪笔钱最敏感、哪些事还没收尾。",
    primary: { label: "生成交接报告", action: "link", target: "/console/handover" },
  });

  cards.push({
    id: "dashboard",
    tone: "info",
    icon: "🖥️",
    title: "会议室大屏已就绪",
    detail: "深色全息沙盘，适合投到电视上向街道办、居民代表展示。",
    primary: { label: "打开全息大屏", action: "link", target: "/console/dashboard" },
  });

  cards.push({
    id: "yearbook",
    tone: "calm",
    icon: "📖",
    title: "社区年度微年鉴",
    detail: "第一场会、最激烈的一次争吵、最感人的一次让步，做成一份可以发朋友圈的长图。",
    primary: { label: "生成年度微年鉴", action: "link", target: "/console/yearbook" },
  });

  return cards;
}

const SUGGESTIONS = [
  "今天有什么要我处理的？",
  "哪些议题快沉了？",
  "关怀雷达有需要走访的人吗？",
  "帮我准备交接报告",
  "生成年度微年鉴",
  "这个月共识率怎么样？",
  "有兑换要核销吗？",
  "打开全息大屏",
];

export function buildReply(intent: CommandIntent, briefing: GovernanceBriefing): CommandReply {
  const proactive = buildProactiveCards(briefing);
  const pick = (id: string) => proactive.find((card) => card.id === id);

  switch (intent) {
    case "nudge": {
      const card = pick("dying");
      return {
        text:
          briefing.dying_issues.length > 0
            ? `有 ${briefing.dying_issues.length} 个议题超过 72 小时没人说话：${briefing.dying_issues
                .slice(0, 3)
                .map((issue) => `「${issue.title}」`)
                .join("、")}。我可以以小议身份发一条温和提醒，不会替任何人表态。`
            : "目前没有超过 72 小时静默的议题，社区讨论还在流动。",
        cards: card ? [card] : [],
        suggestions: ["查看健康巡检", "哪些议题在进行中？", "帮我准备交接报告"],
      };
    }
    case "review": {
      const card = pick("kb");
      return {
        text:
          briefing.pending_kb > 0
            ? `知识库里有 ${briefing.pending_kb} 条待审核条目。这些是 AI 复盘的草稿，需要您核实来源后才能进入智库。`
            : "知识库审核队列已经清空，没有待核实的条目。",
        cards: card ? [card] : [],
        suggestions: ["有兑换要核销吗？", "今天有什么要我处理的？"],
      };
    }
    case "points": {
      const card = pick("points");
      return {
        text:
          briefing.pending_redemptions > 0
            ? `积分商城有 ${briefing.pending_redemptions} 笔兑换等待核销。居民已经出示核销码，处理完积分才会真正落到贡献记录里。`
            : "积分商城暂时没有待核销的兑换。您可以在商城页上架新的微心愿。",
        cards: card ? [card] : [],
        suggestions: ["怎么上架奖品？", "今天有什么要我处理的？"],
      };
    }
    case "care": {
      const card = pick("care");
      return {
        text:
          briefing.care_count > 0
            ? `关怀雷达有 ${briefing.care_count} 位邻居需要看一眼：有的是长者模式、30 天没露面；有的是在私域里反复说自己撑不住。名单只给您，建议先私下问候，不要在大群里点名。`
            : "关怀雷达暂时没有发现异常。长者参与和私域情绪信号都在正常范围内。",
        cards: card ? [card] : [],
        suggestions: ["打开走访清单", "哪些议题快沉了？", "帮我准备交接报告"],
      };
    }
    case "yearbook": {
      return {
        text: "年度微年鉴会用真实记录生成：第一场会的议题、最激烈的一次争吵、最感人的一次让步，以及这一年社区一起完成的事。可以打印，也可以直接做成手机长图。",
        cards: [
          {
            id: "yearbook-entry",
            tone: "calm",
            icon: "📖",
            title: "社区年度微年鉴",
            detail: "不是工作总结，是这一年邻里一起走过的证据。",
            primary: { label: "打开微年鉴", action: "link", target: "/console/yearbook" },
          },
        ],
        suggestions: ["帮我准备交接报告", "这个月共识率怎么样？"],
      };
    }
    case "issues": {
      return {
        text: `目前有 ${briefing.active_issues} 个议题正在进行，其中 ${briefing.dying_issues.length} 个超过 72 小时静默；已归档 ${briefing.closed_total} 个，其中 ${briefing.closed_consensus} 个是有共识结案。`,
        cards: [pick("dying")].filter((card): card is CommandCard => Boolean(card)),
        suggestions: ["哪些议题快沉了？", "这个月共识率怎么样？"],
      };
    }
    case "cockpit": {
      return {
        text: `近 28 天社区共产生 ${briefing.month_messages} 条真实发言。您可以打开社区健康驾驶舱看话题词频、情绪热力与化解漏斗。`,
        cards: [
          {
            id: "cockpit-entry",
            tone: "info",
            icon: "📊",
            title: "社区健康驾驶舱",
            detail: "话题词频、情绪热力图、化解漏斗，全部可追溯到原话。",
            primary: { label: "打开驾驶舱", action: "navigate", target: "cockpit" },
          },
        ],
        suggestions: ["哪些议题快沉了？", "打开全息大屏"],
      };
    }
    case "handover": {
      return {
        text: "交接报告会基于真实数据生成：敏感议题、关键人物、历史卡点、未收尾任务。它不是评价谁，而是让下一任少踩坑。",
        cards: [
          {
            id: "handover-entry",
            tone: "calm",
            icon: "🗂️",
            title: "《新主任避坑指南》",
            detail: "可打印、可交接签字，内容全部来自本社区真实记录。",
            primary: { label: "生成并查看", action: "link", target: "/console/handover" },
          },
        ],
        suggestions: ["这个月共识率怎么样？", "哪些议题快沉了？"],
      };
    }
    case "dashboard": {
      return {
        text: "全息大屏专为会议室电视设计：左侧实时议事动态，中间热力轮播，右侧本月共识达成率仪表盘。",
        cards: [
          {
            id: "dashboard-entry",
            tone: "info",
            icon: "🖥️",
            title: "基层治理全息大屏",
            detail: "建议全屏投屏，按 F11 进入浏览器全屏。",
            primary: { label: "打开大屏", action: "link", target: "/console/dashboard" },
          },
        ],
        suggestions: ["这个月共识率怎么样？", "帮我准备交接报告"],
      };
    }
    case "export": {
      return {
        text: "数据导出仍然保留，但不再占一个 Tab。需要向街道办汇报时，我可以直接把议题、共识、任务与审计记录打包。",
        cards: [
          {
            id: "export-entry",
            tone: "info",
            icon: "📤",
            title: "导出社区治理数据",
            detail: "包含议题池、谈拢卡、任务清单与审计日志，适合汇报留档。",
            primary: { label: "去导出", action: "navigate", target: "export" },
          },
        ],
        suggestions: ["打开全息大屏", "这个月共识率怎么样？"],
      };
    }
    case "community": {
      return {
        text: "社区公告、邻居互助和金点子都在社区动态页。金点子点赞满 10 人后，可以一键升级为正式议题。",
        cards: [
          {
            id: "community-entry",
            tone: "info",
            icon: "📣",
            title: "社区动态",
            detail: "发公告、发互助、发金点子，居民的点子可以直接变成议题。",
            primary: { label: "去社区动态", action: "link", target: "/community" },
          },
        ],
        suggestions: ["今天有什么要我处理的？", "哪些议题快沉了？"],
      };
    }
    case "settings": {
      return {
        text: "治理台只保留「系统设置」作为基础配置入口，其余功能都通过这里的对话和卡片唤出。",
        cards: [
          {
            id: "settings-entry",
            tone: "info",
            icon: "⚙️",
            title: "系统设置",
            detail: "小区名称、简介、标签、模型与通知偏好都在这里。",
            primary: { label: "打开设置", action: "navigate", target: "settings" },
          },
        ],
        suggestions: ["今天有什么要我处理的？", "有兑换要核销吗？"],
      };
    }
    default: {
      const summary =
        briefing.dying_issues.length > 0
          ? `今天最急的是 ${briefing.dying_issues.length} 个静默超过 72 小时的议题。`
          : briefing.pending_kb + briefing.pending_redemptions > 0
            ? `今天有 ${briefing.pending_kb} 条知识待核实、${briefing.pending_redemptions} 笔兑换待核销。`
            : "今天没有紧急待办，社区运行平稳。";
      return {
        text: `我是主任助手。${summary}您可以直接说「催办」「审核」「核销」「交接」「大屏」，我用卡片带您过去。`,
        cards: proactive.slice(0, 3),
        suggestions: SUGGESTIONS,
      };
    }
  }
}

export function greeting(briefing: GovernanceBriefing): string {
  const hour = new Date().getHours();
  const period = hour < 6 ? "凌晨" : hour < 12 ? "上午" : hour < 18 ? "下午" : "晚上";
  const urgent = briefing.dying_issues.length;
  const place = briefing.community_name || "咱们社区";
  if (urgent > 0) return `${place}${period}好，主任。有 ${urgent} 个议题正在变冷，我先帮您盯着。`;
  if (briefing.pending_kb + briefing.pending_redemptions > 0) {
    return `${place}${period}好，主任。有 ${briefing.pending_kb} 条知识待核实、${briefing.pending_redemptions} 笔兑换待核销。`;
  }
  return `${place}${period}好，主任。今天社区运行平稳，有新情况我会第一时间推给您。`;
}
