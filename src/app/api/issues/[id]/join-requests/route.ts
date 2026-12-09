import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { loadIssueContext } from "@/lib/server/issue-context";
import { decideJoinRequest, listPendingJoinRequests } from "@/lib/server/join-governance";

function canManageIssue(context: Awaited<ReturnType<typeof loadIssueContext>>): boolean {
  if (!context) return false;
  return context.isHost || context.role === "facilitator" || context.role === "admin";
}

/** 主持人查看待审批的加入申请 */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const context = await loadIssueContext(id);
  if (!context) return NextResponse.json({ error: "UNAUTHORIZED_OR_NOT_FOUND" }, { status: 401 });
  if (!canManageIssue(context)) return NextResponse.json({ error: "FORBIDDEN" }, { status: 403 });

  const admin = createAdminClient();
  const requests = await listPendingJoinRequests(admin, id);
  return NextResponse.json({ requests });
}

/** 主持人审批：decision = approved | rejected */
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const context = await loadIssueContext(id);
  if (!context) return NextResponse.json({ error: "UNAUTHORIZED_OR_NOT_FOUND" }, { status: 401 });
  if (!canManageIssue(context)) return NextResponse.json({ error: "FORBIDDEN" }, { status: 403 });

  let body: { request_id?: unknown; decision?: unknown };
  try {
    body = (await request.json()) as { request_id?: unknown; decision?: unknown };
  } catch {
    return NextResponse.json({ error: "INVALID_JSON" }, { status: 400 });
  }
  const requestId = typeof body.request_id === "string" ? body.request_id : "";
  const decision = body.decision;
  if (!requestId || (decision !== "approved" && decision !== "rejected")) {
    return NextResponse.json({ error: "INVALID_DECISION" }, { status: 400 });
  }

  const admin = createAdminClient();
  const result = await decideJoinRequest(admin, id, context.userId, requestId, decision);
  if (!result.ok) {
    return NextResponse.json({ error: result.error ?? "DECIDE_FAILED" }, { status: 400 });
  }
  const requests = await listPendingJoinRequests(admin, id);
  return NextResponse.json({ decided: decision, requests });
}
