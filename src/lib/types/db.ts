import type { ClosureType, IssueStage } from "@/lib/stage-machine";

export type UserRole = "resident" | "facilitator" | "admin" | "expert" | "observer";
export type AgeMode = "standard" | "senior";

export interface Profile {
  id: string;
  display_name: string;
  role: UserRole;
  age_mode: AgeMode;
  created_at: string;
}

export interface Issue {
  id: string;
  title: string;
  description: string | null;
  template_type: string;
  created_by: string | null;
  current_stage: IssueStage;
  consensus_threshold: number;
  positioning_round: number;
  paused_from: IssueStage | null;
  closure_type: ClosureType | null;
  closed_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface IssueMember {
  id: string;
  issue_id: string;
  user_id: string;
  stakeholder_type: string;
  joined_at: string;
}

export interface RoomMessage {
  id: string;
  issue_id: string;
  sender_id: string | null;
  message_type: "text" | "voice" | "position_card" | "proposal_bundle" | "pause_report" | "consensus_card" | "system";
  body: string | null;
  payload: Record<string, unknown>;
  round_number: number;
  created_at: string;
}

export interface TaskEvidence {
  id: string;
  task_id: string;
  note: string;
  image_url: string | null;
  mime_type: string;
  size_bytes: number;
  reporter_name: string;
  created_at: string;
  expires_in: 3600;
}

export interface StageTransitionRow {
  from_stage: IssueStage;
  to_stage: IssueStage;
  kind: "advance" | "pause" | "resume" | "rollback" | "close";
  description: string;
}

export const TEMPLATE_TYPES = [
  // 第十阶段：真实高频场景
  "resource_allocation",
  "behavior_norms",
  "public_repair",
  "public_funds",
  // 第十六阶段：极简表决（纯表决场景，不走完整阶段机）
  "quick_poll",
  // 历史议题兼容（新建时不再提供）
  "elevator",
  "parking",
  "pet",
  "noise",
  "public_space",
  "property_fee",
] as const;

export type TemplateType = (typeof TEMPLATE_TYPES)[number];
