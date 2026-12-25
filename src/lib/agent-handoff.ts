import type { createAdminClient } from "./supabase/admin.ts";

type Admin = ReturnType<typeof createAdminClient>;

export const HANDOFF_AGENTS = [
  "xiaoyi",
  "companion",
  "director",
  "knowledge",
  "compliance",
  "fidelity",
  "human",
] as const;

export type HandoffAgent = (typeof HANDOFF_AGENTS)[number];

export const HANDOFF_AGENT_LABELS: Record<HandoffAgent, string> = {
  human: "居民本人",
  xiaoyi: "小议",
  companion: "议小伴",
  director: "主任智能体",
  knowledge: "知识判例智能体",
  compliance: "合规证据智能体",
  fidelity: "履约执行智能体",
};

export const TRIGGER_LABELS: Record<string, string> = {
  issue_launch_requested: "发起议题线索",
  precedent_lookup_done: "查同类判例",
  issue_create_confirm: "确认创建议题",
  redline_blocked_before_close: "结案前红线拦截",
  task_overdue_detected: "逾期催办",
  kb_query_requested: "查依据",
  precedent_lookup_requested: "查判例",
  compliance_check_requested: "红线自查",
  fidelity_check_requested: "履约登记",
  companion_draft_requested: "私下起草",
  companion_template_requested: "话术草稿",
  position_draft_requested: "立场卡起草",
  console_overdue_requested: "主任督办转履约",
  console_redline_requested: "主任转合规",
  console_verify_requested: "主任转待核实",
};

export type HandoffStatus = "pending" | "confirmed" | "rejected" | "executed" | "skipped";

export interface HandoffInput {
  communityId: string;
  issueId?: string;
  runId?: string;
  fromAgent: HandoffAgent;
  toAgent: HandoffAgent;
  triggerEvent: string;
  reason: string;
  payload?: Record<string, unknown>;
  requiresConfirm?: boolean;
}

export interface Handoff {
  id: string;
  community_id: string;
  issue_id: string | null;
  run_id: string | null;
  seq: number;
  from_agent: HandoffAgent;
  to_agent: HandoffAgent;
  trigger_event: string;
  reason: string;
  payload: Record<string, unknown>;
  requires_confirm: boolean;
  status: HandoffStatus;
  created_at: string;
  confirmed_at: string | null;
  executed_at: string | null;
}

export const MAX_HANDOFF_SEQ = 6;
export const MAX_HANDOFF_PAYLOAD_BYTES = 2048;

const ALLOWED_TRANSITIONS: Record<HandoffStatus, HandoffStatus[]> = {
  pending: ["confirmed", "rejected", "skipped"],
  confirmed: ["executed", "rejected"],
  rejected: [],
  executed: [],
  skipped: [],
};

function isHandoffAgent(value: unknown): value is HandoffAgent {
  return typeof value === "string" && (HANDOFF_AGENTS as readonly string[]).includes(value);
}

function byteLength(value: string): number {
  return new TextEncoder().encode(value).length;
}

/**
 * 写入一条交接记录。
 * - to_agent=human 强制 requires_confirm=true；
 * - payload 序列化后 > 2048 字节直接拒绝（不截断）；
 * - 同一 issue_id 下 seq 自增，超过 6 步拒绝并写 audit_logs，返回 null（不抛到页面）。
 */
