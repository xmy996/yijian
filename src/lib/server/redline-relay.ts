import type { createAdminClient } from "@/lib/supabase/admin";
import { makeActionCard, type ActionCard } from "@/lib/agent-router";
import type { RedlineFinding } from "@/lib/compliance-redline";

type Admin = ReturnType<typeof createAdminClient>;

const CODE_FALLBACK: Record<string, { title: string; detail: string }> = {
  FUND_PRIVATE_AREA: {
    title: "维修基金疑似用于非公共区域",
    detail: "维修基金只能用于共用部位与共用设施，请先核对支出范围。",
  },
  DOUBLE_MAJORITY: {
    title: "参与业主未达到“双过半”",
    detail: "参与确认的业主人数还未过半，补齐参与后再推进结论更稳妥。",
  },
  NO_COMPETITIVE_BID: {
    title: "采买未见多方比价",
    detail: "预算达到比价门槛时，建议至少取得 2 家书面报价并公示。",
  },
  FUND_WITHOUT_BUDGET: {
    title: "动用维修基金但未列明预算",
    detail: "建议写明金额、来源与分摊方式，方便居民判断。",
  },
};

export function findingsFromCodes(codes: string[]): RedlineFinding[] {
  return codes.map((code) => {
    const fallback = CODE_FALLBACK[code] ?? { title: code, detail: "程序材料需要进一步核实。" };
    return {
      code,
      level: code === "NO_COMPETITIVE_BID" || code === "FUND_WITHOUT_BUDGET" ? "warn" : "block",
      title: fallback.title,
      detail: fallback.detail,
    };
  });
}

function signatureOf(findings: Array<{ code: string }>): string {
  return findings
    .map((item) => item.code)
    .sort()
    .join("|");
}

export interface RelayResult {
  relayed: boolean;
  skipped?: string;
  issueTitle?: string;
  responsibleUserId?: string | null;
  steps?: string[];
}

/**
 * 协同接力（第七十二阶段）：
 * 合规发现红线 → 主任台行动卡 → 议小伴私下提醒责任人 → 小议在议题群发温和提示。
 * 全程写审计日志；用户侧只看到行动卡 / 私聊提醒 / 群里的温和提示，不暴露内部分工。
 */
