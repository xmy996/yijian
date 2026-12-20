import { chatJsonDetailed } from "./llm.ts";

/** 缺席的利益相关方：在方案生成后强制补一刀，防止“在场的人”把成本转嫁给没来的人。 */
export interface NpcVoice {
  role: string;
  stance: string;
  concern: string;
  question: string;
  risks: string[];
}

export function fallbackNpcVoice(templateType: string | null, title: string): NpcVoice {
  const key = `${templateType ?? ""} ${title}`;
  if (/电梯|elevator/.test(key)) {
    return {
      role: "物业维修师傅",
      stance: "不反对装电梯，但担心后续没人管",
      concern: "方案只谈了建设分摊，没有写清十年后的维保、年检和故障停梯责任，物业可能被迫兜底。",
      question: "如果第五年电梯大修要花 8 万，这笔钱从哪出？写进方案了吗？",
      risks: ["维保责任空转", "低层长期补偿没有退出机制"],
    };
  }
  if (/停车|车位|parking/.test(key)) {
    return {
      role: "隔壁楼没有车的住户",
      stance: "暂不表态，但担心公共空间被少数人长期占用",
      concern: "固定车位一旦分完，后来买车的年轻家庭和访客将无处停车，公共收益也可能不透明。",
      question: "车位收益每年怎么公示？没有车的住户能分到多少？",
      risks: ["公共资源私有化", "收益分配不透明"],
    };
  }
  return {
    role: "未来接手的买家",
    stance: "不在场，但会承担方案的长尾成本",
    concern: "方案只解决眼下几个人的分歧，没有写清责任如何随房屋买卖转移。",
    question: "如果房东把房子卖了，新业主还要不要继续执行今天的约定？",
    risks: ["责任随产权转移不清", "后来者被动接受旧约定"],
  };
}

/** 调模型生成更贴合议题的第三方意见；失败时回落到模板，保证方案生成永远有这一刀。 */
export async function generateNpcVoice(
  input: {
    templateType: string | null;
    title: string;
    bundleLabels: string[];
    positions: string[];
  },
  communityId?: string
): Promise<{ voice: NpcVoice; source: "llm" | "rule_fallback"; reason: string | null }> {
  const fallback = fallbackNpcVoice(input.templateType, input.title);
  const result = await chatJsonDetailed(
    "你是社区议事中的缺席利益相关方模拟器。只代表没有到场、但会被方案影响的一方提出尖锐而具体的风险问题，不替任何人投票，不宣布谁对谁错。输出 JSON：{\"role\":\"角色\",\"stance\":\"一句话立场\",\"concern\":\"具体担忧\",\"question\":\"追问一句\",\"risks\":[\"风险1\",\"风险2\"]}。",
    `议题：${input.title}\n类型：${input.templateType ?? "通用"}\n已生成方案：${input.bundleLabels.join("、") || "暂无"}\n在场立场：${input.positions.slice(0, 6).join("；") || "暂无"}\n请选择一个最容易被忽略的第三方角色（如物业、隔壁楼住户、未来买家、租户），指出方案可能转嫁给他们的成本。`,
    undefined,
    communityId
  );
  if (!result.data) {
    return { voice: fallback, source: "rule_fallback", reason: result.notice ?? result.error };
  }
  const data = result.data;
  const risks = Array.isArray(data.risks) ? data.risks.filter((item): item is string => typeof item === "string").slice(0, 3) : [];
  const voice: NpcVoice = {
    role: typeof data.role === "string" ? data.role.slice(0, 30) : fallback.role,
    stance: typeof data.stance === "string" ? data.stance.slice(0, 80) : fallback.stance,
    concern: typeof data.concern === "string" ? data.concern.slice(0, 220) : fallback.concern,
    question: typeof data.question === "string" ? data.question.slice(0, 140) : fallback.question,
    risks: risks.length > 0 ? risks : fallback.risks,
  };
  if (!voice.concern || !voice.question) {
    return { voice: fallback, source: "rule_fallback", reason: "模型返回内容不完整" };
  }
  return { voice, source: "llm", reason: null };
}
