import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { loadIssueContext } from "@/lib/server/issue-context";
import { getJoinPolicy, setJoinPolicy, type JoinPolicy } from "@/lib/server/join-governance";

/** 读取本议题的加入方式：open（公开）/ approval（需审批） */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const context = await loadIssueContext(id);
  if (!context) return NextResponse.json({ error: "UNAUTHORIZED_OR_NOT_FOUND" }, { status: 401 });

  const admin = createAdminClient();
  const policy = await getJoinPolicy(admin, id);
  return NextResponse.json({ policy });
}

/** 主持人设置加入方式 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const context = await loadIssueContext(id);
  if (!context) return NextResponse.json({ error: "UNAUTHORIZED_OR_NOT_FOUND" }, { status: 401 });

  const canManage = context.isHost || context.role === "facilitator" || context.role === "admin";
  if (!canManage) return NextResponse.json({ error: "FORBIDDEN" }, { status: 403 });

  let body: { policy?: unknown };
  try {
    body = (await request.json()) as { policy?: unknown };
  } catch {
    return NextResponse.json({ error: "INVALID_JSON" }, { status: 400 });
  }
  const policy = body.policy;
  if (policy !== "open" && policy !== "approval") {
    return NextResponse.json({ error: "INVALID_POLICY" }, { status: 400 });
  }

  const admin = createAdminClient();
  try {
    await setJoinPolicy(admin, id, context.userId, policy as JoinPolicy);
  } catch (error) {
    return NextResponse.json(
      { error: "SET_POLICY_FAILED", message: error instanceof Error ? error.message : String(error) },
      { status: 500 }
    );
  }
  return NextResponse.json({ policy });
}
