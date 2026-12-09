import { chatJsonDetailed } from "./llm.ts";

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
      headline: "A 小区加装电梯：把“反对”拆成三个可交换条件",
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
      headline: "B 小区停车位：先分“临时”，再谈“固定”",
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

export async function generateRoadmap(
  input: {
    templateType: string | null;
    title: string;
    cases: Array<{ title: string; content: string }>;
  },
  communityId?: string
): Promise<{ roadmap: IcebreakerRoadmap; source: "llm" | "rule_fallback"; reason: string | null }> {
  const fallback = fallbackRoadmap(input.templateType, input.title);
  if (input.cases.length === 0) {
    return { roadmap: fallback, source: "rule_fallback", reason: "知识库暂无可溯源案例，使用通用谈判路线图" };
  }
  const result = await chatJsonDetailed(
    "你是社区谈判案例的解构者。根据给定案例，提炼一条可借鉴的“利益妥协路线图”，不要编造案例中不存在的事实，不宣布谁对谁错。输出 JSON：{\"headline\":\"案例标题\",\"deadlock\":\"当时的死结\",\"steps\":[{\"action\":\"做法\",\"detail\":\"具体数字或条件\"}],\"takeaway\":\"一句可迁移的经验\"}。steps 必须是 3 步。",
    `当前议题：${input.title}\n类型：${input.templateType ?? "通用"}\n参考案例：\n${input.cases
      .map((item, index) => `${index + 1}. ${item.title}\n${item.content.slice(0, 500)}`)
      .join("\n\n")}`,
    undefined,
    communityId
  );
  if (!result.data) {
    return { roadmap: fallback, source: "rule_fallback", reason: result.error };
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
    return { roadmap: fallback, source: "rule_fallback", reason: "模型返回的路线图不完整" };
  }
  return {
    roadmap: {
      headline: typeof data.headline === "string" ? data.headline.slice(0, 80) : fallback.headline,
      deadlock: typeof data.deadlock === "string" ? data.deadlock.slice(0, 200) : fallback.deadlock,
      steps,
      takeaway: typeof data.takeaway === "string" ? data.takeaway.slice(0, 160) : fallback.takeaway,
    },
    source: "llm",
    reason: null,
  };
}
