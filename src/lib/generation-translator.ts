/**
 * 第五十六阶段：跨代际 / 跨角色「AI 翻译官」的纯函数层。
 *
 * 私域翻译：把对方的冲话翻译成“可能的担心”，只做猜测、不下结论，也不教用户操控对方。
 * 公域总结：把双方诉求并列呈现，给一个双方都能下台阶的折中建议，不评判谁对谁错。
 */

export interface TranslationResult {
  literal: string;
  subtext: string;
  core_need: string;
  suggested_reply: string;
  avoid: string;
  confidence: "high" | "medium" | "low";
  source: "rules" | "ai";
  disclaimer: string;
}

export const TRANSLATION_DISCLAIMER = "这只是基于用词的猜测，不是读心术。最终怎么理解，请您结合对邻居的了解自行判断。";

export interface BridgePerspective {
  label: string;
  need: string;
  concern: string;
}

export interface BridgeSummary {
  title: string;
  side_a: BridgePerspective;
  side_b: BridgePerspective;
  common_ground: string;
  compromise: string;
  facts: string[];
  caution: string;
}

interface Rule {
  keywords: string[];
  subtext: string;
  coreNeed: string;
  reply: string;
  avoid: string;
  confidence: TranslationResult["confidence"];
}

const RULES: Rule[] = [
  {
    keywords: ["浪费", "不懂节约", "败家", "乱花钱", "私有化", "占便宜", "白占"],
    subtext: "他可能不是针对你这个人，而是担心公共资源被少数人占用，或者钱花了却没看到效果。",
    coreNeed: "希望公共资源的使用有边界、可监督，别让老实人吃亏。",
    reply:
      "我理解您担心的是大家的钱和公共空间被少数人占了。咱们先把使用规则、费用明细和监督方式写清楚，再看具体怎么用，您看行吗？",
    avoid: "别说「您观念落后」或「这都是为了大家好」，这类话会让他觉得被绕过去了。",
    confidence: "medium",
  },
  {
    keywords: ["程序", "规矩", "流程", "合法", "法条", "依据", "公示", "投票", "签字"],
    subtext: "他更在意的可能不是结果，而是这件事有没有按规矩来、自己有没有被尊重。",
    coreNeed: "程序正当、信息透明，自己的意见被正式记录。",
    reply: "您说得对，程序得先走扎实。我们把依据、公示和表决过程一条条摆出来，您帮我们看看哪里还不合规。",
    avoid: "别跳过流程直接谈方案，也别用「大家都同意了」压他。",
    confidence: "high",
  },
  {
    keywords: ["吵", "噪音", "睡不着", "安全", "消防", "危险", "孩子", "老人"],
    subtext: "他担心的是休息和安全，情绪冲是因为觉得这事一直没人管。",
    coreNeed: "先解决最直接的安全或休息问题，再谈长期方案。",
    reply: "您担心的安全和休息问题，我们先把最急的一条处理掉，比如先定时间段、先清通道。长期方案再慢慢谈，您看这样行吗？",
    avoid: "别急着解释「不会有多大事」，先承认他的担心是真实的。",
    confidence: "high",
  },
  {
    keywords: ["不公平", "凭什么", "偏心", "关系户", "暗箱", "内定"],
    subtext: "他可能觉得自己被排除在外，怕这次又是少数人说了算。",
    coreNeed: "被平等对待，规则对所有人一致。",
    reply: "您担心的是规则不公平。我们把标准、名额和计算方式全部公开，任何人都能核对，发现问题随时提。",
    avoid: "别用「你想多了」否定他的感受，也别承诺你个人给不了的特殊照顾。",
    confidence: "high",
  },
  {
    keywords: ["年轻人", "老年人", "老人", "小伙子", "小姑娘", "这代人", "老一辈"],
    subtext: "他可能感到自己的经验没被听见，或者担心生活方式被强行改变。",
    coreNeed: "被尊重、被需要，而不是被当成需要被教育的一方。",
    reply: "您经历的事比我们多，这件事想先听听您的经验。我们把年轻人的顾虑也摆出来，一起找个两边都能接受的办法。",
    avoid: "别说「时代不同了」或「您不懂」，这会直接把对话关掉。",
    confidence: "medium",
  },
];

