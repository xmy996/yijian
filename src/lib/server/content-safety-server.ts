import type { createAdminClient } from "@/lib/supabase/admin";
import {
  classifyContent,
  moderationUserMessage,
  type ContentSafetyResult,
  type PunishmentType,
} from "@/lib/content-safety";

type Admin = ReturnType<typeof createAdminClient>;

export const MODERATION_QUEUE_ACTION = "content_moderation_queue";
export const MODERATION_EVENT_ACTION = "content_moderation_event";
export const MODERATION_DECISION_ACTION = "content_moderation_decision";
export const PUNISHMENT_ACTION = "content_punishment";
export const APPEAL_ACTION = "content_appeal";
export const REPORT_ACTION = "content_report";

export interface ActivePunishment {
  type: PunishmentType;
  reason: string;
  expires_at: string | null;
  created_at: string;
}

export async function getActivePunishment(
  admin: Admin,
  userId: string,
  communityId: string | null
): Promise<ActivePunishment | null> {
  const { data } = await admin
    .from("audit_logs")
    .select("metadata, created_at")
    .eq("actor_id", userId)
    .eq("action", PUNISHMENT_ACTION)
    .order("created_at", { ascending: false })
    .limit(30);
  const now = Date.now();
  let latest: ActivePunishment | null = null;
  for (const row of data ?? []) {
    const meta = (row.metadata ?? {}) as Record<string, unknown>;
    if (communityId && meta.community_id && meta.community_id !== communityId) continue;
    // 最新的处罚记录若是撤销记录，则不再继续回溯更早的处罚
    if (meta.revoked === true) return null;
    const type = String(meta.type ?? "") as PunishmentType;
    if (!type) continue;
    const expires = typeof meta.expires_at === "string" ? meta.expires_at : null;
    if (expires && new Date(expires).getTime() <= now) continue;
    latest = {
      type,
      reason: typeof meta.reason === "string" ? meta.reason : "违反社区内容规范",
      expires_at: expires,
      created_at: String(row.created_at ?? ""),
    };
    break;
  }
  return latest;
}

export interface SafetyPrecheckOutput {
  safety: ContentSafetyResult;
  decision: "allow" | "queue" | "reject";
  queueId?: string;
  message: string;
}

/**
 * 发送前预检（候客厅与大群共用）：
 * - 先检查当前处罚（封禁 / 禁言）
 * - 高危：直接拒绝并记录审计
 * - 中危：进入待审队列
 * - 低危：放行并审计
 */
export async function precheckOutgoingContent(
  admin: Admin,
  input: {
    userId: string;
    communityId: string | null;
    surface: "waiting_room" | "community_group" | "issue_group";
    kind: "message" | "suggestion_card" | "demand_card";
    text: string;
    authorName?: string;
  }
): Promise<SafetyPrecheckOutput> {
  const punishment = await getActivePunishment(admin, input.userId, input.communityId);
  const safety = classifyContent(input.text);
  if (punishment?.type === "ban") {
    await admin.from("audit_logs").insert({
      actor_id: input.userId,
      action: MODERATION_EVENT_ACTION,
      target_type: "content",
      target_id: null,
      metadata: { community_id: input.communityId, surface: input.surface, stage: "precheck", level: "high", decision: "reject", reason: "用户已被封禁", punishment: "ban" },
    });
    return { safety, decision: "reject", message: "你的账号在当前小区已被限制发言，如有疑问可提交申诉。" };
  }
  if (punishment?.type === "remove_waiting" && input.surface === "waiting_room") {
    await admin.from("audit_logs").insert({
      actor_id: input.userId,
      action: MODERATION_EVENT_ACTION,
      target_type: "content",
      target_id: null,
      metadata: { community_id: input.communityId, surface: input.surface, stage: "precheck", level: "high", decision: "reject", reason: "用户已被移出候客厅", punishment: "remove_waiting" },
    });
    return { safety, decision: "reject", message: "你当前已被移出候客厅，暂时不能提交内容；如有疑问可提交申诉。" };
  }
  if (punishment?.type === "mute" && input.surface !== "waiting_room") {
    await admin.from("audit_logs").insert({
      actor_id: input.userId,
      action: MODERATION_EVENT_ACTION,
      target_type: "content",
      target_id: null,
      metadata: { community_id: input.communityId, surface: input.surface, stage: "precheck", level: "medium", decision: "reject", reason: "用户处于禁言期", punishment: "mute" },
    });
    return { safety, decision: "reject", message: "你目前处于禁言期，暂时不能在大群发言。" };
  }

  await admin.from("audit_logs").insert({
    actor_id: input.userId,
    action: MODERATION_EVENT_ACTION,
    target_type: "content",
    target_id: null,
    metadata: {
      community_id: input.communityId,
      surface: input.surface,
      kind: input.kind,
      stage: "precheck",
      level: safety.level,
      category: safety.category,
      category_label: safety.categoryLabel,
      reason: safety.reason,
      decision: safety.level === "high" ? "reject" : safety.level === "medium" ? "queue" : "allow",
      text_preview: String(input.text ?? "").slice(0, 80),
    },
  });

  if (safety.level === "high") {
    return { safety, decision: "reject", message: moderationUserMessage(safety) };
  }
  if (safety.level === "medium") {
    const { data } = await admin
      .from("audit_logs")
      .insert({
        actor_id: input.userId,
        action: MODERATION_QUEUE_ACTION,
        target_type: "content",
        target_id: null,
        metadata: {
          kind: input.kind,
          surface: input.surface,
          community_id: input.communityId,
          user_id: input.userId,
          author_name: input.authorName ?? "邻居",
          body: input.text,
          category: safety.category,
          category_label: safety.categoryLabel,
          reason: safety.reason,
          status: "pending",
        },
      })
      .select("id")
      .single();
    return { safety, decision: "queue", queueId: data?.id as string | undefined, message: moderationUserMessage(safety) };
  }
  return { safety, decision: "allow", message: moderationUserMessage(safety) };
}

/** 发送后巡检：写入审计（低危放行也留痕；巡检若发现异常则记录） */
export async function logPostcheck(
  admin: Admin,
  input: { userId: string; communityId: string | null; surface: string; kind: string; text: string }
) {
  const safety = classifyContent(input.text);
  await admin.from("audit_logs").insert({
    actor_id: input.userId,
    action: MODERATION_EVENT_ACTION,
    target_type: "content",
    target_id: null,
    metadata: {
      community_id: input.communityId,
      surface: input.surface,
      kind: input.kind,
      stage: "postcheck",
      level: safety.level,
      category: safety.category,
      category_label: safety.categoryLabel,
      decision: safety.level === "high" ? "flagged" : "released",
      text_preview: String(input.text ?? "").slice(0, 80),
    },
  });
}

export async function loadModerationDecisions(admin: Admin, queueIds: string[]): Promise<Map<string, "approved" | "rejected">> {
  const map = new Map<string, "approved" | "rejected">();
  if (queueIds.length === 0) return map;
  const { data } = await admin
    .from("audit_logs")
    .select("metadata, created_at")
    .eq("action", MODERATION_DECISION_ACTION)
    .order("created_at", { ascending: true })
    .limit(1000);
  for (const row of data ?? []) {
    const meta = (row.metadata ?? {}) as Record<string, unknown>;
    const id = typeof meta.queue_id === "string" ? meta.queue_id : "";
    if (!id || !queueIds.includes(id)) continue;
    if (meta.decision === "approved" || meta.decision === "rejected") map.set(id, meta.decision);
  }
  return map;
}
