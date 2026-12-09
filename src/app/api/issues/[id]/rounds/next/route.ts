import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { loadIssueContext } from "@/lib/server/issue-context";

/**
 * 主持人显式推进一轮。轮次只影响消息归属与循环检测，不改变阶段。
 * AI 不得自行加轮（stage-guard）。
 */
export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const context = await loadIssueContext(id);
  if (!context) return NextResponse.json({ error: "UNAUTHORIZED_OR_NOT_FOUND" }, { status: 401 });

  const canOperate = context.isHost || context.role === "facilitator" || context.role === "admin";
  if (!canOperate) {
    return NextResponse.json(
      { error: "FORBIDDEN", message: "只有议题发起人、主持人或管理员可以推进轮次" },
      { status: 403 }
    );
  }
  if (!["POSITIONING", "HYBRIDIZING"].includes(context.issue.current_stage)) {
    return NextResponse.json(
      {
        error: "STAGE_NOT_SUPPORTED",
        message: `当前阶段为 ${context.issue.current_stage}，只能在 POSITIONING / HYBRIDIZING 推进轮次`,
      },
      { status: 409 }
    );
  }

  const admin = createAdminClient();
  const { data: issue } = await admin.from("issues").select("positioning_round").eq("id", id).maybeSingle();
  if (!issue) {
    return NextResponse.json({ error: "ISSUE_NOT_FOUND" }, { status: 404 });
  }

  const nextRound = ((issue.positioning_round as number) ?? 1) + 1;
  const { error } = await admin.from("issues").update({ positioning_round: nextRound }).eq("id", id);
  if (error) {
    return NextResponse.json({ error: "ROUND_UPDATE_FAILED", message: error.message }, { status: 400 });
  }

  const { data: message } = await admin
    .from("room_messages")
    .insert({
      issue_id: id,
      sender_id: context.userId,
      message_type: "system",
      body: `进入第 ${nextRound} 轮讨论。`,
      payload: { kind: "round", round: nextRound },
    })
    .select()
    .single();

  await admin.from("audit_logs").insert({
    actor_id: context.userId,
    action: "round_advanced",
    target_type: "issue",
    target_id: id,
    metadata: { from: nextRound - 1, to: nextRound },
  });

  return NextResponse.json({ positioning_round: nextRound, message }, { status: 200 });
}
