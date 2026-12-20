import { chatJsonDetailed } from "./llm.ts";
import { providerFromOutcome, type AgentReplyProvider } from "./agent-source.ts";

/** 他山之石：把案例从“发生过什么”升级成“他们怎么一步步谈拢”。 */
export interface RoadmapStep {
  action: string;
  detail: string;
}

export interface IcebreakerRoadmap {
  headline: string;
  deadlock: string;
  steps: RoadmapStep[];
  takeaway: string;
}

export function fallbackRoadmap(templateType: string | null, title: string): IcebreakerRoadmap {
  const key = `${templateType ?? ""} ${title}`;
  if (/电梯|elevator/.test(key)) {
    return {
      headline: "相似社区加装电梯：把“反对”拆成三个可交换条件",
      deadlock: "高层嫌贵、低层怕挡光，连续两次业主会都没过三分之二。",
      steps: [
        { action: "高层多出 2 万元", detail: "六楼、五楼按 1.4 和 1.2 的系数分摊，把总价缺口补上。" },
        { action: "一层免交 5 年物业费", detail: "用物业费减免替代一次性现金补偿，低层更容易接受。" },
        { action: "电梯公司书面降噪", detail: "把夜间停梯、井道隔音和 10 年维保写进合同附件。" },
      ],
      takeaway: "不是让一方认输，而是把“钱、安静、以后谁修”分成三张牌交换。",
    };
  }
  if (/停车|车位|parking/.test(key)) {
    return {
      headline: "相似社区停车位：先分“临时”，再谈“固定”",
      deadlock: "老住户要固定车位，新住户要求每年重抽，双方都不肯退。",
      steps: [
        { action: "先划 20% 访客车位", detail: "任何方案都不能把临时停车需求挤掉。" },
        { action: "固定车位一年一抽", detail: "老住户首年优先，之后全体按户抽签。" },
        { action: "收益每季度公示", detail: "车位收益进入公共账户，优先补贴无车住户的公共维修。" },
      ],
      takeaway: "先解决“谁都不能被完全排除”，再谈具体分配比例。",
    };
  }
  return {
    headline: "相似社区的共同做法：先补信息，再谈让步",
    deadlock: "双方对事实和成本的估计完全不同，越吵越觉得对方不讲理。",
    steps: [
      { action: "把账算清", detail: "把总费用、分摊系数和长期维护费写成一张公开表。" },
      { action: "给受影响方一个可验证的补偿", detail: "补偿与施工进度挂钩，而不是一次性口头承诺。" },
      { action: "约定复盘时间", detail: "执行三个月后回来看效果，保留调整空间。" },
    ],
    takeaway: "可借鉴的是谈判顺序，不是照抄别人的数字。",
  };
}

export interface RoadmapResult {
  roadmap: IcebreakerRoadmap;
  source: "llm" | "rule_fallback";
  provider: AgentReplyProvider;
  reason: string | null;
}

/**
 * 冷启动建议 / 他山之石路线图：LLM 优先，规则兜底。
 * 即使知识库暂无可溯源案例，也先让模型基于当前议题与社区上下文给出通用的谈判顺序，
 * 并明确禁止编造案例；模型失败时才回落规则模板并标注来源。
 */
export async function generateRoadmap(
  input: {
    templateType: string | null;
    title: string;
    cases: Array<{ title: string; content: string }>;
    contextBlock?: string;
  },
  communityId?: string
): Promise<RoadmapResult> {
  const fallback = fallbackRoadmap(input.templateType, input.title);
  const casesBlock =
    input.cases.length > 0
      ? `参考案例：\n${input.cases
          .map((item, index) => `${index + 1}. ${item.title}\n${item.content.slice(0, 500)}`)
          .join("\n\n")}`
      : "参考案例：暂无可溯源案例。不要编造具体案例、小区名、人名或数字，只给通用谈判顺序与可验证条件，需要具体数字处保留 XX 占位。";

  const result = await chatJsonDetailed(
    [
      "你是社区谈判案例的解构者。根据给定案例与当前上下文，提炼一条可借鉴的“利益妥协路线图”。",
      "铁律：不编造案例中不存在的事实，不宣布谁对谁错，不评价任何一方，不引用其它小区的真实人名或议题标题。",
      '输出 JSON：{"headline":"路线图标题","deadlock":"当时的死结","steps":[{"action":"做法","detail":"具体条件或占位"}],"takeaway":"一句可迁移的经验"}。steps 必须是 3 步。',
    ].join("\n"),
    [
      input.contextBlock ?? "",
      `当前议题：${input.title}`,
      `类型：${input.templateType ?? "通用"}`,
      casesBlock,
      "请结合当前社区与议题语境生成路线图，只返回 JSON。",
    ]
      .filter(Boolean)
      .join("\n\n"),
    AbortSignal.timeout(15000),
    communityId
  );

  if (!result.data) {
    return {
      roadmap: fallback,
      source: "rule_fallback",
      provider: "rule",
      reason: result.notice ?? result.error ?? "生成模型暂不可用，已使用通用谈判路线图",
    };
  }
  const data = result.data;
  const steps = Array.isArray(data.steps)
    ? data.steps
        .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === "object"))
        .map((item) => ({ action: String(item.action ?? "").slice(0, 60), detail: String(item.detail ?? "").slice(0, 160) }))
        .filter((item) => item.action && item.detail)
        .slice(0, 4)
    : [];
  if (steps.length < 2) {
    return { roadmap: fallback, source: "rule_fallback", provider: "rule", reason: "模型返回的路线图不完整" };
  }
  return {
    roadmap: {
      headline: typeof data.headline === "string" ? data.headline.slice(0, 80) : fallback.headline,
      deadlock: typeof data.deadlock === "string" ? data.deadlock.slice(0, 200) : fallback.deadlock,
      steps,
      takeaway: typeof data.takeaway === "string" ? data.takeaway.slice(0, 160) : fallback.takeaway,
    },
    source: "llm",
    provider: providerFromOutcome(result.source),
    reason: null,
  };
}
