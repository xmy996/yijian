import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { loadIssueContext } from "@/lib/server/issue-context";
import { evaluatePauseTriggers, type PauseRequestType } from "@/lib/pause-rules";
import { buildPauseReport, validatePauseReport } from "@/lib/agents/pause-reporter";
import {
  loadLastActivityAt,
  loadLatestDivergenceMap,
  loadPublishedCards,
  loadRoundSnapshots,
} from "@/lib/server/stage3-data";
import type { IssueStage } from "@/lib/stage-machine";
import { summarizeMeeting } from "@/lib/server/host-messages";

const REQUEST_TYPES: PauseRequestType[] = [
  "manual_pause",
  "loop_detected",
  "missing_info_timeout",
  "ai_suggested",
];

function missingInfoNodes(map: Awaited<ReturnType<typeof loadLatestDivergenceMap>>) {
  if (!map) return [];
  return map.nodes
    .filter((node) => node.divergence_type === "missing_info")
    .map((node) => ({ description: node.description, first_seen_at: map.created_at }));
}

/** 只读：返回当前应用层暂停规则的计算结果，供界面提示，不执行暂停 */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const context = await loadIssueContext(id);
  if (!context) return NextResponse.json({ error: "UNAUTHORIZED_OR_NOT_FOUND" }, { status: 401 });
  if (!context.isMember && !context.isHost) {
    return NextResponse.json({ error: "NOT_ISSUE_MEMBER" }, { status: 403 });
  }

  const admin = createAdminClient();
  const [map, rounds, lastActivityAt, cards] = await Promise.all([
    loadLatestDivergenceMap(admin, id),
    loadRoundSnapshots(admin, id),
    loadLastActivityAt(admin, id),
    loadPublishedCards(admin, id),
  ]);

  const decision = evaluatePauseTriggers({
    stage: context.issue.current_stage,
    manualRequested: false,
    rounds,
    missingInfo: missingInfoNodes(map),
    lastActivityAt,
    now: new Date(),
  });

  return NextResponse.json({
    stage: context.issue.current_stage,
    rounds: rounds.map((round) => ({ round: round.round, message_count: round.contents.length })),
    last_activity_at: lastActivityAt,
    published_cards: cards.length,
    decision,
  });
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const context = await loadIssueContext(id);
  if (!context) return NextResponse.json({ error: "UNAUTHORIZED_OR_NOT_FOUND" }, { status: 401 });

  let body: { trigger_type?: unknown; note?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "INVALID_JSON" }, { status: 400 });
  }

  const triggerType = typeof body.trigger_type === "string" ? body.trigger_type : "";
  if (!REQUEST_TYPES.includes(triggerType as PauseRequestType)) {
    return NextResponse.json(
      { error: "INVALID_TRIGGER_TYPE", message: "trigger_type 只能是 manual_pause / loop_detected / missing_info_timeout" },
      { status: 400 }
    );
  }

  // 制度底线：AI 建议可以记录，但绝不单独触发暂停
  if (triggerType === "ai_suggested") {
    return NextResponse.json(
      {
        error: "AI_SUGGESTION_CANNOT_TRIGGER_PAUSE",
        message: "AI 的暂停建议只能作为参考记录，不能单独触发暂停；暂停必须由用户主动请求或应用层规则命中",
      },
      { status: 409 }
    );
  }

  if (!context.isMember && !context.isHost) {
    return NextResponse.json({ error: "NOT_ISSUE_MEMBER" }, { status: 403 });
  }

  const canOperate = context.isHost || context.role === "facilitator" || context.role === "admin";
  if (triggerType !== "manual_pause" && !canOperate) {
    return NextResponse.json(
      { error: "FORBIDDEN", message: "规则触发暂停只能由议题发起人、主持人或管理员执行" },
      { status: 403 }
    );
  }

  const admin = createAdminClient();
  const [map, rounds, lastActivityAt, cards] = await Promise.all([
    loadLatestDivergenceMap(admin, id),
    loadRoundSnapshots(admin, id),
    loadLastActivityAt(admin, id),
    loadPublishedCards(admin, id),
  ]);

  const decision = evaluatePauseTriggers({
    stage: context.issue.current_stage,
    manualRequested: triggerType === "manual_pause",
    rounds,
    missingInfo: missingInfoNodes(map),
    lastActivityAt,
    now: new Date(),
  });

  if (!decision.triggered) {
    return NextResponse.json(
      {
        error: "PAUSE_TRIGGER_NOT_MET",
        message: `暂停规则未命中：${decision.reason}`,
        decision,
      },
      { status: 409 }
    );
  }

  const reportDraft = buildPauseReport({
    triggerReason: decision.reason,
    cards: cards.map((card) => ({
      id: card.id,
      author_name: card.author_name,
      position: card.position,
      boundaries: card.boundaries,
    })),
    nodes: (map?.nodes ?? []).map((node) => ({
      description: node.description,
      divergence_type: node.divergence_type,
    })),
  });

  const validation = validatePauseReport(reportDraft);
  if (!validation.ok || !validation.report) {
    return NextResponse.json(
      { error: "PAUSE_REPORT_INVALID", message: validation.errors.join("；") },
      { status: 500 }
    );
  }

  const { data: report, error: reportError } = await admin
    .from("pause_reports")
    .insert({
      issue_id: id,
      trigger_reason: reportDraft.trigger_reason,
      reached_consensus: reportDraft.reached_consensus,
      unresolved: reportDraft.unresolved,
      missing_info: reportDraft.missing_info,
      minority_opinions: reportDraft.minority_opinions,
    })
    .select()
    .single();

  if (reportError) {
    return NextResponse.json({ error: "PAUSE_REPORT_INSERT_FAILED", message: reportError.message }, { status: 400 });
  }

  // 阶段推进由应用层调用唯一入口完成；居民主动暂停时 actor 为 null，但事件留痕
  const { data: issue, error: advanceError } = await admin.rpc("advance_issue_stage", {
    p_issue_id: id,
    p_next_stage: "PAUSED" satisfies IssueStage,
    p_actor: canOperate ? context.userId : null,
    p_closure_type: null,
    p_metadata: { trigger: triggerType, reason: decision.reason, report_id: report.id },
  });

  if (advanceError) {
    await admin.from("pause_reports").delete().eq("id", report.id);
    const status = advanceError.code === "42501" ? 403 : 409;
    return NextResponse.json(
      { error: advanceError.message, code: advanceError.code, message: "阶段未能进入 PAUSED，已回滚暂停报告" },
      { status }
    );
  }

  await admin.from("pause_trigger_events").insert({
    issue_id: id,
    trigger_type: decision.trigger_type,
    initiated_by: context.userId,
    evidence: decision.evidence,
    acted: true,
  });

  const { data: message } = await admin
    .from("room_messages")
    .insert({
      issue_id: id,
      sender_id: context.userId,
      message_type: "system",
      body: "阶段性报告已生成：休会不是失败，是把进度存下来，下次带着待办继续。",
      payload: {
        kind: "pause_report",
        report_id: report.id,
        trigger_reason: reportDraft.trigger_reason,
        reached_consensus: reportDraft.reached_consensus,
        unresolved: reportDraft.unresolved,
        missing_info: reportDraft.missing_info,
        minority_opinions: reportDraft.minority_opinions,
      },
    })
    .select()
    .single();

  // 小议的会议总结语：给双方一个台阶，强调讨论有价值、事情在往前走
  const hostSummary = await summarizeMeeting(
    admin,
    id,
    (context.issue.created_by as string | null) ?? context.userId,
    cards.map((card) => ({
      author_name: card.author_name,
      position: card.position,
      boundaries: card.boundaries,
    })),
    "PAUSED"
  );

  await admin.from("audit_logs").insert({
    actor_id: context.userId,
    action: "issue_paused",
    target_type: "issue",
    target_id: id,
    metadata: {
      report_id: report.id,
      trigger_type: decision.trigger_type,
      reason: typeof body.note === "string" ? body.note : decision.reason,
    },
  });

  return NextResponse.json({ report, message, issue, decision, host_summary: hostSummary }, { status: 201 });
}
