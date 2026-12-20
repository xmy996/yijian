import { chatJsonDetailed } from "./llm.ts";
import { providerFromOutcome, type AgentReplyProvider } from "./agent-source.ts";

export interface CommunityMemory {
  title: string;
  poem: string;
  closing: string;
  source?: "llm" | "rule_fallback";
  provider?: AgentReplyProvider;
  notice?: string | null;
}

export function fallbackCommunityMemory(input: {
  title: string;
  days: number;
  hasConsensus: boolean;
}): CommunityMemory {
  const days = Math.max(1, input.days);
  return {
    title: input.hasConsensus ? "我们把这件事谈拢了" : "这一次，我们把话说开了",
    poem: `为了「${input.title}」，邻居们谈了 ${days} 天。有人坚持，有人让步，最后留下的不是输赢，而是一条可以继续往下走的路。`,
    closing: "社区不是没有分歧，而是愿意把分歧摆到桌面上，一起想办法。",
  };
}

export async function generateCommunityMemory(
  input: {
    title: string;
    days: number;
    hasConsensus: boolean;
    minorityCount: number;
    stageNote?: string | null;
  },
  communityId?: string
): Promise<CommunityMemory> {
  const fallback = fallbackCommunityMemory(input);
  const result = await chatJsonDetailed(
    "你是社区记忆的记录者。根据一次社区议事的结果，写一段克制、温暖、不煽情的社区大事记。不要宣布谁对谁错，不要虚构未发生的事实。输出 JSON：{\"title\":\"短标题\",\"poem\":\"80-120字的大事记\",\"closing\":\"一句给社区的话\"}。",
    `议题：${input.title}\n持续：${input.days} 天\n是否达成共识：${input.hasConsensus ? "是" : "否"}\n未采纳的少数意见数量：${input.minorityCount}\n补充：${input.stageNote ?? "无"}`,
    undefined,
    communityId
  );
  if (!result.data) {
    return {
      ...fallback,
      source: "rule_fallback",
      provider: "rule",
      notice: result.notice ?? result.error ?? "生成模型暂不可用，已使用规则版大事记",
    };
  }
  const data = result.data;
  return {
    title: typeof data.title === "string" ? data.title.slice(0, 40) : fallback.title,
    poem: typeof data.poem === "string" ? data.poem.slice(0, 300) : fallback.poem,
    closing: typeof data.closing === "string" ? data.closing.slice(0, 120) : fallback.closing,
    source: "llm",
    provider: providerFromOutcome(result.source),
    notice: null,
  };
}