export async function runRedlineRelay(
  admin: Admin,
  input: {
    issueId: string;
    communityId: string;
    actorId: string;
    findings: RedlineFinding[];
    sourceSignature?: string | null;
  }
): Promise<RelayResult> {
  const findings = input.findings.filter((item) => item.code);
  if (findings.length === 0) return { relayed: false, skipped: "NO_FINDINGS" };
  // 与纪要出口的 findingsSignature 保持一致：出现 block 时只用 block 码，避免补触发时重复接力
  const blocking = findings.filter((item) => item.level === "block");
  const signature = input.sourceSignature || signatureOf(blocking.length > 0 ? blocking : findings);
  const dedupeSignature = signatureOf(blocking.length > 0 ? blocking : findings);

  const { data: issue } = await admin
    .from("issues")
    .select("id, title, created_by")
    .eq("id", input.issueId)
    .maybeSingle();
  if (!issue) return { relayed: false, skipped: "ISSUE_NOT_FOUND" };
  const issueTitle = (issue.title as string | null) ?? "未命名议题";

  // 幂等：同一议题同一红线指纹只接力一次
  const since = new Date(Date.now() - 30 * 24 * 3600 * 1000).toISOString();
  const { data: priorSteps } = await admin
    .from("audit_logs")
    .select("id, metadata")
    .eq("action", "agent_relay_step")
    .eq("target_id", input.issueId)
    .gte("created_at", since)
    .limit(80);
  const already = (priorSteps ?? []).some((row) => {
    const meta = (row.metadata ?? {}) as Record<string, unknown>;
    return meta.step === "compliance_detected" && (meta.signature === signature || meta.signature === dedupeSignature);
  });
  if (already) return { relayed: false, skipped: "ALREADY_RELAYED", issueTitle };

  const steps: string[] = [];
  const titles = findings.map((item) => item.title);
  const detailTitles = titles.join("；");

  // 1) 合规发现红线
  await admin.from("audit_logs").insert({
    actor_id: input.actorId,
    action: "agent_relay_step",
    target_type: "issue",
    target_id: input.issueId,
    metadata: {
      step: "compliance_detected",
      signature,
      codes: findings.map((item) => item.code),
      titles,
      issue_id: input.issueId,
      community_id: input.communityId,
    },
  });
  steps.push("compliance_detected");

  // 2) 主任台生成行动卡
  const cardId = `redline-relay-${input.issueId}`;
  await admin.from("audit_logs").insert({
    actor_id: input.actorId,
    action: "agent_relay_step",
    target_type: "issue",
    target_id: input.issueId,
    metadata: {
      step: "director_card",
      card_id: cardId,
      title: `待补齐程序：${issueTitle}`,
      detail: detailTitles,
      signature,
      issue_id: input.issueId,
      community_id: input.communityId,
    },
  });
  steps.push("director_card");

  // 3) 定位责任人：优先议题里未完成的履约任务负责人，其次发起人
  const { data: taskRows } = await admin
    .from("tasks")
    .select("assignee, status, description")
    .eq("issue_id", input.issueId)
    .in("status", ["pending", "in_progress", "processing"])
    .order("created_at", { ascending: true })
    .limit(5);
  const responsibleUserId =
    ((taskRows ?? []).find((row) => typeof row.assignee === "string" && row.assignee)?.assignee as string | undefined) ??
    ((issue.created_by as string | null) || null);
  const reminderText = `关于「${issueTitle}」，有一项程序材料需要一起补齐：${titles[0]}。不用着急，补齐后再推进会更稳妥；需要我帮你列个清单吗？`;
  if (responsibleUserId) {
    await admin.from("audit_logs").insert({
      actor_id: responsibleUserId,
      action: "relay_companion_reminder",
      target_type: "issue",
      target_id: input.issueId,
      metadata: {
        key: `relay:${input.issueId}:${signature}`,
        issue_id: input.issueId,
        community_id: input.communityId,
        title: "有一项程序材料想请你一起补齐",
        body: reminderText,
        findings: titles,
        triggered_by: input.actorId,
        status: "pending",
      },
    });
    steps.push("companion_notice");
  }

  // 4) 小议在议题群发温和提示（系统消息，不暴露内部编排）
  const groupBody = `小议温和提醒：「${issueTitle}」还有程序材料需要补齐（${titles.slice(0, 2).join("；")}）。不针对任何人，大家补齐后再继续推进，会更安心。`;
  const { data: groupMessage } = await admin
    .from("room_messages")
    .insert({
      issue_id: input.issueId,
      sender_id: null,
      message_type: "system",
      body: groupBody,
      payload: {
        kind: "gentle_reminder",
        host_ai: true,
        author_name: "小议",
        gentle: true,
        findings: titles.slice(0, 3),
      },
    })
    .select("id")
    .maybeSingle();
  await admin.from("audit_logs").insert({
    actor_id: input.actorId,
    action: "agent_relay_step",
    target_type: "issue",
    target_id: input.issueId,
    metadata: {
      step: "group_notice",
      message_id: (groupMessage?.id as string | undefined) ?? null,
      body: groupBody,
      signature,
      issue_id: input.issueId,
      community_id: input.communityId,
    },
  });
  steps.push("group_notice");

  return { relayed: true, issueTitle, responsibleUserId, steps };
}

/** 从已有红线拦截审计日志补跑接力（用于主任台手动/补触发，不重复写红线日志） */
export async function relayFromBlockedAudit(
  admin: Admin,
  input: { issueId: string; communityId: string; actorId: string }
): Promise<RelayResult> {
  const { data: rows } = await admin
    .from("audit_logs")
    .select("metadata, created_at")
    .eq("action", "compliance_redline_blocked")
    .eq("target_id", input.issueId)
    .order("created_at", { ascending: false })
    .limit(1);
  const row = rows?.[0];
  if (!row) return { relayed: false, skipped: "NO_REDLINE" };
  const meta = (row.metadata ?? {}) as Record<string, unknown>;
  const codes = Array.isArray(meta.codes) ? meta.codes.filter((code): code is string => typeof code === "string") : [];
  if (codes.length === 0) return { relayed: false, skipped: "NO_FINDINGS" };
  return runRedlineRelay(admin, {
    issueId: input.issueId,
    communityId: input.communityId,
    actorId: input.actorId,
    findings: findingsFromCodes(codes),
  });
}

