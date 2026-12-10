/**
 * 社区高光档案：从真实的让步记录、谈拢卡同意方里派生徽章，不搞虚无积分。
 *
 * 只陈述「你做过什么」，不评价高低；没有证据就不发徽章。
 */

export type HonorKind = "icebreaker" | "compromiser" | "strategist";

export const HONOR_META: Record<HonorKind, { label: string; emoji: string; blurb: string }> = {
  icebreaker: {
    label: "破冰先锋",
    emoji: "🧊",
    blurb: "在僵局里第一个主动给出条件、推动破冰。",
  },
  compromiser: {
    label: "妥协大师",
    emoji: "🤝",
    blurb: "多次主动让步、换取对方条件，把交换变成共识。",
  },
  strategist: {
    label: "社区诸葛",
    emoji: "💡",
    blurb: "立场被写进谈拢卡，成为大家共同执行的那一条。",
  },
};

export interface HonorEvidence {
  issue_id: string;
  issue_title: string;
  date: string | null;
  excerpt: string;
}

export interface HonorBadge {
  kind: HonorKind;
  label: string;
  emoji: string;
  blurb: string;
  count: number;
  evidence: HonorEvidence[];
}

export interface HonorTrade {
  issue_id: string;
  from_user: string;
  concession?: string | null;
  exchange?: string | null;
  status?: string | null;
  created_at?: string | null;
}

export interface HonorConsensus {
  issue_id: string;
  agreeing_parties: string[];
  status?: string | null;
  created_at?: string | null;
}

export interface HonorPosition {
  issue_id: string;
  user_id: string;
  position?: string | null;
  created_at?: string | null;
}

export interface HonorInput {
  user_id: string;
  display_name: string;
  issue_titles: Record<string, string>;
  trades: HonorTrade[];
  consensus: HonorConsensus[];
  positions: HonorPosition[];
}

function titleOf(input: HonorInput, issueId: string): string {
  return input.issue_titles[issueId] ?? "本社区议题";
}

/** 只认「已生效 / 已确认」的谈拢卡与未被拒绝的交换。 */
function isAcceptedTrade(trade: HonorTrade): boolean {
  const status = (trade.status ?? "").toLowerCase();
  return status !== "rejected" && status !== "cancelled" && status !== "withdrawn";
}

function isConfirmedConsensus(card: HonorConsensus): boolean {
  return (card.status ?? "").toLowerCase() === "confirmed";
}

export function computeHonors(input: HonorInput): HonorBadge[] {
  const badges: HonorBadge[] = [];
  const myTrades = input.trades
    .filter((trade) => trade.from_user === input.user_id && isAcceptedTrade(trade))
    .slice()
    .sort((a, b) => (a.created_at ?? "").localeCompare(b.created_at ?? ""));

  const confirmedConsensus = input.consensus.filter(isConfirmedConsensus);
  const myPositions = input.positions.filter((card) => card.user_id === input.user_id);

  // 破冰先锋：最早一次主动让步；没有交换记录时，退化为「立场被写进谈拢卡」。
  const iceEvidence: HonorEvidence[] = [];
  if (myTrades.length > 0) {
    const first = myTrades[0];
    iceEvidence.push({
      issue_id: first.issue_id,
      issue_title: titleOf(input, first.issue_id),
      date: first.created_at ?? null,
      excerpt: `你主动提出让步：${(first.concession ?? "调整自己的条件").slice(0, 80)}`,
    });
  } else {
    const adopted = confirmedConsensus.find((card) =>
      card.agreeing_parties.some((party) => party === input.display_name || party === input.user_id)
    );
    if (adopted) {
      iceEvidence.push({
        issue_id: adopted.issue_id,
        issue_title: titleOf(input, adopted.issue_id),
        date: adopted.created_at ?? null,
        excerpt: "你的立场被写入谈拢卡的同意方，成为共同执行的共识。",
      });
    }
  }
  if (iceEvidence.length > 0) {
    badges.push({ kind: "icebreaker", ...HONOR_META.icebreaker, count: 1, evidence: iceEvidence });
  }

  // 妥协大师：累计两次及以上主动让步。
  if (myTrades.length >= 2) {
    badges.push({
      kind: "compromiser",
      ...HONOR_META.compromiser,
      count: myTrades.length,
      evidence: myTrades.slice(0, 3).map((trade) => ({
        issue_id: trade.issue_id,
        issue_title: titleOf(input, trade.issue_id),
        date: trade.created_at ?? null,
        excerpt: `让步：${(trade.concession ?? "调整条件").slice(0, 60)}${
          trade.exchange ? `；换取：${trade.exchange.slice(0, 40)}` : ""
        }`,
      })),
    });
  }

  // 社区诸葛：立场被写进已生效谈拢卡。
  const adoptedCards = confirmedConsensus.filter((card) =>
    card.agreeing_parties.some((party) => party === input.display_name || party === input.user_id)
  );
  if (adoptedCards.length > 0) {
    badges.push({
      kind: "strategist",
      ...HONOR_META.strategist,
      count: adoptedCards.length,
      evidence: adoptedCards.slice(0, 3).map((card) => {
        const position = myPositions.find((item) => item.issue_id === card.issue_id);
        return {
          issue_id: card.issue_id,
          issue_title: titleOf(input, card.issue_id),
          date: card.created_at ?? null,
          excerpt: position?.position
            ? `你的立场：${position.position.slice(0, 80)}`
            : "你的立场被写入谈拢卡的同意方。",
        };
      }),
    });
  }

  return badges;
}
