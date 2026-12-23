import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { loadIssueContext } from "@/lib/server/issue-context";
import {
  getIssueCommunityMap,
  resolveIssueCommunity,
} from "@/lib/server/community-store";
import { communityName } from "@/lib/community";
import { ensureEvidence } from "@/lib/server/evidence";
import { getOwnershipMap } from "@/lib/server/ownership-store";
import {
  canVoteInBallot,
  normalizeTenantDemandPayload,
  tenantDemandMinutesLine,
  type TenantDemandRecord,
} from "@/lib/ownership";
import { scanRedlines, redlineBanner, findingsSignature } from "@/lib/compliance-redline";
import { getIssueBudgets } from "@/lib/server/resource-store";
import { listProcurementQuotes, listProcurementRequests } from "@/lib/server/procurement-store";
import { syncRedlinePrecedent } from "@/lib/server/precedent-store";
import { runRedlineRelay } from "@/lib/server/redline-relay";
import { recordRedlineBlockedFlow } from "@/lib/server/handoff-flow";

interface MinorityOpinion {
  opinion?: string;
  held_by?: string;
  reason_not_adopted?: string;
}

function asArray<T>(value: unknown): T[] {
  return Array.isArray(value) ? (value as T[]) : [];
}

/**
 * 议事纪要数据：供 /issue/[id]/minutes 打印/导出 PDF 使用。
 * 包含时间线、最终结论（谈拢卡或结案类型）、少数意见、任务清单。
 */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const context = await loadIssueContext(id);
  if (!context) return NextResponse.json({ error: "UNAUTHORIZED_OR_NOT_FOUND" }, { status: 401 });

  const admin = createAdminClient();
  const issueCommunityMap = await getIssueCommunityMap(admin, [id]);
  const issueCommunityId = resolveIssueCommunity(id, issueCommunityMap);
  const communityLabel = communityName(issueCommunityId);
  const [
    { data: issue },
    { data: memberRows },
    { data: positionRows },
    { data: pauseRow },
    { data: bundleRows },
    { data: consensusRow },
    { data: taskRows },
    { data: stanceRows },
    { data: tenantDemandRows },
    { data: pollVoteRows },
  ] = await Promise.all([
    admin.from("issues").select("*").eq("id", id).maybeSingle(),
    admin.from("issue_members").select("user_id, stakeholder_type, joined_at").eq("issue_id", id),
    admin
      .from("position_cards")
      .select("user_id, position, reasons, acceptable_boundaries, round_number, created_at")
      .eq("issue_id", id)
      .eq("status", "published")
      .order("created_at", { ascending: true }),
    admin
      .from("pause_reports")
      .select("trigger_reason, minority_opinions, unresolved, missing_info, created_at")
      .eq("issue_id", id)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    admin.from("proposal_bundles").select("bundle_label, satisfies, unmet, created_at").eq("issue_id", id),
    admin
      .from("consensus_cards")
      .select("content, status, confirmed_at, created_at")
      .eq("issue_id", id)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    admin
      .from("tasks")
      .select("id, description, assignee, assignee_type, due_date, status")
      .eq("issue_id", id)
      .order("created_at", { ascending: true }),
    admin
      .from("room_messages")
      .select("sender_id, payload")
      .eq("issue_id", id)
      .eq("message_type", "position_card")
      .limit(500),
    // 第五十九阶段：租户诉求必须原样进入纪要附件
    admin
      .from("room_messages")
      .select("id, sender_id, body, payload, created_at")
      .eq("issue_id", id)
      .contains("payload", { kind: "tenant_demand" })
      .order("created_at", { ascending: true })
      .limit(200),
    admin
      .from("room_messages")
      .select("sender_id, payload")
      .eq("issue_id", id)
      .contains("payload", { kind: "poll_vote" }),
  ]);

  if (!issue) return NextResponse.json({ error: "ISSUE_NOT_FOUND" }, { status: 404 });
  if (!context.isMember && !context.isHost) {
    return NextResponse.json({ error: "FORBIDDEN" }, { status: 403 });
  }

  const memberIds = (memberRows ?? []).map((row) => row.user_id as string);
  const { data: profiles } = memberIds.length
    ? await admin.from("profiles").select("id, display_name").in("id", memberIds)
    : { data: [] as Array<{ id: string; display_name: string }> };
  const nameById = new Map((profiles ?? []).map((row) => [row.id as string, row.display_name as string]));

  const members = (memberRows ?? []).map((row) => ({
    id: row.user_id as string,
    name: nameById.get(row.user_id as string) ?? "居民",
    stakeholder_type: row.stakeholder_type as string,
    joined_at: row.joined_at as string,
  }));

  const quickByUser = new Map<string, number>();
  for (const row of stanceRows ?? []) {
    const payload = (row.payload ?? {}) as Record<string, unknown>;
    if (payload.quick_stance !== true) continue;
    const sender = row.sender_id as string;
    quickByUser.set(sender, (quickByUser.get(sender) ?? 0) + 1);
  }
  const deepByUser = new Map<string, number>();
  for (const row of positionRows ?? []) {
    const userId = row.user_id as string;
    deepByUser.set(userId, (deepByUser.get(userId) ?? 0) + 1);
  }
  const participation = members.map((member) => ({
    ...member,
    quick: quickByUser.get(member.id) ?? 0,
    deep: deepByUser.get(member.id) ?? 0,
  }));

  // 第五十九阶段：业主票数与租户诉求分轨统计，写进纪要正文与证据指纹
  const ownershipMap = await getOwnershipMap(admin, memberIds);
  const ownerMemberIds = memberIds.filter((memberId) => canVoteInBallot(ownershipMap.get(memberId)));
  const tenantDemands: TenantDemandRecord[] = (tenantDemandRows ?? [])
    .map((row) =>
      normalizeTenantDemandPayload(
        row.payload,
        (row.body as string | null) ?? "",
        row.id as string,
        row.created_at as string
      )
    )
    .filter((item): item is TenantDemandRecord => Boolean(item));
  const ownerVoterIds = new Set(
    (pollVoteRows ?? [])
      .filter((row) => canVoteInBallot(ownershipMap.get(row.sender_id as string)))
      .map((row) => row.sender_id as string)
  );
  const participatedOwnerIds = new Set(
    participation
      .filter(
        (member) =>
          canVoteInBallot(ownershipMap.get(member.id)) && (member.quick > 0 || member.deep > 0)
      )
      .map((member) => member.id)
  );
  const ownerVoterCount =
    ownerVoterIds.size > 0 ? ownerVoterIds.size : participatedOwnerIds.size;

  // 第六十阶段：导出前红线扫描——严重程序违规直接拒绝生成纪要，并在公屏留红色警告
  const budget = (await getIssueBudgets(admin, [id])).get(id) ?? null;
  const procurementRequests = await listProcurementRequests(admin, id);
  const quoteLists = await Promise.all(
    procurementRequests.map((request) => listProcurementQuotes(admin, request.id))
  );
  const procurementQuoteCount = quoteLists.reduce((total, quotes) => total + quotes.length, 0);
  const redlineContent = (consensusRow?.content ?? {}) as Record<string, unknown>;
  const redline = scanRedlines({
    templateType: (issue.template_type as string) ?? "",
    texts: [
      (issue.title as string) ?? "",
      (issue.description as string) ?? "",
      JSON.stringify(redlineContent),
      ...(taskRows ?? []).map((task) => String(task.description ?? "")),
    ],
    ownerMemberCount: ownerMemberIds.length,
    ownerParticipantCount: ownerVoterCount,
    budget,
    procurementQuoteCount,
  });
  if (redline.blocked) {
    const signature = findingsSignature(redline.findings);
    await recordRedlineBlockedFlow(admin, {
      communityId: context.communityId,
      issueId: id,
      codes: redline.findings.map((item) => item.code),
      signature,
    });
    const since = new Date(Date.now() - 7 * 24 * 3600 * 1000).toISOString();
    const { data: prior } = await admin
      .from("audit_logs")
      .select("id")
      .eq("action", "compliance_redline_blocked")
      .eq("target_id", id)
      .contains("metadata", { signature })
      .gte("created_at", since)
      .limit(1);
    if (!prior || prior.length === 0) {
      await admin.from("audit_logs").insert({
        actor_id: context.userId,
        action: "compliance_redline_blocked",
        target_type: "issue",
        target_id: id,
        metadata: { signature, codes: redline.findings.map((item) => item.code) },
      });
      await admin.from("room_messages").insert({
        issue_id: id,
        sender_id: null,
        message_type: "system",
        body: redlineBanner(redline),
        payload: {
          kind: "redline_warning",
          host_ai: true,
          author_name: "小议",
          urgency: "critical",
          findings: redline.findings,
        },
      });
      // 第六十一阶段：红线拦截成功本身沉淀为判例，提醒后来者别踩同一条线
      await syncRedlinePrecedent(admin, {
        issueId: id,
        actorId: context.userId,
        communityId: context.communityId,
        issueTitle: (issue.title as string) ?? "未命名议题",
        issueDescription: (issue.description as string | null) ?? null,
        findings: redline.findings,
      });
      // 第七十二阶段协同接力：主任台行动卡 → 私下提醒责任人 → 议题群温和提示（全程审计）
      await runRedlineRelay(admin, {
        issueId: id,
        communityId: context.communityId,
        actorId: context.userId,
        findings: redline.findings,
        sourceSignature: signature,
      });
    }
    return NextResponse.json(
      {
        error: "REDLINE_BLOCKED",
        message: redline.summary,
        findings: redline.findings,
      },
      { status: 409 }
    );
  }
  const tenantDemandStatement = tenantDemandMinutesLine(ownerVoterCount, tenantDemands.length);

  const year = new Date((issue.created_at as string) ?? Date.now()).getFullYear();
  const serial = (
    (parseInt(id.replace(/-/g, "").slice(-3), 16) % 900) +
    100
  )
    .toString()
    .padStart(3, "0");
  const documentNumber = `${communityLabel.slice(0, 1)}议字[${year}]第 ${serial} 号`;
  const thresholdPct = Math.round(Number(issue.consensus_threshold ?? 0.7) * 100);
  const effectText =
    consensusRow?.status === "confirmed"
      ? `本共识已由本议题全体相关方逐项确认，即刻生效；前置方案包已按 ${thresholdPct}% 阈值完成应用层判定，AI 不替代任何相关方表决或确认。`
      : `本纪要尚待相关方逐项确认；生效条件为相关方中 ${thresholdPct}% 表示“可接受或可进一步讨论”，且无人表示绝对不可接受。`;

  const positions = (positionRows ?? []).map((row) => ({
    author: nameById.get(row.user_id as string) ?? "居民",
    position: row.position as string,
    reasons: row.reasons as string,
    boundaries: asArray<string>(row.acceptable_boundaries),
    round_number: row.round_number as number,
    created_at: row.created_at as string,
  }));

  const consensusContent = (consensusRow?.content ?? null) as
    | {
        consensus_items?: string[];
        agreeing_parties?: string[];
        conditions?: string[];
        minority_opinions?: MinorityOpinion[];
        review_plan?: string;
      }
    | null;

  const pauseMinority = asArray<MinorityOpinion>(pauseRow?.minority_opinions);
  const consensusMinority = asArray<MinorityOpinion>(consensusContent?.minority_opinions);
  const minorityOpinions = consensusMinority.length > 0 ? consensusMinority : pauseMinority;

  const timeline: Array<{ at: string; label: string; detail?: string }> = [];
  if (issue.created_at) timeline.push({ at: issue.created_at as string, label: "议题创建" });
  for (const position of positions) {
    timeline.push({ at: position.created_at, label: `${position.author} 发布立场卡` });
  }
  if (pauseRow?.created_at) {
    timeline.push({
      at: pauseRow.created_at as string,
      label: "阶段性暂停，生成分歧报告",
      detail: pauseRow.trigger_reason as string,
    });
  }
  const bundleTimes = (bundleRows ?? []).map((row) => row.created_at as string).filter(Boolean).sort();
  if (bundleTimes.length > 0) {
    timeline.push({ at: bundleTimes[0], label: `生成 ${bundleTimes.length} 个方案包` });
  }
  if (consensusRow?.confirmed_at || consensusRow?.created_at) {
    timeline.push({
      at: (consensusRow.confirmed_at ?? consensusRow.created_at) as string,
      label: consensusRow.status === "confirmed" ? "谈拢卡确认生效" : "生成谈拢卡草稿",
    });
  }
  if (issue.closed_at) {
    timeline.push({
      at: issue.closed_at as string,
      label:
        issue.closure_type === "closed_with_consensus" ? "结案：有共识归档" : "结案：无共识归档",
    });
  }
  timeline.sort((a, b) => new Date(a.at).getTime() - new Date(b.at).getTime());

  const consensusPayload = consensusRow
    ? {
        status: consensusRow.status as string,
        confirmed_at: (consensusRow.confirmed_at as string | null) ?? null,
        items: asArray<string>(consensusContent?.consensus_items),
        agreeing_parties: asArray<string>(consensusContent?.agreeing_parties),
        conditions: asArray<string>(consensusContent?.conditions),
        review_plan: consensusContent?.review_plan ?? "",
      }
    : null;
  const taskPayload = (taskRows ?? []).map((row) => ({
    id: row.id as string,
    description: row.description as string,
    assignee: (row.assignee as string | null) ?? null,
    assignee_name: row.assignee ? nameById.get(row.assignee as string) ?? "居民" : null,
    assignee_type: (row.assignee_type as string | null) ?? null,
    due_date: (row.due_date as string | null) ?? null,
    status: row.status as string,
  }));

  // 证据链：对“操作者 + 时间 + 核心数据”做 SHA-256 指纹，首次查看即固化
  const evidence = await ensureEvidence(admin, {
    issueId: id,
    scope: "minutes",
    actorId: context.userId,
    core: {
      document_number: documentNumber,
      issue_id: id,
      issue_title: issue.title,
      consensus_items: consensusPayload?.items ?? [],
      agreeing_parties: consensusPayload?.agreeing_parties ?? [],
      conditions: consensusPayload?.conditions ?? [],
      minority_opinions: minorityOpinions,
      tenant_demands: tenantDemands.map((item) => ({ option: item.option, demand: item.demand, at: item.at })),
      tenant_demand_statement: tenantDemandStatement,
      tasks: taskPayload.map((task) => ({
        description: task.description,
        assignee_name: task.assignee_name,
        due_date: task.due_date,
      })),
      effect_text: effectText,
    },
  });

  return NextResponse.json({
    generated_at: new Date().toISOString(),
    evidence,
    community_name: communityLabel,
    document_number: documentNumber,
    effect_text: effectText,
    owner_voter_count: ownerVoterCount,
    tenant_demand_count: tenantDemands.length,
    tenant_demand_statement: tenantDemandStatement,
    tenant_demands: tenantDemands,
    participation,
    issue: {
      id: issue.id,
      title: issue.title,
      description: issue.description ?? "",
      template_type: issue.template_type,
      current_stage: issue.current_stage,
      closure_type: issue.closure_type ?? null,
      created_at: issue.created_at,
      closed_at: issue.closed_at ?? null,
      consensus_threshold: issue.consensus_threshold,
    },
    members,
    positions,
    timeline,
    bundles: (bundleRows ?? []).map((row) => ({
      label: row.bundle_label as string,
      satisfies: asArray<{ condition: string }>(row.satisfies).map((item) => item.condition),
      unmet: asArray<{ condition: string }>(row.unmet).map((item) => item.condition),
    })),
    consensus: consensusPayload,
    minority_opinions: minorityOpinions,
    pause_report: pauseRow
      ? {
          trigger_reason: pauseRow.trigger_reason as string,
          missing_info: (pauseRow.missing_info as string | null) ?? null,
          created_at: pauseRow.created_at as string,
        }
      : null,
    tasks: taskPayload,
  });
}
