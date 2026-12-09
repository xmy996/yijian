import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { loadIssueContext } from "@/lib/server/issue-context";
import {
  buildDissentMemo,
  hasReachedReconsiderThreshold,
  isReconsiderWindowOpen,
  requiredReconsiderVotes,
  RECONSIDER_RATIO,
  type DissentMinority,
} from "@/lib/dissent";
import { recordEvidence } from "@/lib/server/evidence";

const RECONSIDER_VOTE_ACTION = "reconsideration_vote";
const RECONSIDER_GRANTED_ACTION = "reconsideration_granted";

type Admin = ReturnType<typeof createAdminClient>;

function asArray<T>(value: unknown): T[] {
  return Array.isArray(value) ? (value as T[]) : [];
}

async function loadDissentData(admin: Admin, issueId: string) {
  // 一次性并发拉齐：议题、方案包、成员、谈拢卡、暂停报告、复议联署、是否已启动
  const [
    { data: issue },
    { data: bundles },
    { data: memberRows },
    { data: consensusRow },
    { data: pauseRow },
    { data: votes },
    { data: granted },
  ] = await Promise.all([
    admin
      .from("issues")
      .select("id, title, current_stage, closure_type, closed_at, positioning_round")
      .eq("id", issueId)
      .maybeSingle(),
    admin.from("proposal_bundles").select("id").eq("issue_id", issueId),
    admin.from("issue_members").select("user_id").eq("issue_id", issueId),
    admin
      .from("consensus_cards")
      .select("content")
      .eq("issue_id", issueId)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    admin
      .from("pause_reports")
      .select("minority_opinions")
      .eq("issue_id", issueId)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    admin
      .from("audit_logs")
      .select("actor_id, created_at, metadata")
      .eq("action", RECONSIDER_VOTE_ACTION)
      .eq("target_type", "issue")
      .eq("target_id", issueId)
      .order("created_at", { ascending: true }),
    admin
      .from("audit_logs")
      .select("id, created_at")
      .eq("action", RECONSIDER_GRANTED_ACTION)
      .eq("target_type", "issue")
      .eq("target_id", issueId)
      .limit(1)
      .maybeSingle(),
  ]);
  if (!issue) return null;

  const bundleIds = (bundles ?? []).map((row) => row.id as string);
  const { data: evaluations } = bundleIds.length
    ? await admin
        .from("bundle_evaluations")
        .select("user_id, evaluation, reason")
        .in("bundle_id", bundleIds)
    : { data: [] as Array<{ user_id: string; evaluation: string; reason: string | null }> };

  const content = (consensusRow?.content ?? null) as { minority_opinions?: unknown } | null;
  const consensusMinority = asArray<DissentMinority>(content?.minority_opinions);
  const pauseMinority = asArray<DissentMinority>(pauseRow?.minority_opinions);
  const minority = consensusMinority.length > 0 ? consensusMinority : pauseMinority;

  const participantCount = new Set((memberRows ?? []).map((row) => row.user_id as string)).size;
  const voters = new Set(
    (votes ?? [])
      .map((row) => row.actor_id as string)
      .filter((actorId): actorId is string => typeof actorId === "string")
  );

  const memo = buildDissentMemo({
    issue: {
      title: issue.title as string,
      current_stage: issue.current_stage as string,
      closure_type: (issue.closure_type as string | null) ?? null,
      closed_at: (issue.closed_at as string | null) ?? null,
    },
    evaluations: (evaluations ?? []).map((row) => ({
      user_id: row.user_id as string,
      evaluation: row.evaluation as string,
      reason: (row.reason as string | null) ?? null,
    })),
    minority,
    participantCount,
  });

  return {
    issue,
    memo,
    participantCount,
    voters,
    granted: Boolean(granted),
  };
}

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const context = await loadIssueContext(id);
  if (!context) return NextResponse.json({ error: "UNAUTHORIZED_OR_NOT_FOUND" }, { status: 401 });
  if (!context.isMember && !context.isHost) {
    return NextResponse.json({ error: "NOT_ISSUE_MEMBER" }, { status: 403 });
  }

  const admin = createAdminClient();
  const data = await loadDissentData(admin, id);
  if (!data) return NextResponse.json({ error: "ISSUE_NOT_FOUND" }, { status: 404 });

  const votes = data.voters.size;
  const required = requiredReconsiderVotes(data.participantCount);
  return NextResponse.json({
    memo: data.memo,
    granted: data.granted,
    reconsideration: {
      votes,
      required,
      participant_count: data.participantCount,
      threshold_ratio: RECONSIDER_RATIO,
      open: isReconsiderWindowOpen((data.issue.closed_at as string | null) ?? null),
      deadline: data.memo.reconsideration.deadline,
      my_vote: data.voters.has(context.userId),
      passed: hasReachedReconsiderThreshold(votes, data.participantCount),
    },
  });
}

