import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { loadIssueContext } from "@/lib/server/issue-context";
import { insertHostMessage } from "@/lib/server/host-messages";
import { detectGroupSignals, type BehaviorTurn } from "@/lib/behavior-intel";

const THROTTLE_MS = 10 * 60 * 1000;

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

async function loadTurns(issueId: string): Promise<BehaviorTurn[]> {
  const admin = createAdminClient();
  const { data } = await admin
    .from("room_messages")
    .select("id, sender_id, body, message_type, payload, created_at")
    .eq("issue_id", issueId)
    .order("created_at", { ascending: false })
    .limit(24);
  return (data ?? [])
    .slice()
    .reverse()
    .map((row) => {
      const payload = record(row.payload);
      const isSystem = row.message_type === "system";
      return {
        id: row.id as string,
        sender_id: row.sender_id as string | null,
        body: (row.body as string | null) ?? null,
        created_at: row.created_at as string,
        is_host: isSystem || payload.host_ai === true || String(payload.author_name ?? "") === "小议",
      };
    });
}

/** 读取当前议题的行为智能信号：重复争论 / 情绪升级 / 偏题 / 沉默过久 */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  // 第七十阶段：行为智能读取同样走 loadIssueContext，校验登录与社区隔离
  const context = await loadIssueContext(id);
  if (!context) return NextResponse.json({ error: "UNAUTHORIZED_OR_NOT_FOUND" }, { status: 401 });

  const admin = createAdminClient();
  const { data: issue } = await admin
    .from("issues")
    .select("id, title, template_type, current_stage")
    .eq("id", id)
    .maybeSingle();
  if (!issue) return NextResponse.json({ error: "ISSUE_NOT_FOUND" }, { status: 404 });

  const turns = await loadTurns(id);
  const result = detectGroupSignals(turns, {
    issueTitle: (issue.title as string | null) ?? null,
    templateType: (issue.template_type as string | null) ?? null,
    now: new Date(),
  });
  return NextResponse.json({
    agent: "xiaoyi",
    issue_id: id,
    nudges: result.nudges,
    stats: result.stats,
    generated_at: new Date().toISOString(),
  });
}

/** 小议发出台阶/提醒前，必须由主持人或发起人在确认卡上确认 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const context = await loadIssueContext(id);
  if (!context) return NextResponse.json({ error: "UNAUTHORIZED_OR_NOT_FOUND" }, { status: 401 });
  if (!context.isHost && !context.isMember) {
    return NextResponse.json({ error: "NOT_ISSUE_MEMBER" }, { status: 403 });
  }

  let body: { kind?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "INVALID_JSON" }, { status: 400 });
  }
  const kind = typeof body.kind === "string" ? body.kind : "";
  if (!kind) return NextResponse.json({ error: "KIND_REQUIRED" }, { status: 400 });

  const admin = createAdminClient();
  const { data: issue } = await admin
    .from("issues")
    .select("id, title, template_type, created_by")
    .eq("id", id)
    .maybeSingle();
  if (!issue) return NextResponse.json({ error: "ISSUE_NOT_FOUND" }, { status: 404 });

  const since = new Date(Date.now() - THROTTLE_MS).toISOString();
  const { data: recent } = await admin
    .from("audit_logs")
    .select("id")
    .eq("action", "behavior_intervention_applied")
    .eq("target_type", "issue")
    .eq("target_id", id)
    .gte("created_at", since)
    .limit(1);
  if ((recent ?? []).length > 0) {
    return NextResponse.json(
      { error: "THROTTLED", message: "刚刚已经有小议的提醒发出，请 10 分钟后再试。" },
      { status: 429 }
    );
  }

  const turns = await loadTurns(id);
  const { nudges } = detectGroupSignals(turns, {
    issueTitle: (issue.title as string | null) ?? null,
    templateType: (issue.template_type as string | null) ?? null,
    now: new Date(),
  });
  const target = nudges.find((nudge) => nudge.kind === kind);
  if (!target) {
    return NextResponse.json({ error: "NO_SUCH_SIGNAL", message: "当前群聊没有检测到这个信号" }, { status: 400 });
  }

  const hostId = (issue.created_by as string | null) ?? context.userId;
  const message = await insertHostMessage(admin, id, hostId, target.suggested_line, "stepdown", {
    signal: target.kind,
    severity: target.severity,
    agent: "xiaoyi",
    confirmed_by: context.userId,
  });
  if (!message) {
    return NextResponse.json({ error: "INSERT_FAILED", message: "提醒发送失败，请稍后再试" }, { status: 400 });
  }

  await admin.from("audit_logs").insert({
    actor_id: context.userId,
    action: "behavior_intervention_applied",
    target_type: "issue",
    target_id: id,
    metadata: {
      kind: target.kind,
      severity: target.severity,
      evidence: target.evidence,
      message_id: message.id,
    },
  });

  return NextResponse.json({ ok: true, message_id: message.id, kind: target.kind });
}
