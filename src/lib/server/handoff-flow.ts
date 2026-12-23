import type { createAdminClient } from "../supabase/admin.ts";
import {
  getHandoff,
  recordHandoffOnce,
  setHandoffStatus,
  type Handoff,
  type HandoffStatus,
} from "../agent-handoff.ts";

type Admin = ReturnType<typeof createAdminClient>;

async function advancePending(admin: Admin, handoff: Handoff | null, target: "executed" | "skipped" | "rejected") {
  if (!handoff || handoff.status !== "pending") return;
  if (target === "executed") {
    await setHandoffStatus(admin, handoff.id, "confirmed");
    await setHandoffStatus(admin, handoff.id, "executed");
  } else {
    await setHandoffStatus(admin, handoff.id, target);
  }
}

/** 链路1：发起议题确认卡生成时，追加 human→xiaoyi、xiaoyi→knowledge、xiaoyi→human 交接 */
export async function recordIssueLaunchFlow(
  admin: Admin,
  params: {
    communityId: string;
    issueId?: string | null;
    runId?: string | null;
    text: string;
    source: string;
    hasKnowledgeCard: boolean;
  }
): Promise<{ handoffId: string | null; handoffIds: string[] }> {
  const empty = { handoffId: null as string | null, handoffIds: [] as string[] };
  try {
    const draftTitle = params.text.replace(/\s+/g, " ").trim().slice(0, 30) || "新议题草稿";
    const issueId = params.issueId || undefined;
    const handoffIds: string[] = [];
    const common = {
      communityId: params.communityId,
      issueId,
      runId: params.runId || undefined,
      payload: { chain_key: draftTitle, title: draftTitle, source: params.source },
    };

    const launch = await recordHandoffOnce(
      admin,
      {
        ...common,
        fromAgent: "human",
        toAgent: "xiaoyi",
        triggerEvent: "issue_launch_requested",
        reason: "居民提出议题线索，交给小议整理",
      },
      `launch:${draftTitle}`
    );
    if (launch) {
      handoffIds.push(launch.id);
      await advancePending(admin, launch, "executed");
    }

    if (params.hasKnowledgeCard) {
      const lookup = await recordHandoffOnce(
        admin,
        {
          ...common,
          fromAgent: "xiaoyi",
          toAgent: "knowledge",
          triggerEvent: "precedent_lookup_done",
          reason: "议题塑形需要查同类判例与依据",
        },
        `precedent:${draftTitle}`
      );
      if (lookup) {
        handoffIds.push(lookup.id);
        await advancePending(admin, lookup, "executed");
      }
    }

    const confirm = await recordHandoffOnce(
      admin,
      {
        communityId: params.communityId,
        issueId,
        runId: params.runId || undefined,
        fromAgent: "xiaoyi",
        toAgent: "human",
        triggerEvent: "issue_create_confirm",
        reason: "创建议题前需居民确认草稿",
        requiresConfirm: true,
        payload: {
          chain_key: draftTitle,
          dedupe_key: draftTitle,
          title: draftTitle,
          source_text: params.text.slice(0, 300),
          source: params.source,
          community_id: params.communityId,
          handoff_ids: handoffIds,
        },
      },
      draftTitle
    );
    const handoffId = confirm?.id ?? null;
    if (handoffId) handoffIds.push(handoffId);
    return { handoffId, handoffIds };
  } catch (error) {
    console.error("[handoff] recordIssueLaunchFlow failed", error);
    return empty;
  }
}

/** 链路2：结案前红线拦截 → compliance→xiaoyi(executed) + xiaoyi→fidelity(skipped) */
export async function recordRedlineBlockedFlow(
  admin: Admin,
  params: { communityId: string; issueId: string; codes: string[]; signature: string }
): Promise<void> {
  try {
    const codes = params.codes.slice(0, 10);
    const reasonCode = codes[0] || "REDLINE";
    const payload = { reason_code: reasonCode, codes, signature: params.signature };
    const base = {
      communityId: params.communityId,
      issueId: params.issueId,
      fromAgent: "compliance" as const,
      triggerEvent: "redline_blocked_before_close",
      payload,
    };
    const toXiaoyi = await recordHandoffOnce(
      admin,
      {
        ...base,
        toAgent: "xiaoyi",
        reason: "结案前合规红线拦截，先由小议提示程序风险并暂缓结案",
        requiresConfirm: false,
      },
      `redline:${params.signature}:cx`
    );
    await advancePending(admin, toXiaoyi, "executed");

    const toFidelity = await recordHandoffOnce(
      admin,
      {
        ...base,
        fromAgent: "xiaoyi",
        toAgent: "fidelity",
        reason: "红线未解除，暂缓履约检查",
        requiresConfirm: false,
      },
      `redline:${params.signature}:xf`
    );
    await advancePending(admin, toFidelity, "skipped");
  } catch (error) {
    console.error("[handoff] recordRedlineBlockedFlow failed", error);
  }
}

