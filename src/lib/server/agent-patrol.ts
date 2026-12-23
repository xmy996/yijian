import type { createAdminClient } from "@/lib/supabase/admin";
import type { ActionCard } from "../agent-router.ts";
import { isManagementRole } from "../roles.ts";

type Admin = ReturnType<typeof createAdminClient>;

export const PATROL_JOB_TYPE = "daily_director_patrol";
export const PATROL_JOB_TYPES = ["daily_director_patrol", "overdue_scan", "silent_scan"] as const;
export type PatrolJobType = (typeof PATROL_JOB_TYPES)[number];
export type PatrolJobStatus = "queued" | "running" | "done" | "failed";

export interface PatrolTopCard {
  id: string;
  kind: string;
  title: string;
  priority: number;
}

export interface PatrolCounts {
  overdue: number;
  pending_confirm: number;
  active: number;
  total: number;
}

export interface PatrolSummary {
  total: number;
  top_card: PatrolTopCard | null;
  counts: PatrolCounts;
}

export interface PatrolFailureResult {
  error: string;
}

export type PatrolJobResult = PatrolSummary | PatrolFailureResult;

export interface AgentJob {
  id: string;
  community_id: string;
  job_type: PatrolJobType;
  job_date: string;
  status: PatrolJobStatus;
  result: PatrolJobResult | null;
  created_at: string | null;
  finished_at: string | null;
}

export interface PatrolRunResult {
  job: AgentJob;
  reused: boolean;
}

export interface PatrolRunOptions {
  now?: Date;
  loadCards?: (admin: Admin, communityId: string | null) => Promise<ActionCard[]>;
}

export interface PatrolActorInput {
  userId?: string | null;
  role?: string | null;
  access?: { communityId?: string | null; needsCommunity?: boolean } | null;
  requestedCommunityId?: string | null;
}

export type PatrolAuthResult =
  | { ok: true; communityId: string }
  | { ok: false; status: 401 | 403; error: string; message: string };

/** 主任台行动卡的紧急度权重，与 sortActionCards 的 tone 排序保持一致 */
const CARD_PRIORITY: Record<string, number> = {
  urgent: 0,
  confirm: 1,
  review: 2,
  action: 3,
  info: 4,
  calm: 5,
};

/** 日期统一按 Asia/Shanghai 输出 YYYY-MM-DD，不依赖服务器本地时区 */
export function patrolDateInShanghai(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const pick = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return `${pick("year")}-${pick("month")}-${pick("day")}`;
}

export function buildPatrolSummary(cards: ActionCard[]): PatrolSummary {
  const list = Array.isArray(cards) ? cards : [];
  const total = list.length;
  const overdue = list.filter((card) => card.id.startsWith("overdue-")).length;
  const pendingConfirm = list.filter((card) => card.requires_confirmation).length;
  const active = list.filter((card) => !card.requires_confirmation).length;
  const top = list[0];
  return {
    total,
    top_card: top
      ? {
          id: top.id,
          kind: top.kind,
          title: top.title,
          priority: CARD_PRIORITY[top.tone] ?? 9,
        }
      : null,
    counts: {
      overdue,
      pending_confirm: pendingConfirm,
      active,
      total,
    },
  };
}

export function authorizePatrolActor(input: PatrolActorInput): PatrolAuthResult {
  if (!input.userId) {
    return { ok: false, status: 401, error: "UNAUTHORIZED", message: "请先登录" };
  }
  if (!isManagementRole(input.role)) {
    return { ok: false, status: 403, error: "FORBIDDEN", message: "仅居委会 / 物业管理员可查看或触发巡检" };
  }
  const own = input.access?.communityId?.trim() || "";
  if (!own || input.access?.needsCommunity) {
    return { ok: false, status: 403, error: "NEEDS_COMMUNITY", message: "请先选择并加入本社区" };
  }
  const requested = input.requestedCommunityId?.trim() || "";
  if (requested && requested !== own) {
    return { ok: false, status: 403, error: "CROSS_COMMUNITY", message: "不能查看或触发其他社区的巡检" };
  }
  return { ok: true, communityId: own };
}

