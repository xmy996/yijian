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
  total_voters: number;
  member_count: number;
  closed: boolean;
  closure_type: string | null;
  consensus_threshold: number;
  is_host: boolean;
  is_member: boolean;
  winner_index: number | null;
}