const GENERIC: Rule = {
  keywords: [],
  subtext: "他可能只是想把担心说清楚，但用词比较冲。先别急着对号入座。",
  coreNeed: "被听见、被认真回应，而不是被说服。",
  reply:
    "我先复述一下您的意思，您看我理解得对不对：您担心的是……如果不对，您纠正我。咱们把最核心的一条先聊清楚。",
  avoid: "别急着解释、反驳或搬出规定，先让他把话说完。",
  confidence: "low",
};

/** 规则版翻译：即使模型不可用，也能给出不冒犯、不操控的沟通建议。 */
export function buildRuleTranslation(message: string, author?: string): TranslationResult {
  const text = (message ?? "").trim();
  const matched = RULES.find((rule) => rule.keywords.some((keyword) => text.includes(keyword))) ?? GENERIC;
  const name = (author ?? "").trim();
  return {
    literal: text ? `他说的原话是：「${text.slice(0, 120)}」` : "这句话里没有足够的信息。",
    subtext: matched.subtext,
    core_need: matched.coreNeed,
    suggested_reply: name ? `${name}，${matched.reply}` : matched.reply,
    avoid: matched.avoid,
    confidence: matched.confidence,
    source: "rules",
    disclaimer: TRANSLATION_DISCLAIMER,
  };
}

function str(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

/** 把模型返回的 JSON 收敛成固定结构，缺字段时用规则版补齐，避免前端空白。 */
export function normalizeTranslation(raw: unknown, message: string, author?: string): TranslationResult {
  const fallback = buildRuleTranslation(message, author);
  const value = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const confidence = ["high", "medium", "low"].includes(str(value.confidence))
    ? (str(value.confidence) as TranslationResult["confidence"])
    : fallback.confidence;
  return {
    literal: str(value.literal) || fallback.literal,
    subtext: str(value.subtext) || fallback.subtext,
    core_need: str(value.core_need) || fallback.core_need,
    suggested_reply: str(value.suggested_reply) || fallback.suggested_reply,
    avoid: str(value.avoid) || fallback.avoid,
    confidence,
    source: "ai",
    disclaimer: TRANSLATION_DISCLAIMER,
  };
}

export interface BridgeInput {
  messages: Array<{ author: string; body: string; stance?: string }>;
  positions: string[];
}

/** 规则版公域总结：并列呈现两种担心，不点名、不裁对错。 */
export function buildRuleBridge(input: BridgeInput): BridgeSummary {
  const speak = input.messages.filter((message) => message.body.trim().length > 0);
  const supporters = speak.filter((message) => message.stance === "support");
  const opponents = speak.filter((message) => message.stance === "oppose");
  const aBody = opponents[0]?.body ?? input.positions[0] ?? "希望先把风险讲清楚，再决定要不要做。";
  const bBody = supporters[0]?.body ?? input.positions[1] ?? "希望事情能往前推进，别一直拖着。";

  return {
    title: "把话说开：这件事其实卡在哪",
    side_a: {
      label: "更谨慎的一方",
      need: "先确认风险可控、代价可承受，再往前走。",
      concern: aBody.slice(0, 100),
    },
    side_b: {
      label: "更想推进的一方",
      need: "希望尽快看到可执行的方案，而不是无限期讨论。",
      concern: bBody.slice(0, 100),
    },
    common_ground: "双方都希望这件事有个结果，也都不希望自己被忽略。",
    compromise:
      "先不谈最终方案，先把「谁受影响、谁承担、什么时候复盘」三件事写成一张表；填完再决定下一步。",
    facts: ["受影响范围与人数", "费用或代价的明细", "可接受的试行期限"],
    caution: "以上总结只整理公开表达，不代表任何一方已经同意；最终方案仍需本人确认。",
  };
}

export function normalizeBridge(raw: unknown, fallback: BridgeSummary): BridgeSummary {
  const value = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const side = (input: unknown, base: BridgePerspective): BridgePerspective => {
    const item = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
    return {
      label: str(item.label) || base.label,
      need: str(item.need) || base.need,
      concern: str(item.concern) || base.concern,
    };
  };
  return {
    title: str(value.title) || fallback.title,
    side_a: side(value.side_a, fallback.side_a),
    side_b: side(value.side_b, fallback.side_b),
    common_ground: str(value.common_ground) || fallback.common_ground,
    compromise: str(value.compromise) || fallback.compromise,
    facts: Array.isArray(value.facts)
      ? (value.facts as unknown[]).filter((item): item is string => typeof item === "string" && Boolean(item.trim())).slice(0, 5)
      : fallback.facts,
    caution: str(value.caution) || fallback.caution,
  };
}