export function buildPatrolResponse(run: PatrolRunResult) {
  return {
    job_id: run.job.id,
    job_date: run.job.job_date,
    reused: run.reused,
    result: run.job.result,
  };
}

function normalizeJob(row: unknown): AgentJob {
  const data = (row ?? {}) as Record<string, unknown>;
  return {
    id: String(data.id ?? ""),
    community_id: String(data.community_id ?? ""),
    job_type: (data.job_type as PatrolJobType) ?? PATROL_JOB_TYPE,
    job_date: String(data.job_date ?? ""),
    status: (data.status as PatrolJobStatus) ?? "queued",
    result: (data.result as PatrolJobResult | null) ?? null,
    created_at: typeof data.created_at === "string" ? data.created_at : null,
    finished_at: typeof data.finished_at === "string" ? data.finished_at : null,
  };
}

async function loadDirectorCardsDefault(admin: Admin, communityId: string | null): Promise<ActionCard[]> {
  const mod = await import("@/lib/server/agent-feed");
  return mod.loadDirectorCards(admin, communityId);
}

async function writeDirectorPatrolAudit(
  admin: Admin,
  communityId: string,
  job: AgentJob,
  summary: PatrolSummary,
  jobDate: string
) {
  try {
    // audit_logs.target_id 是 uuid；社区 id 是文本，沿用既有社区审计写法放 metadata.community_id
    const { error } = await admin.from("audit_logs").insert({
      actor_id: null,
      action: "director_patrol",
      target_type: "community",
      target_id: null,
      metadata: {
        community_id: communityId,
        job_id: job.id,
        job_date: jobDate,
        ...summary,
        summary,
      },
    });
    if (error) console.error("[patrol] audit_logs write failed", error.message ?? error);
  } catch (reason) {
    console.error("[patrol] audit_logs write failed", reason);
  }
}

async function persistFailure(
  admin: Admin,
  communityId: string,
  jobDate: string,
  existing: AgentJob | null,
  reason: unknown
): Promise<PatrolRunResult> {
  const message = reason instanceof Error ? reason.message : String(reason ?? "unknown error");
  const result: PatrolFailureResult = { error: message.slice(0, 300) };
  const finishedAt = new Date().toISOString();

  if (existing?.id) {
    try {
      const { data, error } = await admin
        .from("agent_jobs")
        .update({ status: "failed", result, finished_at: finishedAt })
        .eq("id", existing.id)
        .select("*")
        .single();
      if (!error && data) return { job: normalizeJob(data), reused: false };
    } catch {
      // 忽略落库异常，返回失败状态摘要，绝不抛给主任台页面
    }
    return { job: normalizeJob({ ...existing, status: "failed", result, finished_at: finishedAt }), reused: false };
  }

  try {
    const { data, error } = await admin
      .from("agent_jobs")
      .insert({
        community_id: communityId,
        job_type: PATROL_JOB_TYPE,
        job_date: jobDate,
        status: "failed",
        result,
        finished_at: finishedAt,
      })
      .select("*")
      .single();
    if (!error && data) return { job: normalizeJob(data), reused: false };
  } catch {
    // 唯一冲突或写入异常：回读当天记录
  }

  try {
    const { data } = await admin
      .from("agent_jobs")
      .select("*")
      .eq("community_id", communityId)
      .eq("job_type", PATROL_JOB_TYPE)
      .eq("job_date", jobDate)
      .maybeSingle();
    if (data) return { job: normalizeJob(data), reused: false };
  } catch {
    // 回读也失败时返回内存失败摘要
  }

  return {
    job: {
      id: "",
      community_id: communityId,
      job_type: PATROL_JOB_TYPE,
      job_date: jobDate,
      status: "failed",
      result,
      created_at: finishedAt,
      finished_at: finishedAt,
    },
    reused: false,
  };
}

