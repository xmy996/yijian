import { NextResponse } from "next/server";
import { loadIssueContext } from "@/lib/server/issue-context";
import { createAdminClient } from "@/lib/supabase/admin";
import { getMediationStory, syncMediationStory } from "@/lib/server/mediation-story";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const context = await loadIssueContext(id);
  if (!context) return NextResponse.json({ error: "UNAUTHORIZED_OR_NOT_FOUND" }, { status: 401 });
  if (!context.isMember && !context.isHost) {
    return NextResponse.json({ error: "FORBIDDEN", message: "只有议题成员可以查看调停手记" }, { status: 403 });
  }
  const admin = createAdminClient();
  const result = await getMediationStory(admin, id);
  return NextResponse.json({
    story: result?.story ?? null,
    message_id: result?.message_id ?? null,
    created_at: result?.created_at ?? null,
  });
}

/** 为历史结案议题补生成；新结案议题由 advance 自动调用。只允许主持人或管理员触发模型。 */
export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const context = await loadIssueContext(id);
  if (!context) return NextResponse.json({ error: "UNAUTHORIZED_OR_NOT_FOUND" }, { status: 401 });
  const canManage = context.isHost || context.role === "facilitator" || context.role === "admin";
  if (!canManage) {
    return NextResponse.json({ error: "FORBIDDEN", message: "只有议题主持人或管理员可以整理调停手记" }, { status: 403 });
  }
  if (context.issue.current_stage !== "CLOSED") {
    return NextResponse.json({ error: "ISSUE_NOT_CLOSED", message: "议题结案后才能生成调停手记" }, { status: 409 });
  }
  const admin = createAdminClient();
  const result = await syncMediationStory(admin, id, context.userId);
  if (!result) {
    return NextResponse.json({ error: "STORY_GENERATION_FAILED", message: "手记暂时未能生成，请稍后重试" }, { status: 500 });
  }
  return NextResponse.json(result, { status: result.created ? 201 : 200 });
}