/** 主任台行动卡：由真实接力日志生成，只展示结果，不在卡片里暴露内部编排 */
export async function loadRelayCards(admin: Admin, communityId: string | null): Promise<ActionCard[]> {
  if (!communityId) return [];
  const { data: rows } = await admin
    .from("audit_logs")
    .select("target_id, metadata, created_at")
    .eq("action", "agent_relay_step")
    .order("created_at", { ascending: false })
    .limit(120);
  const seen = new Set<string>();
  const cards: ActionCard[] = [];
  for (const row of rows ?? []) {
    const meta = (row.metadata ?? {}) as Record<string, unknown>;
    if (meta.step !== "director_card") continue;
    if (meta.community_id !== communityId) continue;
    const issueId = typeof meta.issue_id === "string" ? meta.issue_id : (row.target_id as string);
    if (!issueId || seen.has(issueId)) continue;
    seen.add(issueId);
    const title = typeof meta.title === "string" ? meta.title : "有议题需要补齐程序";
    const detail = typeof meta.detail === "string" ? meta.detail : "程序材料需要补齐";
    cards.push(
      makeActionCard({
        id: `redline-relay-${issueId}`,
        agent: "compliance",
        kind: "compliance",
        tone: "urgent",
        title,
        detail: `${detail}。议小伴已私下提醒责任人，议题群里也发了一条不点名的温和提示；是否继续推进由相关方确认。`,
        basis: `议题收到一条程序材料补齐提醒：${detail}`,
        requires_confirmation: true,
        confirm_label: "帮我处理",
        primary: { label: "帮我处理", href: `/messages?c=${issueId}` },
        secondary: { label: "查看议题", href: `/issue/${issueId}/room` },
        meta: { issue_id: issueId, relay: true },
      })
    );
    if (cards.length >= 4) break;
  }
  return cards;
}

/** 读取尚未关闭/确认的接力私聊提醒（只返回给责任人本人） */
export async function loadPendingRelayReminders(
  admin: Admin,
  userId: string,
  communityId: string | null
): Promise<
  Array<{
    key: string;
    issueId: string;
    title: string;
    body: string;
    findings: string[];
    createdAt: string;
  }>
> {
  if (!communityId) return [];
  const since = new Date(Date.now() - 30 * 24 * 3600 * 1000).toISOString();
  const [{ data: reminderRows }, { data: handledRows }] = await Promise.all([
    admin
      .from("audit_logs")
      .select("id, target_id, metadata, created_at")
      .eq("actor_id", userId)
      .eq("action", "relay_companion_reminder")
      .gte("created_at", since)
      .order("created_at", { ascending: false })
      .limit(20),
    admin
      .from("audit_logs")
      .select("metadata")
      .eq("actor_id", userId)
      .in("action", ["relay_companion_dismissed", "relay_companion_confirmed"])
      .gte("created_at", since)
      .limit(60),
  ]);
  const handledKeys = new Set<string>();
  for (const row of handledRows ?? []) {
    const meta = (row.metadata ?? {}) as Record<string, unknown>;
    if (typeof meta.key === "string") handledKeys.add(meta.key);
  }
  const out: Array<{
    key: string;
    issueId: string;
    title: string;
    body: string;
    findings: string[];
    createdAt: string;
  }> = [];
  for (const row of reminderRows ?? []) {
    const meta = (row.metadata ?? {}) as Record<string, unknown>;
    if (meta.community_id !== communityId) continue;
    const key = typeof meta.key === "string" ? meta.key : "";
    if (!key || handledKeys.has(key)) continue;
    const findings = Array.isArray(meta.findings)
      ? meta.findings.filter((item): item is string => typeof item === "string")
      : [];
    out.push({
      key,
      issueId: (meta.issue_id as string | undefined) ?? (row.target_id as string | undefined) ?? "",
      title: typeof meta.title === "string" ? meta.title : "有一项程序材料想请你一起补齐",
      body: typeof meta.body === "string" ? meta.body : "有个议题需要一起补齐程序材料。",
      findings,
      createdAt: (row.created_at as string | undefined) ?? "",
    });
  }
  return out;
}