/** 链路3：逾期催办卡生成 → fidelity→director(executed) + director→human(pending) */
export async function recordOverdueFlow(
  admin: Admin,
  params: {
    communityId: string;
    issueId: string;
    taskId?: string | null;
    description: string;
    daysOverdue: number;
    issueTitle: string;
    nudgeBody: string;
    source?: string;
  }
): Promise<void> {
  try {
    const taskKey = params.taskId || params.description.slice(0, 24) || "overdue";
    const basePayload = {
      issue_id: params.issueId,
      task_id: params.taskId ?? null,
      description: params.description,
      days_overdue: params.daysOverdue,
      issue_title: params.issueTitle,
    };
    const toDirector = await recordHandoffOnce(
      admin,
      {
        communityId: params.communityId,
        issueId: params.issueId,
        fromAgent: "fidelity",
        toAgent: "director",
        triggerEvent: "task_overdue_detected",
        reason: "履约巡检发现逾期，交给主任督办",
        payload: basePayload,
      },
      `overdue:${taskKey}:fd`
    );
    await advancePending(admin, toDirector, "executed");

    const toHuman = await recordHandoffOnce(
      admin,
      {
        communityId: params.communityId,
        issueId: params.issueId,
        fromAgent: "director",
        toAgent: "human",
        triggerEvent: "task_overdue_detected",
        reason: "催办卡已生成，待主持人确认后发出",
        requiresConfirm: true,
        payload: {
          ...basePayload,
          nudge_body: params.nudgeBody,
          source: params.source ?? "fidelity",
        },
      },
      `overdue:${taskKey}:dh`
    );
    // pending 等待主持人确认，不提前推进
    void toHuman;
  } catch (error) {
    console.error("[handoff] recordOverdueFlow failed", error);
  }
}

/** 主任通过现有确认动作真正发出催办后：把 pending 的 task_overdue_detected 推进为 confirmed→executed */
export async function completeOverdueFlow(
  admin: Admin,
  params: { issueId: string; taskId?: string | null }
): Promise<void> {
  try {
    let query = admin
      .from("agent_handoffs")
      .select("*")
      .eq("issue_id", params.issueId)
      .eq("trigger_event", "task_overdue_detected")
      .eq("to_agent", "human")
      .eq("status", "pending");
    if (params.taskId) query = query.contains("payload", { task_id: params.taskId });
    const { data } = await query.order("created_at", { ascending: false }).limit(1).maybeSingle();
    const pending = (data as Handoff | null) ?? null;
    if (!pending) return;
    await setHandoffStatus(admin, pending.id, "confirmed");
    await setHandoffStatus(admin, pending.id, "executed");
  } catch (error) {
    console.error("[handoff] completeOverdueFlow failed", error);
  }
}

/** 创建议题确认执行成功后：归属并推进 issue_create_confirm 链，追加 human→director(executed) */
export async function completeIssueCreateFlow(
  admin: Admin,
  params: {
    communityId: string;
    issueId: string;
    issueTitle: string;
    actorId: string;
    payload: Record<string, unknown>;
  }
): Promise<void> {
  try {
    const rawIds = Array.isArray(params.payload.handoff_ids)
      ? (params.payload.handoff_ids as unknown[]).filter((item): item is string => typeof item === "string")
      : [];
    const single =
      typeof params.payload.handoff_id === "string" && params.payload.handoff_id
        ? params.payload.handoff_id
        : null;
    const ids = Array.from(new Set(single ? [...rawIds, single] : rawIds));

    for (const [index, id] of ids.entries()) {
      const handoff = await getHandoff(admin, id);
      if (!handoff) continue;
      if (handoff.status === "pending") {
        await setHandoffStatus(admin, id, "confirmed");
        await setHandoffStatus(admin, id, "executed");
      } else if (handoff.status === "confirmed") {
        await setHandoffStatus(admin, id, "executed");
      }
      await admin
        .from("agent_handoffs")
        .update({ issue_id: params.issueId, seq: index + 1 })
        .eq("id", id);
    }

    const director = await recordHandoffOnce(
      admin,
      {
        communityId: params.communityId,
        issueId: params.issueId,
        runId: single ? (await getHandoff(admin, single))?.run_id ?? undefined : undefined,
        fromAgent: "human",
        toAgent: "director",
        triggerEvent: "issue_create_confirm",
        reason: "居民已确认创建议题，主任台生成跟进待办",
        payload: {
          issue_id: params.issueId,
          issue_title: params.issueTitle,
          actor_id: params.actorId,
        },
      },
      `created:${params.issueId}`
    );
    await advancePending(admin, director, "executed");
  } catch (error) {
    console.error("[handoff] completeIssueCreateFlow failed", error);
  }
}

/** 给确认卡注入 handoff_id / handoff_ids，供现有创建议题确认执行后推进交接 */
export function attachHandoffToCards(
  cards: Array<{ kind: string; primary?: { payload?: Record<string, unknown> }; meta?: Record<string, unknown> }>,
  handoffId: string | null,
  handoffIds: string[]
): void {
  if (!handoffId && handoffIds.length === 0) return;
  for (const card of cards) {
    if (card.kind !== "confirm" || !card.primary) continue;
    card.primary.payload = {
      ...(card.primary.payload ?? {}),
      ...(handoffId ? { handoff_id: handoffId } : {}),
      handoff_ids: handoffIds,
    };
    card.meta = { ...(card.meta ?? {}), ...(handoffId ? { handoff_id: handoffId } : {}) };
  }
}

export function isHandoffStatus(value: unknown): value is HandoffStatus {
  return value === "pending" || value === "confirmed" || value === "rejected" || value === "executed" || value === "skipped";
}
