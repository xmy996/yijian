import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { loadIssueContext } from "@/lib/server/issue-context";
import { buildIssueCovenant } from "@/lib/server/covenant";
import { ensureEvidence } from "@/lib/server/evidence";

/** 《社区公约（草案）》数据：只来自真实谈拢卡条款，不编造 */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const context = await loadIssueContext(id);
  if (!context) {
    return NextResponse.json(
      { error: "UNAUTHORIZED_OR_NOT_FOUND", message: "请先登录" },
      { status: 401 }
    );
  }
  const canView =
    context.isMember ||
    context.isHost ||
    context.role === "facilitator" ||
    context.role === "admin";
  if (!canView) {
    return NextResponse.json({ error: "FORBIDDEN", message: "仅议题成员或主持人可查看" }, { status: 403 });
  }

  const admin = createAdminClient();
  const { data: issue } = await admin
    .from("issues")
    .select("id, title, template_type, current_stage, closure_type")
    .eq("id", id)
    .maybeSingle();
  if (!issue) return NextResponse.json({ error: "ISSUE_NOT_FOUND" }, { status: 404 });

  const covenant = await buildIssueCovenant(admin, id);
  if (!covenant) {
    return NextResponse.json({
      covenant: null,
      issue,
      reason:
        issue.template_type !== "behavior_norms"
          ? "只有“行为规约”类议题会沉淀社区公约"
          : issue.current_stage !== "CLOSED"
            ? "议题尚未结案，暂不能生成正式公约草案"
            : "谈拢卡中还没有可提炼的共识条款",
    });
  }

  // 证据链：公约草案一旦生成即固化 SHA-256 指纹，后续查看时重算校验
  const evidence = await ensureEvidence(admin, {
    issueId: id,
    scope: "covenant",
    actorId: context.userId,
    core: {
      title: covenant.title,
      document_number: covenant.document_number,
      preamble: covenant.preamble,
      clauses: covenant.clauses,
      appendix: covenant.appendix,
      effect_text: covenant.effect_text,
      source_note: covenant.source_note,
    },
  });

  return NextResponse.json({ covenant, issue, evidence });
}
