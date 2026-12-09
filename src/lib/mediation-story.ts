export interface MediationStoryPerson {
  name: string;
  text: string;
  at: string;
}

export interface MediationStoryFacts {
  issue_title: string;
  duration_days: number;
  participant_count: number;
  public_message_count: number;
  position_card_count: number;
  pause_count: number;
  pause_reasons: string[];
  npc_questions: string[];
  compromise_options: string[];
  consensus_items: string[];
  minority_opinions: string[];
  evaluation_totals: {
    acceptable: number;
    discussable: number;
    unacceptable: number;
  };
  first_softening: MediationStoryPerson | null;
  first_position: MediationStoryPerson | null;
  public_excerpts: MediationStoryPerson[];
}

export interface MediationStoryEvidence {
  message_ids: string[];
  position_card_ids: string[];
  pause_report_ids: string[];
  trade_record_ids: string[];
  consensus_card_id: string | null;
}

export interface MediationStory {
  title: string;
  paragraphs: string[];
  closing: string;
  source: "llm" | "rule_fallback";
  fallback_reason: string | null;
  facts: MediationStoryFacts;
  evidence: MediationStoryEvidence;
}

function strings(value: unknown, max = 12): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string" && Boolean(item.trim())).slice(0, max)
    : [];
}

function person(value: unknown): MediationStoryPerson | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  if (typeof row.name !== "string" || typeof row.text !== "string" || typeof row.at !== "string") return null;
  return { name: row.name, text: row.text, at: row.at };
}

function numberValue(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? Math.max(0, Math.round(value)) : 0;
}

/** 只从已有消息载荷恢复手记；缺关键结构时不把任意文本当成正式手记。 */
export function normalizeMediationStory(payload: unknown): MediationStory | null {
  if (!payload || typeof payload !== "object") return null;
  const row = payload as Record<string, unknown>;
  if (row.kind !== "mediation_story" || typeof row.title !== "string" || !Array.isArray(row.paragraphs)) return null;
  const paragraphs = strings(row.paragraphs, 8);
  if (paragraphs.length === 0) return null;
  const rawFacts = (row.facts ?? {}) as Record<string, unknown>;
  const rawEvaluation = (rawFacts.evaluation_totals ?? {}) as Record<string, unknown>;
  const facts: MediationStoryFacts = {
    issue_title: typeof rawFacts.issue_title === "string" ? rawFacts.issue_title : "社区议题",
    duration_days: Math.max(1, numberValue(rawFacts.duration_days) || 1),
    participant_count: numberValue(rawFacts.participant_count),
    public_message_count: numberValue(rawFacts.public_message_count),
    position_card_count: numberValue(rawFacts.position_card_count),
    pause_count: numberValue(rawFacts.pause_count),
    pause_reasons: strings(rawFacts.pause_reasons),
    npc_questions: strings(rawFacts.npc_questions),
    compromise_options: strings(rawFacts.compromise_options),
    consensus_items: strings(rawFacts.consensus_items),
    minority_opinions: strings(rawFacts.minority_opinions),
    evaluation_totals: {
      acceptable: numberValue(rawEvaluation.acceptable),
      discussable: numberValue(rawEvaluation.discussable),
      unacceptable: numberValue(rawEvaluation.unacceptable),
    },
    first_softening: person(rawFacts.first_softening),
    first_position: person(rawFacts.first_position),
    public_excerpts: Array.isArray(rawFacts.public_excerpts)
      ? rawFacts.public_excerpts.map(person).filter((item): item is MediationStoryPerson => Boolean(item)).slice(0, 30)
      : [],
  };
  const rawEvidence = (row.evidence ?? {}) as Record<string, unknown>;
  return {
    title: row.title.trim().slice(0, 80),
    paragraphs,
    closing: typeof row.closing === "string" ? row.closing.trim().slice(0, 240) : "",
    source: row.source === "llm" ? "llm" : "rule_fallback",
    fallback_reason: typeof row.fallback_reason === "string" ? row.fallback_reason : null,
    facts,
    evidence: {
      message_ids: strings(rawEvidence.message_ids, 100),
      position_card_ids: strings(rawEvidence.position_card_ids, 100),
      pause_report_ids: strings(rawEvidence.pause_report_ids, 100),
      trade_record_ids: strings(rawEvidence.trade_record_ids, 100),
      consensus_card_id: typeof rawEvidence.consensus_card_id === "string" ? rawEvidence.consensus_card_id : null,
    },
  };
}

