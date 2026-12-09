export interface HeroMessage {
  id: string;
  issue_id: string;
  issue_title: string;
  sender_id: string | null;
  body: string | null;
  payload: unknown;
  message_type: string;
  created_at: string;
}

export interface HeroCard {
  id: string;
  issue_id: string;
  issue_title: string;
  user_id: string;
  position: string;
  reasons: string;
  acceptable_boundaries: unknown;
  created_at: string;
}

export interface HeroBundle {
  id: string;
  issue_id: string;
  issue_title: string;
  bundle_label: string;
  satisfies: unknown;
}

export interface HeroHighlight {
  text: string;
  issue_id: string;
  issue_title: string;
  source_id: string;
  source_type: "message" | "position_card";
  created_at: string;
}

export interface HeroContribution {
  issue_id: string;
  issue_title: string;
  bundle_id: string;
  bundle_label: string;
  condition: string;
  position_card_id: string;
}

export interface HeroMoments {
  tags: string[];
  highlights: HeroHighlight[];
  adopted_contributions: HeroContribution[];
}

function payloadOf(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

export function isPublicResidentMessage(row: Pick<HeroMessage, "sender_id" | "body" | "payload" | "message_type">): boolean {
  const payload = payloadOf(row.payload);
  return Boolean(
    row.sender_id &&
      row.body?.trim() &&
      row.message_type !== "system" &&
      payload.host_ai !== true &&
      payload.kind !== "quick_stance" &&
      payload.kind !== "mediation_story"
  );
}

function hasSoftening(value: string): boolean {
  if (/(不愿意|不能接受|无法接受|不同意让步)/.test(value)) return false;
  return /(我愿意|我可以接受|我能接受|各让一步|退一步|不再坚持|妥协|让步)/.test(value);
}

function hasData(value: string): boolean {
  return /(\d|数据|依据|政策|民法典|条例|预算|成本|费用|分摊|补偿)/.test(value);
}

function short(value: string, max = 180): string {
  const clean = value.trim().replace(/\s+/g, " ");
  return clean.length > max ? `${clean.slice(0, max)}…` : clean;
}

export function buildHeroMoments(input: {
  userId: string;
  messages: HeroMessage[];
  cards: HeroCard[];
  bundles: HeroBundle[];
  adoptedBundleIds: string[];
}): HeroMoments {
  const publicMessages = input.messages.filter(isPublicResidentMessage);
  const ownMessages = publicMessages.filter((row) => row.sender_id === input.userId);
  const ownCards = input.cards.filter((row) => row.user_id === input.userId);
  const adopted = new Set(input.adoptedBundleIds);
  const cardById = new Map(input.cards.map((row) => [row.id, row]));
  const contributions: HeroContribution[] = [];

  for (const bundle of input.bundles) {
    if (!adopted.has(bundle.id)) continue;
    const satisfies = Array.isArray(bundle.satisfies) ? bundle.satisfies : [];
    for (const raw of satisfies) {
      const item = payloadOf(raw);
      const cardId = typeof item.card_id === "string" ? item.card_id : "";
      const condition = typeof item.condition === "string" ? item.condition.trim() : "";
      const card = cardById.get(cardId);
      if (!card || card.user_id !== input.userId || !condition) continue;
      contributions.push({
        issue_id: bundle.issue_id,
        issue_title: bundle.issue_title,
        bundle_id: bundle.id,
        bundle_label: bundle.bundle_label,
        condition,
        position_card_id: cardId,
      });
    }
  }

  const ownText = [
    ...ownMessages.map((row) => row.body ?? ""),
    ...ownCards.flatMap((row) => [row.position, row.reasons, JSON.stringify(row.acceptable_boundaries ?? [])]),
  ].join("\n");
  const firstSpeakerByIssue = new Map<string, string>();
  for (const message of [...publicMessages].sort((a, b) => a.created_at.localeCompare(b.created_at))) {
    if (!firstSpeakerByIssue.has(message.issue_id) && message.sender_id) {
      firstSpeakerByIssue.set(message.issue_id, message.sender_id);
    }
  }
  const firstCardByIssue = new Map<string, string>();
  for (const card of [...input.cards].sort((a, b) => a.created_at.localeCompare(b.created_at))) {
    if (!firstCardByIssue.has(card.issue_id)) firstCardByIssue.set(card.issue_id, card.user_id);
  }
  const icebreaker =
    [...firstSpeakerByIssue.values()].includes(input.userId) || [...firstCardByIssue.values()].includes(input.userId);

  const tags: string[] = [];
  if (contributions.length > 0) tags.push("方案促成者");
  if (hasSoftening(ownText)) tags.push("退一步海阔天空");
  if (hasData(ownText)) tags.push("数据帝");
  if (icebreaker) tags.push("破冰先锋");
  if (tags.length === 0) tags.push("议事热心人");

  const highlights: HeroHighlight[] = [
    ...ownMessages.map((row) => ({
      text: short(row.body ?? ""),
      issue_id: row.issue_id,
      issue_title: row.issue_title,
      source_id: row.id,
      source_type: "message" as const,
      created_at: row.created_at,
    })),
    ...ownCards.map((row) => ({
      text: short(row.position),
      issue_id: row.issue_id,
      issue_title: row.issue_title,
      source_id: row.id,
      source_type: "position_card" as const,
      created_at: row.created_at,
    })),
  ].filter((row) => row.text.length >= 8);
  highlights.sort((a, b) => {
    const score = (row: HeroHighlight) =>
      Number(hasSoftening(row.text)) * 5 + Number(hasData(row.text)) * 3 + Math.min(row.text.length, 100) / 100;
    return score(b) - score(a) || b.created_at.localeCompare(a.created_at);
  });

  return {
    tags: tags.slice(0, 3),
    highlights: highlights.slice(0, 2),
    adopted_contributions: contributions.slice(0, 6),
  };
}