/**
 * 每日主任巡检：
 * - 只做规则计算（复用 loadDirectorCards），不调用模型；
 * - 同一社区同一天 done 记录直接复用，不重复计算；
 * - 并发写入唯一冲突时回读已有记录，不报 500；
 * - 计算失败记 failed 并保留错误摘要，不把异常抛给页面。
 */
export async function runDailyPatrol(
  admin: Admin,
  communityId: string,
  opts: PatrolRunOptions = {}
): Promise<PatrolRunResult> {
  const cid = communityId?.trim();
  if (!cid) throw new Error("PATROL_COMMUNITY_REQUIRED");
  const jobDate = patrolDateInShanghai(opts.now ?? new Date());

  let existing: AgentJob | null = null;
  try {
    const { data } = await admin
      .from("agent_jobs")
      .select("*")
      .eq("community_id", cid)
      .eq("job_type", PATROL_JOB_TYPE)
      .eq("job_date", jobDate)
      .maybeSingle();
    if (data) existing = normalizeJob(data);
  } catch {
    existing = null;
  }
  if (existing?.status === "done") {
    return { job: existing, reused: true };
  }

  let cards: ActionCard[];
  try {
    const loader = opts.loadCards ?? loadDirectorCardsDefault;
    cards = await loader(admin, cid);
  } catch (reason) {
    console.error("[patrol] daily patrol loadDirectorCards failed", reason);
    return persistFailure(admin, cid, jobDate, existing, reason);
  }

  const summary = buildPatrolSummary(cards);
  const finishedAt = new Date().toISOString();

  if (existing?.id) {
    try {
      const { data, error } = await admin
        .from("agent_jobs")
        .update({ status: "done", result: summary, finished_at: finishedAt })
        .eq("id", existing.id)
        .select("*")
        .single();
      if (!error && data) {
        const job = normalizeJob(data);
        await writeDirectorPatrolAudit(admin, cid, job, summary, jobDate);
        return { job, reused: false };
      }
    } catch {
      // 更新失败则尝试重新插入；唯一约束会兜住并发
    }
  }

  try {
    const { data, error } = await admin
      .from("agent_jobs")
      .insert({
        community_id: cid,
        job_type: PATROL_JOB_TYPE,
        job_date: jobDate,
        status: "done",
        result: summary,
        finished_at: finishedAt,
      })
      .select("*")
      .single();
    if (!error && data) {
      const job = normalizeJob(data);
      await writeDirectorPatrolAudit(admin, cid, job, summary, jobDate);
      return { job, reused: false };
    }
  } catch {
    // 并发触发遇到唯一冲突时回读已有记录
  }

  try {
    const { data } = await admin
      .from("agent_jobs")
      .select("*")
      .eq("community_id", cid)
      .eq("job_type", PATROL_JOB_TYPE)
      .eq("job_date", jobDate)
      .maybeSingle();
    if (data) {
      const job = normalizeJob(data);
      return { job, reused: job.status === "done" };
    }
  } catch {
    // 回读失败按失败处理，不抛给页面
  }

  return persistFailure(admin, cid, jobDate, existing, new Error("PATROL_JOB_WRITE_FAILED"));
}

/** 读取当天巡检结果；无记录时触发一次 */
export async function getTodayPatrol(
  admin: Admin,
  communityId: string,
  opts: PatrolRunOptions = {}
): Promise<PatrolRunResult> {
  const cid = communityId?.trim();
  if (!cid) throw new Error("PATROL_COMMUNITY_REQUIRED");
  const jobDate = patrolDateInShanghai(opts.now ?? new Date());
  try {
    const { data } = await admin
      .from("agent_jobs")
      .select("*")
      .eq("community_id", cid)
      .eq("job_type", PATROL_JOB_TYPE)
      .eq("job_date", jobDate)
      .maybeSingle();
    if (data) return { job: normalizeJob(data), reused: true };
  } catch {
    // 查询失败时走一次现场计算兜底
  }
  return runDailyPatrol(admin, cid, opts);
}
