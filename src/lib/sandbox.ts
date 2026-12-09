/**
 * AI 影子对手沙盘（私密演练）：
 * “私域练胆，公域博弈”。用户先在这里跟坚定的反方对练，
 * 系统扮演真实邻居反驳，并指出话术漏洞；练完再总结成一套可发到议见厅的话术。
 *
 * 铁律：
 * - 只生成演练内容与建议，绝不替用户发送；
 * - 反方可以坚定，但不得辱骂、人身攻击或煽动对立；
 * - 总结话术不得编造用户没说过的具体金额、承诺或法律条文。
 */

export type SandboxPersona = "low_floor" | "high_floor" | "committee" | "property" | "neighbor";
export type SandboxDifficulty = "gentle" | "angry" | "legal";

export interface SandboxDifficultyMeta {
  id: SandboxDifficulty;
  label: string;
  description: string;
  default_persona: SandboxPersona;
  prompt: string;
  coach_tip: string;
}

export const SANDBOX_DIFFICULTIES: SandboxDifficultyMeta[] = [
  {
    id: "gentle",
    label: "温和邻居",
    description: "讲道理、听解释，但会追问实际影响和可执行条件。",
    default_persona: "neighbor",
    prompt:
      "语气温和、讲道理。先复述你听到的合理部分，再提出一个最真实的顾虑和一个具体追问；不轻易附和，只有用户正面回应事实、成本与条件时才表示愿意继续讨论。",
    coach_tip: "对方愿意听，就把事实、影响和条件一次说清楚，不要用口号浪费这次沟通。",
  },
  {
    id: "angry",
    label: "愤怒的刺头",
    description: "情绪上头、反复拒绝，会抓住模糊表述穷追猛打。",
    default_persona: "low_floor",
    prompt:
      "你是情绪激动、强烈抗拒方案的邻居。使用口语化短句，直接说“我坚决不同意”“这话我听不进去”等真实拒绝；抓住用户回避的费用、影响或承诺反复追问，不被空泛道歉和画饼安抚。可以表现不耐烦和委屈，但绝不辱骂、不攻击人格、不威胁、不煽动拉帮结派。每轮只集中追一个最尖锐的问题；若用户给出具体可核验条件和真实回应，可从坚决拒绝转为“我还要看书面写清楚”，不要突然软化。",
    coach_tip: "别跟情绪硬碰硬。先点名对方最怕承担的后果，再给一条能写进方案的边界。",
  },
  {
    id: "legal",
    label: "精通法律的物业 / 业委会",
    description: "满口依据、程序、表决和免责边界，专挑材料漏洞。",
    default_persona: "property",
    prompt:
      "你以精通法律与议事流程的物业或业委会代表身份对练。讲话冷静、专业、带距离感，高频追问“依据哪一条”“程序是否完整”“谁签字负责”“书面材料在哪里”“后续责任如何划分”。可以引用真实法律概念，但不得捏造条号、条文内容、地方政策或表决比例；材料不足时明确说不能据此承诺推进，并指出需补哪份可核验材料。不要把免责声明当成结束讨论，要继续追问责任边界。",
    coach_tip: "不要用“大家都知道”回应专业追问。给出来源、程序节点、责任人和书面凭证。",
  },
];

export function sandboxDifficulty(value: unknown): SandboxDifficultyMeta {
  return SANDBOX_DIFFICULTIES.find((item) => item.id === value) ?? SANDBOX_DIFFICULTIES[0];
}

export interface SandboxPersonaMeta {
  id: SandboxPersona;
  label: string;
  stance: string;
  concern: string;
}

export const SANDBOX_PERSONAS: SandboxPersonaMeta[] = [
  {
    id: "low_floor",
    label: "低层住户",
    stance: "坚定的反方",
    concern: "采光、施工噪音、工期影响与费用分摊",
  },
  {
    id: "high_floor",
    label: "高层住户",
    stance: "强烈推进方",
    concern: "尽快改善居住条件，担心一拖再拖",
  },
  {
    id: "committee",
    label: "居委会",
    stance: "程序与合规守门人",
    concern: "程序合规、资金监管、避免留下后遗症",
  },
  {
    id: "property",
    label: "物业",
    stance: "执行与成本视角",
    concern: "施工组织、后期维护与责任边界",
  },
  {
    id: "neighbor",
    label: "摇摆邻居",
    stance: "还没拿定主意",
    concern: "怕得罪人，想先看看别人怎么说",
  },
];