/** 发起复议：7 天内、参与人联署达到 20% 时，议题回到 POSITIONING */
export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const context = await loadIssueContext(id);
  if (!context) return NextResponse.json({ error: "UNAUTHORIZED_OR_NOT_FOUND" }, { status: 401 });
  if (!context.isMember) {
    return NextResponse.json(
      { error: "NOT_ISSUE_MEMBER", message: "只有议题参与人可以发起复议" },
      { status: 403 }
    );
  }

  const admin = createAdminClient();
  const data = await loadDissentData(admin, id);
  if (!data) return NextResponse.json({ error: "ISSUE_NOT_FOUND" }, { status: 404 });

  if (data.issue.current_stage !== "CLOSED") {
    return NextResponse.json(
      { error: "NOT_CLOSED", message: "议题还没有结案，不需要复议" },
      { status: 409 }
    );
  }
  const closedAt = (data.issue.closed_at as string | null) ?? null;
  if (!isReconsiderWindowOpen(closedAt)) {
    return NextResponse.json(
      { error: "WINDOW_CLOSED", message: "7 天复议窗口已关闭，建议通过新的议题继续协商" },
      { status: 409 }
    );
  }
  if (data.voters.has(context.userId)) {
    return NextResponse.json(
      { error: "ALREADY_VOTED", message: "你已经联署过复议，正在等待其他参与人" },
      { status: 409 }
    );
  }

  const { error: voteError } = await admin.from("audit_logs").insert({
    actor_id: context.userId,
    action: RECONSIDER_VOTE_ACTION,
    target_type: "issue",
    target_id: id,
    metadata: { memo_title: data.memo.title },
  });
  if (voteError) {
    return NextResponse.json({ error: voteError.message }, { status: 400 });
  }

  const votes = data.voters.size + 1;
  const required = requiredReconsiderVotes(data.participantCount);
  const passed = hasReachedReconsiderThreshold(votes, data.participantCount);

  if (passed) {
    const { error: reopenError } = await admin
      .from("issues")
      .update({
        current_stage: "POSITIONING",
        closure_type: null,
        closed_at: null,
        positioning_round: ((data.issue.positioning_round as number | null) ?? 1) + 1,
        updated_at: new Date().toISOString(),
      })
      .eq("id", id);
    if (reopenError) {
      return NextResponse.json({ error: reopenError.message }, { status: 400 });
    }

    await admin.from("audit_logs").insert({
      actor_id: context.userId,
      action: RECONSIDER_GRANTED_ACTION,
      target_type: "issue",
      target_id: id,
      metadata: { votes, required, participant_count: data.participantCount },
    });

    // 证据链：复议启动属于法律级事件，固化“异议备忘录 + 联署数”指纹
    await recordEvidence(admin, {
      issueId: id,
      scope: "dissent_memo",
      actorId: context.userId,
      core: {
        title: data.memo.title,
        summary: data.memo.summary,
        minority: data.memo.minority,
        participation: { votes, required, participant_count: data.participantCount },
        window_days: data.memo.reconsideration.window_days,
      },
    });

    await admin.from("room_messages").insert({
      issue_id: id,
      sender_id: context.userId,
      message_type: "system",
      body: `【异议保护备忘录·置顶】${data.memo.summary} 议题已按 ${votes} 人联署（需 ${required} 人）回到“提出主张”阶段重新协商。`,
      payload: {
        kind: "dissent_memo",
        pinned: true,
        title: data.memo.title,
        summary: data.memo.summary,
        minority: data.memo.minority,
        votes,
        required,
        granted_at: new Date().toISOString(),
      },
    });
  }

  return NextResponse.json({
    ok: true,
    passed,
    votes,
    required,
    participant_count: data.participantCount,
    memo: data.memo,
    message: passed
      ? "复议已启动：议题回到 POSITIONING，异议备忘录已置顶。"
      : `联署已记录（${votes}/${required}），达到门槛后将自动回到 POSITIONING。`,
  });
}
