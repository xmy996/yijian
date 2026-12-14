import type { OwnershipStatus, TenantDemandRecord, VotingRight } from "./ownership.ts";

export interface PollDefinition {
  question: string;
  options: string[];
  multi: boolean;
}

export interface PollOptionResult {
  index: number;
  option: string;
  count: number;
}

export interface PollState {
  issue_id: string;
  title: string;
  definition: PollDefinition | null;
  results: PollOptionResult[];
  my_votes: number[];
  /** 只统计有表决权的业主/家属 */
  total_voters: number;
  owner_voter_count: number;
  member_count: number;
  owner_member_count: number;
  closed: boolean;
  closure_type: string | null;
  consensus_threshold: number;
  is_host: boolean;
  is_member: boolean;
  winner_index: number | null;
  /** 第五十九阶段：产权状态与表决权 */
  voting_role: OwnershipStatus;
  voting_right: VotingRight;
  can_vote: boolean;
  tenant_demands: TenantDemandRecord[];
  tenant_demand_count: number;
  my_demand: TenantDemandRecord | null;
}

/** 重新统计并判定最高票是否达到共识阈值，返回应写入的 closure_type */
export function derivePollClosure(state: PollState): "closed_with_consensus" | "closed_without_consensus" {
  if (state.winner_index === null || state.total_voters === 0) return "closed_without_consensus";
  const top = state.results.find((r) => r.index === state.winner_index);
  const share = top ? top.count / state.total_voters : 0;
  return share >= state.consensus_threshold ? "closed_with_consensus" : "closed_without_consensus";
}
