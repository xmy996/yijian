import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import type { PollState } from "@/lib/poll";
import { derivePollClosure, loadPollState } from "@/lib/server/poll-store";
import { syncExperienceCard } from "@/lib/server/experience";
import { syncPrecedentForIssue } from "@/lib/server/precedent-store";
import { getUserOwnership } from "@/lib/server/ownership-store";
import {
  buildTenantDemandText,
  canVoteInBallot,
  tenantDemandMinutesLine,
} from "@/lib/ownership";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });

  const state = await loadPollState(createAdminClient(), id, user.id);
  if (!state) return NextResponse.json({ error: "ISSUE_NOT_FOUND" }, { status: 404 });
  return NextResponse.json({ poll: state });
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });

  const admin = createAdminClient();
  const state = await loadPollState(admin, id, user.id);
  if (!state) return NextResponse.json({ error: "ISSUE_NOT_FOUND" }, { status: 404 });
  if (!state.definition) return NextResponse.json({ error: "NOT_A_POLL" }, { status: 400 });

  let body: { option_indices?: unknown; action?: unknown; demand?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "INVALID_JSON" }, { status: 400 });
  }

  if (body.action === "close") {
    return closePoll(admin, id, user.id, state);
  }

  if (body.action === "join") {
    if (state.is_member) return NextResponse.json({ poll: state });
    if (state.closed) return NextResponse.json({ error: "POLL_CLOSED" }, { status: 409 });
    const { error: joinErr } = await admin
      .from("issue_members")
      .insert({ issue_id: id, user_id: user.id, stakeholder_type: "resident" });
    if (joinErr) return NextResponse.json({ error: joinErr.message }, { status: 500 });
    await admin.from("audit_logs").insert({
      actor_id: user.id,
      action: "issue_joined",
      target_type: "issue",
      target_id: id,
      metadata: { via: "poll" },
    });
    const next = await loadPollState(admin, id, user.id);
    return NextResponse.json({ poll: next });
  }

  // 投票
  if (state.closed) return NextResponse.json({ error: "POLL_CLOSED" }, { status: 409 });
  if (!state.is_member) return NextResponse.json({ error: "NOT_MEMBER" }, { status: 403 });

  const raw = Array.isArray(body.option_indices) ? body.option_indices : [];
  const indices = raw.filter((v): v is number => typeof v === "number" && Number.isInteger(v));
  const optionCount = state.definition.options.length;
  const valid = indices.filter((i) => i >= 0 && i < optionCount);
  if (valid.length === 0) return NextResponse.json({ error: "EMPTY_VOTE" }, { status: 400 });
  if (!state.definition.multi && valid.length > 1)
    return NextResponse.json({ error: "SINGLE_CHOICE_ONLY" }, { status: 400 });

  // 第五十九阶段：租户无表决权，但诉求必须被完整记录（黄色“租户心声”，不进票数）
  const ownership = await getUserOwnership(admin, user.id);
  if (!canVoteInBallot(ownership)) {
    const optionList = valid.map((index) => state.definition!.options[index]).join("、");
    const demandText =
      typeof body.demand === "string" ? body.demand.replace(/\s+/g, " ").trim().slice(0, 200) : "";
    const text = buildTenantDemandText(optionList, demandText);
    const { error: demandErr } = await admin.from("room_messages").insert({
      issue_id: id,
      sender_id: user.id,
      message_type: "text",
      body: text,
      payload: {
        kind: "tenant_demand",
        option: optionList,
        demand: demandText || null,
        anonymous: false,
        host_ai: false,
        scene: "poll",
      },
    });
    if (demandErr) return NextResponse.json({ error: demandErr.message }, { status: 500 });
    await admin.from("audit_logs").insert({
      actor_id: user.id,
      action: "poll_tenant_demand",
      target_type: "issue",
      target_id: id,
      metadata: { option_indices: valid, has_note: Boolean(demandText) },
    });
    const next = await loadPollState(admin, id, user.id);
    return NextResponse.json({
      poll: next,
      tenant_demand_recorded: true,
      message: "你的诉求已记录为“租户心声”，将作为附件附在纪要后；按现行规则不计入业主票数。",
    });
  }

  // 先删除该用户历史投票，再写入（可重复改投）
  await admin.from("room_messages").delete().eq("issue_id", id).eq("sender_id", user.id).contains("payload", {
    kind: "poll_vote",
  });

  const inserts = valid.map((index) => ({
    issue_id: id,
    sender_id: user.id,
    message_type: "text" as const,
    body: state.definition!.options[index],
    payload: { kind: "poll_vote", option_index: index, host_ai: false },
  }));
  const { error: insertErr } = await admin.from("room_messages").insert(inserts);
  if (insertErr) return NextResponse.json({ error: insertErr.message }, { status: 500 });

  await admin.from("audit_logs").insert({
    actor_id: user.id,
    action: "poll_vote",
    target_type: "issue",
    target_id: id,
    metadata: { option_indices: valid },
  });

  let next = await loadPollState(admin, id, user.id);
  // 投完即结案：当所有有表决权的业主成员都已投票，自动结束
  if (next && !next.closed && next.owner_member_count > 0 && next.total_voters >= next.owner_member_count) {
    return closePoll(admin, id, user.id, next, true);
  }
  return NextResponse.json({ poll: next });
}

async function closePoll(
  admin: ReturnType<typeof createAdminClient>,
  issueId: string,
  userId: string,
  state: PollState,
  auto = false
) {
  if (state.closed) return NextResponse.json({ poll: state });
  if (!state.is_host) return NextResponse.json({ error: "FORBIDDEN" }, { status: 403 });

  const closure = derivePollClosure(state);
  const top = state.winner_index !== null ? state.results.find((r) => r.index === state.winner_index) : null;
  const consensus = top && state.total_voters > 0 ? top.count / state.total_voters : 0;

  const { error: updateErr } = await admin
    .from("issues")
    .update({ current_stage: "CLOSED", closure_type: closure, closed_at: new Date().toISOString() })
    .eq("id", issueId);
  if (updateErr) return NextResponse.json({ error: updateErr.message }, { status: 500 });

  const summary = top
    ? `投票结束：「${top.option}」得票最高（${top.count}/${state.total_voters}，${(consensus * 100).toFixed(0)}%），${
        closure === "closed_with_consensus" ? "已达成多数共识" : "未达到预设共识阈值"
      }。${tenantDemandMinutesLine(state.owner_voter_count, state.tenant_demand_count)}`
    : `投票结束：暂无有效投票，按未达成共识结案。${tenantDemandMinutesLine(
        state.owner_voter_count,
        state.tenant_demand_count
      )}`;

  await admin.from("room_messages").insert({
    issue_id: issueId,
    sender_id: userId,
    message_type: "system",
    body: summary,
    payload: { kind: "poll_closed", host_ai: true, author_name: "小议", auto },
  });
  await admin.from("audit_logs").insert({
    actor_id: userId,
    action: "poll_closed",
    target_type: "issue",
    target_id: issueId,
    metadata: {
      closure_type: closure,
      auto,
      winner_index: state.winner_index,
      owner_voter_count: state.owner_voter_count,
      tenant_demand_count: state.tenant_demand_count,
    },
  });

  // 极简表决结案同样自动复盘，生成社区经验卡片
  await syncExperienceCard(admin, issueId, userId);
  await syncPrecedentForIssue(admin, issueId, userId);

  const next = await loadPollState(admin, issueId, userId);
  return NextResponse.json({ poll: next });
}