export function buildFallbackMediationStory(
  facts: MediationStoryFacts,
  evidence: MediationStoryEvidence,
  fallbackReason: string | null = "生成模型暂不可用，已依据事实底稿组织成文"
): MediationStory {
  const paragraphs: string[] = [
    `为了“${facts.issue_title}”，${facts.participant_count}位相关方在议见厅留下了${facts.public_message_count}条公开发言和${facts.position_card_count}份立场卡。${
      facts.first_position
        ? `${facts.first_position.name}最早把主张、理由和条件写成完整立场卡，讨论由此不再只是一句“同意”或“不同意”。`
        : "一家一户担心的事，被逐项摆到了桌面上。"
    }`,
  ];

  if (facts.pause_count > 0) {
    paragraphs.push(
      `讨论并非一路顺畅，过程中留下了${facts.pause_count}次正式休会记录。${facts.pause_reasons[0] ? `第一份阶段报告写下的原因是：${facts.pause_reasons[0]}。` : ""}停下来并没有抹去之前的表达，已达成的小共识、仍卡住的条件和缺失的信息，都被留档，等大家准备好再继续。`
    );
  }

  if (facts.first_softening) {
    paragraphs.push(
      `新的可能出现在${facts.first_softening.name}亲手写下的一句话里：“${facts.first_softening.text}”这句话来自公开发言，不是系统替任何人作出的让步。它让原先各自坚持的条件，第一次有了可以接着商量的接口。`
    );
  } else if (facts.compromise_options.length > 0) {
    paragraphs.push(
      `僵局没有被藏起来。小议把已经说清的差距整理成几级可以拒绝的台阶：${facts.compromise_options.slice(0, 3).join("；")}。它们不是答案，也不要求谁必须接受，只是让大家不必每次都从原点重新争起。`
    );
  }

  if (facts.npc_questions.length > 0) {
    paragraphs.push(
      `方案快成形时，缺席方视角仍追了一句：${facts.npc_questions[0]}这句追问被留在记录里，提醒所有人：系统里的“通过”，不等于那些没在会议室里的人没有顾虑。`
    );
  }

  const finalParagraph = facts.consensus_items.length > 0
    ? `最后写进谈拢卡的是：${facts.consensus_items.join("；")}。${
        facts.minority_opinions.length > 0
          ? `没有被采纳的声音也没有消失：${facts.minority_opinions.join("；")}。它们与共识事项留在同一份档案里。`
          : "共识事项、条件和后续任务被一并留下，等待相关方逐项确认与执行。"
      }`
    : `这次结案没有留下已确认的共识条款，但${facts.position_card_count}份立场卡、${facts.pause_count}次休会记录和仍未弥合的分歧都被完整保留。没有谈拢的过程，同样是社区继续工作的底稿。`;
  paragraphs.push(finalParagraph);

  return {
    title: facts.consensus_items.length > 0 ? `${facts.issue_title}：把日子往前挪了一步` : `${facts.issue_title}：把没说拢的话留下来`,
    paragraphs: paragraphs.slice(0, 6),
    closing: "社区里的谈拢，不是所有人从此想法一样，而是有人愿意把条件说具体，有人愿意把不同意见也好好留下。事情，就这样有了一步向前的余地。",
    source: "rule_fallback",
    fallback_reason: fallbackReason,
    facts,
    evidence,
  };
}

/**
 * 校验模型成文：结构完整；阿拉伯数字必须能在事实底稿中找到；引号内的话必须逐字可追溯。
 * 不通过就回退，宁可少一分文学性，也不多写一个虚构情节。
 */
export function validateGeneratedMediationStory(
  value: unknown,
  facts: MediationStoryFacts
): { title: string; paragraphs: string[]; closing: string } | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  const title = typeof row.title === "string" ? row.title.trim() : "";
  const paragraphs = strings(row.paragraphs, 6).map((item) => item.trim());
  const closing = typeof row.closing === "string" ? row.closing.trim() : "";
  const length = paragraphs.join("").length;
  if (!title || title.length > 80 || paragraphs.length < 3 || length < 220 || length > 1000 || !closing) return null;

  const corpus = JSON.stringify(facts);
  const article = `${title}\n${paragraphs.join("\n")}\n${closing}`;
  const numbers = article.match(/\d+(?:\.\d+)?/g) ?? [];
  if (numbers.some((token) => !corpus.includes(token))) return null;
  const quotes = [...article.matchAll(/[“「]([^”」]+)[”」]/g)].map((match) => match[1]);
  if (quotes.some((quote) => quote.length > 4 && !corpus.includes(quote))) return null;

  return { title, paragraphs, closing: closing.slice(0, 240) };
}

export function mediationStoryText(story: MediationStory, href?: string): string {
  return [
    `《社区调停手记》${story.title}`,
    ...story.paragraphs,
    story.closing,
    "——依据议见平台真实议事记录整理，AI 仅辅助成文；发布前请核对姓名与事实。",
    href ?? "",
  ]
    .filter(Boolean)
    .join("\n\n");
}
