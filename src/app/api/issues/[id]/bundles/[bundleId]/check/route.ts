import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { loadIssueContext } from "@/lib/server/issue-context";
import { evaluateConsensus, type EvaluationValue } from "@/lib/consensus-threshold";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string; bundleId: string }> }
) {
  const { id, bundleId } = await params;
  const context = await loadIssueContext(id);
  if (!context) return NextResponse.json({ error: "UNAUTHORIZED_OR_NOT_FOUND" }, { status: 401 });

  const canOperate = context.isHost || context.role === "facilitator" || context.role === "admin";
  if (!canOperate) {
    return NextResponse.json(
      { error: "FORBIDDEN", message: "只有议题发起人、主持人或管理员可以执行共识阈值判定" },
      { status: 403 }
    );
  }
  if (context.issue.current_stage !== "HYBRIDIZING") {
    return NextResponse.json(
      {
        error: "STAGE_NOT_HYBRIDIZING",
        message: `当前阶段为 ${context.issue.current_stage}，只能在 HYBRIDIZING 阶段判定阈值`,
      },
      { status: 409 }
    );
  }

  let body: { apply?: unknown };
  try {
    body = await request.json();
  } catch {
    body = {};
  }
  const apply = body.apply === true;

  const admin = createAdminClient();
  const [{ data: bundle }, { data: members }, { data: evaluations }] = await Promise.all([
    admin.from("proposal_bundles").select("id, issue_id, bundle_label").eq("id", bundleId).eq("issue_id", id).maybeSingle(),
    admin.from("issue_members").select("user_id").eq("issue_id", id),
    admin.from("bundle_evaluations").select("evaluation").eq("bundle_id", bundleId),
  ]);

  if (!bundle) {
    return NextResponse.json({ error: "BUNDLE_NOT_FOUND" }, { status: 404 });
  }

  const result = evaluateConsensus({
    evaluations: (evaluations ?? []).map((row) => row.evaluation as EvaluationValue),
    relatedPartyCount: (members ?? []).length,
    threshold: context.issue.consensus_threshold,
  });

  let issue: unknown = null;
  let applied = false;
  let applyError: string | null = null;

  if (apply && result.reached) {
    const { data, error } = await admin.rpc("advance_issue_stage", {
      p_issue_id: id,
      p_next_stage: "CONSOLIDATING",
      p_actor: context.userId,
      p_closure_type: null,
      p_metadata: { bundle_id: bundleId, acceptable_rate: result.acceptableRate },
    });
    if (error) {
      applyError = error.message;
    } else {
      issue = data;
      applied = true;
    }
  }

  await admin.from("audit_logs").insert({
    actor_id: context.userId,
    action: "consensus_threshold_checked",
    target_type: "proposal_bundle",
    target_id: bundleId,
    metadata: {
      issue_id: id,
      reached: result.reached,
      acceptable_rate: result.acceptableRate,
      unacceptable_count: result.unacceptableCount,
      applied,
      apply_error: applyError,
    },
  });

  if (applyError) {
    return NextResponse.json(
      { error: "APPLY_TRANSITION_FAILED", message: applyError, result },
      { status: 409 }
    );
  }

  return NextResponse.json({
    result,
    applied,
    issue,
    note: apply && !result.reached ? "阈值未达到，议题保持 HYBRIDIZING，未做任何阶段推进。" : null,
  });
}
