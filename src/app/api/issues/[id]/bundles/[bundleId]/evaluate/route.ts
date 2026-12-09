import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { loadIssueContext } from "@/lib/server/issue-context";

const EVALUATIONS = ["acceptable", "discussable", "unacceptable"] as const;

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string; bundleId: string }> }
) {
  const { id, bundleId } = await params;
  const context = await loadIssueContext(id);
  if (!context) return NextResponse.json({ error: "UNAUTHORIZED_OR_NOT_FOUND" }, { status: 401 });
  if (!context.isMember && !context.isHost) {
    return NextResponse.json({ error: "NOT_ISSUE_MEMBER", message: "只有议题成员可以参与盲评" }, { status: 403 });
  }
  if (context.issue.current_stage !== "HYBRIDIZING") {
    return NextResponse.json(
      {
        error: "STAGE_NOT_HYBRIDIZING",
        message: `当前阶段为 ${context.issue.current_stage}，只能在 HYBRIDIZING 阶段盲评方案包`,
      },
      { status: 409 }
    );
  }

  let body: { evaluation?: unknown; reason?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "INVALID_JSON" }, { status: 400 });
  }

  const evaluation = typeof body.evaluation === "string" ? body.evaluation : "";
  if (!EVALUATIONS.includes(evaluation as (typeof EVALUATIONS)[number])) {
    return NextResponse.json(
      { error: "INVALID_EVALUATION", message: "评价只能是 acceptable / discussable / unacceptable" },
      { status: 400 }
    );
  }
  const reason = typeof body.reason === "string" && body.reason.trim() ? body.reason.trim().slice(0, 500) : null;

  const admin = createAdminClient();
  const { data: bundle } = await admin
    .from("proposal_bundles")
    .select("id, issue_id")
    .eq("id", bundleId)
    .eq("issue_id", id)
    .maybeSingle();
  if (!bundle) {
    return NextResponse.json({ error: "BUNDLE_NOT_FOUND" }, { status: 404 });
  }

  const { data: own, error } = await admin
    .from("bundle_evaluations")
    .upsert(
      {
        bundle_id: bundleId,
        user_id: context.userId,
        evaluation,
        reason,
      },
      { onConflict: "bundle_id,user_id" }
    )
    .select()
    .single();

  if (error) {
    return NextResponse.json({ error: "EVALUATION_FAILED", message: error.message }, { status: 400 });
  }

  const { data: rows } = await admin
    .from("bundle_evaluations")
    .select("evaluation")
    .eq("bundle_id", bundleId);

  const stats = { acceptable: 0, discussable: 0, unacceptable: 0, total: 0 };
  for (const row of rows ?? []) {
    stats.total += 1;
    if (row.evaluation === "acceptable") stats.acceptable += 1;
    if (row.evaluation === "discussable") stats.discussable += 1;
    if (row.evaluation === "unacceptable") stats.unacceptable += 1;
  }

  await admin.from("audit_logs").insert({
    actor_id: context.userId,
    action: "bundle_evaluated",
    target_type: "proposal_bundle",
    target_id: bundleId,
    metadata: { issue_id: id, evaluation },
  });

  return NextResponse.json(
    {
      evaluation: own,
      // 只返回计数，不返回任何其他评价者身份
      stats,
      note: "盲评只展示聚合计数，任何成员都无法看到其他人投了什么。",
    },
    { status: 200 }
  );
}