export async function recordHandoff(admin: Admin, input: HandoffInput): Promise<Handoff | null> {
  if (!isHandoffAgent(input.fromAgent) || !isHandoffAgent(input.toAgent)) {
    throw new Error(`INVALID_HANDOFF_AGENT: ${String(input.fromAgent)} -> ${String(input.toAgent)}`);
  }
  const payload = input.payload ?? {};
  const serialized = JSON.stringify(payload);
  if (byteLength(serialized) > MAX_HANDOFF_PAYLOAD_BYTES) {
    throw new Error(`HANDOFF_PAYLOAD_TOO_LARGE: ${byteLength(serialized)} bytes > ${MAX_HANDOFF_PAYLOAD_BYTES}`);
  }
  const requiresConfirm = input.toAgent === "human" ? true : Boolean(input.requiresConfirm);

  let seq = 1;
  if (input.issueId) {
    const { data: last, error: lastErr } = await admin
      .from("agent_handoffs")
      .select("seq")
      .eq("issue_id", input.issueId)
      .order("seq", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (lastErr) throw new Error(`HANDOFF_SEQ_QUERY_FAILED: ${lastErr.message ?? String(lastErr)}`);
    seq = Number((last as { seq?: number } | null)?.seq ?? 0) + 1;
  }

  if (seq > MAX_HANDOFF_SEQ) {
    await admin.from("audit_logs").insert({
      actor_id: null,
      action: "handoff_chain_limit",
      target_type: "issue",
      target_id: input.issueId ?? null,
      metadata: {
        issue_id: input.issueId ?? null,
        trigger_event: input.triggerEvent,
        from_agent: input.fromAgent,
        to_agent: input.toAgent,
        attempted_seq: seq,
      },
    });
    return null;
  }

  const { data, error } = await admin
    .from("agent_handoffs")
    .insert({
      community_id: input.communityId,
      issue_id: input.issueId ?? null,
      run_id: input.runId ?? null,
      seq,
      from_agent: input.fromAgent,
      to_agent: input.toAgent,
      trigger_event: input.triggerEvent,
      reason: input.reason,
      payload,
      requires_confirm: requiresConfirm,
      status: "pending",
    })
    .select("*")
    .single();
  if (error || !data) {
    throw new Error(`HANDOFF_INSERT_FAILED: ${error?.message ?? "unknown"}`);
  }
  return data as Handoff;
}

/** 状态流转：只允许 pending→confirmed/rejected/skipped、confirmed→executed/rejected */
export async function setHandoffStatus(
  admin: Admin,
  id: string,
  next: HandoffStatus
): Promise<Handoff> {
  const { data: current, error: currentErr } = await admin
    .from("agent_handoffs")
    .select("id, status")
    .eq("id", id)
    .maybeSingle();
  if (currentErr) throw new Error(`HANDOFF_READ_FAILED: ${currentErr.message ?? String(currentErr)}`);
  const status = (current as { status?: HandoffStatus } | null)?.status;
  if (!current || !status) throw new Error(`HANDOFF_NOT_FOUND: ${id}`);
  if (!ALLOWED_TRANSITIONS[status].includes(next)) {
    throw new Error(`INVALID_HANDOFF_TRANSITION: ${status} -> ${next}`);
  }
  const now = new Date().toISOString();
  const patch: Record<string, unknown> = { status: next };
  if (next === "confirmed") patch.confirmed_at = now;
  if (next === "executed") patch.executed_at = now;
  const { data, error } = await admin
    .from("agent_handoffs")
    .update(patch)
    .eq("id", id)
    .select("*")
    .single();
  if (error || !data) throw new Error(`HANDOFF_UPDATE_FAILED: ${error?.message ?? "unknown"}`);
  return data as Handoff;
}

export async function listHandoffs(admin: Admin, issueId: string): Promise<Handoff[]> {
  const { data, error } = await admin
    .from("agent_handoffs")
    .select("*")
    .eq("issue_id", issueId)
    .order("seq", { ascending: true });
  if (error) throw new Error(`HANDOFF_LIST_FAILED: ${error.message ?? String(error)}`);
  return (data ?? []) as Handoff[];
}

/**
 * 防重复写入：同一 issue_id + trigger_event + payload.dedupe_key 在窗口内已有记录则返回旧记录。
 */
export async function recordHandoffOnce(
  admin: Admin,
  input: HandoffInput,
  dedupeKey: string,
  windowHours = 12
): Promise<Handoff | null> {
  if (!input.issueId) {
    return recordHandoff(admin, { ...input, payload: { ...(input.payload ?? {}), dedupe_key: dedupeKey } });
  }
  const since = new Date(Date.now() - windowHours * 3600 * 1000).toISOString();
  const { data: existing, error } = await admin
    .from("agent_handoffs")
    .select("*")
    .eq("issue_id", input.issueId)
    .eq("trigger_event", input.triggerEvent)
    .contains("payload", { dedupe_key: dedupeKey })
    .gte("created_at", since)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(`HANDOFF_DEDUPE_FAILED: ${error.message ?? String(error)}`);
  if (existing) return existing as Handoff;
  return recordHandoff(admin, { ...input, payload: { ...(input.payload ?? {}), dedupe_key: dedupeKey } });
}

/** 查询某议题某触发事件最近一条 pending 交接（用于确认后推进状态） */
export async function findLatestPendingHandoff(
  admin: Admin,
  issueId: string,
  triggerEvent: string,
  toAgent?: HandoffAgent
): Promise<Handoff | null> {
  let query = admin
    .from("agent_handoffs")
    .select("*")
    .eq("issue_id", issueId)
    .eq("trigger_event", triggerEvent)
    .eq("status", "pending");
  if (toAgent) query = query.eq("to_agent", toAgent);
  const { data, error } = await query.order("seq", { ascending: false }).limit(1).maybeSingle();
  if (error) return null;
  return (data as Handoff | null) ?? null;
}

export async function getHandoff(admin: Admin, id: string): Promise<Handoff | null> {
  const { data, error } = await admin.from("agent_handoffs").select("*").eq("id", id).maybeSingle();
  if (error) return null;
  return (data as Handoff | null) ?? null;
}