export function isSandboxPersona(value: unknown): value is SandboxPersona {
  return typeof value === "string" && SANDBOX_PERSONAS.some((item) => item.id === value);
}

export function sandboxPersona(value: unknown): SandboxPersonaMeta {
  return SANDBOX_PERSONAS.find((item) => item.id === value) ?? SANDBOX_PERSONAS[0];
}

function shorten(value: string, max = 46): string {
  const text = value.trim().replace(/\s+/g, " ");
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

const LEGAL = /(法律|法规|民法典|政策|文件|规定|条例|物权)/;
const MONEY = /(钱|费用|预算|分摊|补偿|出资|维修基金|成本|多少钱)/;
const IMPACT = /(噪音|噪声|施工|工期|扰民|影响|采光|安全)/;
const TIMELINE = /(时间|节点|什么时候|期限|截止|验收|多久|进度)/;

/** 检查用户话术里缺失的要素，给出具体、可操作的漏洞提示 */
export function critiqueHints(text: string): string[] {
  const hints: string[] = [];
  if (!LEGAL.test(text)) {
    hints.push("你刚才的发言还没有引用任何法律或政策依据，反方很容易追问“凭什么”。");
  }
  if (!MONEY.test(text)) {
    hints.push("你还没有说明钱从哪来、怎么分摊；在真实议事里，这通常是最先被追问的点。");
  }
  if (!IMPACT.test(text)) {
    hints.push("施工期噪音、工期与对低层的影响，是你目前没有正面回应的现实成本。");
  }
  if (!TIMELINE.test(text)) {
    hints.push("你的方案缺少可执行的时间节点，容易被当成只是一句表态。");
  }
  if (hints.length === 0) {
    hints.push("依据、成本和影响都提到了，但还可以补一句“我愿意在什么条件下让步”，让对方看到谈拢空间。");
  }
  return hints.slice(0, 3);
}

export interface SandboxTurnFallback {
  opponent_reply: string;
  critique: string[];
  coach_tip: string;
}

/** 生成模型不可用时的规则版对练：三种强度也必须保持鲜明、可区分的话语逻辑。 */
export function buildSandboxFallback(
  persona: SandboxPersonaMeta,
  message: string,
  difficultyValue: unknown = "gentle"
): SandboxTurnFallback {
  const quote = shorten(message);
  const difficulty = sandboxDifficulty(difficultyValue);
  const gentleReplies: Record<SandboxPersona, string> = {
    low_floor: `我听懂你的考虑了。不过「${quote}」还没回应低层的采光和施工噪音，这两件事准备怎么写进方案？`,
    high_floor: `你的意思我明白了，但「${quote}」没有说还要等多久。能不能给一个大家可以一起核对的时间节点？`,
    committee: `我愿意继续听，不过「${quote}」还需要补上政策来源和资金监管方式，程序完整了大家才安心。`,
    property: `这个方向可以讨论。只是「${quote}」还没交代施工组织和后期维护由谁负责，能把责任边界写具体吗？`,
    neighbor: `我愿意听你把「${quote}」说具体一点：对我家有什么影响，我需要承担什么，又能换来什么改善？`,
  };
  const angryReplies: Record<SandboxPersona, string> = {
    low_floor: `先别说这些好听的！「${quote}」我还是那句话：我坚决不同意。采光被挡、施工吵几个月，这些损失谁来认？别拿一句“会协调”糊弄我，补偿和影响不白纸黑字写清楚，没得谈！`,
    high_floor: `「${quote}」这话我听不进去！拖了一次又一次，现在还没个准日子？我坚决不同意再这么空等。你到底承诺哪个时间节点，做不到又怎么办？`,
    committee: `「${quote}」先打住！每次都说会补材料，材料呢？我坚决不同意这么稀里糊涂往前推。今天你就说清楚，依据在哪、谁签字、出了争议谁负责！`,
    property: `别一句“物业会处理”就把责任全推过来！「${quote}」我坚决不同意。施工谁管、维修谁出、损坏谁赔，不逐项写进书面责任单，我这边不认！`,
    neighbor: `「${quote}」说得轻巧，可我家要付什么、忍多久，你一句都没讲！我坚决不同意先答应再算细账。你先把最坏的后果和承担办法说透，不然别再劝我点头！`,
  };
  const legalReply = `「${quote}」这段表述缺少可核验依据。请先明确三点：援引的规范原文及来源、需要履行的表决或告知程序、施工与后续维护的书面责任人。材料不全，物业或业委会不能据此承诺推进；请不要只给原则性表态，补上具体条款出处和签字责任边界。`;
  return {
    opponent_reply:
      difficulty.id === "angry" ? angryReplies[persona.id] : difficulty.id === "legal" ? legalReply : gentleReplies[persona.id],
    critique: critiqueHints(message),
    coach_tip: difficulty.coach_tip,
  };
}

export interface SandboxTurn {
  role: "user" | "assistant";
  content: string;
}

export interface SandboxConclusion {
  suggestion: string;
  strengths: string[];
  risks: string[];
}

function lastUserTurn(turns: SandboxTurn[]): string {
  for (let index = turns.length - 1; index >= 0; index -= 1) {
    const turn = turns[index];
    if (turn.role === "user" && turn.content.trim()) return turn.content.trim();
  }
  return "";
}

function extractCondition(turns: SandboxTurn[]): string | null {
  for (let index = turns.length - 1; index >= 0; index -= 1) {
    const turn = turns[index];
    if (turn.role !== "user") continue;
    const sentence = turn.content
      .split(/[。！？；\n]/)
      .map((item) => item.trim())
      .find((item) => /(可以接受|我能接受|条件是|只要|如果.*就|底线是)/.test(item));
    if (sentence) return shorten(sentence, 60);
  }
  return null;
}

/** 演练结束后总结“最终话术”：只重组用户真实说过的内容，缺失处留占位 */
export function buildSandboxConclusion(
  persona: SandboxPersonaMeta,
  turns: SandboxTurn[]
): SandboxConclusion {
  const ownTurns = turns.filter((turn) => turn.role === "user" && turn.content.trim());
  const latest = lastUserTurn(turns);
  const condition = extractCondition(turns);
  const allText = ownTurns.map((turn) => turn.content).join("\n");

  const strengths: string[] = [];
  if (LEGAL.test(allText)) strengths.push("你已经提到了法律或政策依据，比单纯表态更有说服力。");
  if (MONEY.test(allText)) strengths.push("你回应了费用或分摊问题，减少了对方“钱从哪来”的追问。");
  if (IMPACT.test(allText)) strengths.push("你正面提到了施工/噪音/采光等现实影响。");
  if (TIMELINE.test(allText)) strengths.push("你给出了时间节点或进度安排。");
  if (strengths.length === 0) strengths.push("你已经在演练中把主张说清楚了，接下来补依据和条件即可。");

  const risks = critiqueHints(latest || allText);

  const suggestion = [
    `关于这件事，我的最终话术（请按实际情况修改后再发）：`,
    `1. 先接住对方：我理解${persona.concern}是真实存在的顾虑，不是故意为难。`,
    latest ? `2. 我的主张：${shorten(latest, 90)}` : "2. 我的主张：（请补上你的具体主张）",
    condition
      ? `3. 我能接受的条件：${condition}`
      : "3. 我能接受的条件：（请补一条具体条件，例如时间、金额或补偿方式）",
    "4. 下一步：建议把双方的条件都列出来，由主持人汇总成可评估的方案包，再一起看能不能谈拢。",
  ].join("\n");

  return { suggestion, strengths: strengths.slice(0, 3), risks };
}
