import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { loadIssueContext } from "@/lib/server/issue-context";
import { buildingFor } from "@/lib/dashboard-visual";
import {
  anonymousDisplayName,
  anonymousStanceBody,
  normalizeAnonymousNote,
  normalizeAnonymousStance,
} from "@/lib/ownership";

/**
 * 第五十九阶段：沉默的旁观者一键表态。
 * 隐私底线：消息表不写 sender_id，前端只看到“楼栋 · 匿名邻居”；
 * 审计表只记录“谁提交过、选了什么倾向”，不保存匿名一句话，避免后台反查内容作者。
 */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const context = await loadIssueContext(id);
  if (!context) return NextResponse.json({ error: "UNAUTHORIZED_OR_NOT_FOUND" }, { status: 401 });
  if (!context.isMember && !context.isHost) {
    return NextResponse.json({ error: "NOT_ISSUE_MEMBER" }, { status: 403 });
  }
  const admin = createAdminClient();
  const { data } = await admin
    .from("room_messages")
    .select("id, body, payload, created_at")
    .eq("issue_id", id)
    .contains("payload", { kind: "anonymous_stance" })
    .order("created_at", { ascending: false })
    .limit(20);
  return NextResponse.json({
    stances: (data ?? []).map((row) => {
      const payload = (row.payload ?? {}) as Record<string, unknown>;
      return {
        id: row.id as string,
        body: (row.body as string) ?? "",
        stance: typeof payload.stance === "string" ? payload.stance : "neutral",
        author_name: typeof payload.author_name === "string" ? payload.author_name : anonymousDisplayName(buildingFor(id)),
        at: row.created_at as string,
      };
    }),
  });
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const context = await loadIssueContext(id);
  if (!context) return NextResponse.json({ error: "UNAUTHORIZED_OR_NOT_FOUND" }, { status: 401 });
  if (!context.isMember && !context.isHost) {
    return NextResponse.json({ error: "NOT_ISSUE_MEMBER", message: "先加入议题，才能匿名表态。" }, { status: 403 });
  }

  let body: { stance?: unknown; note?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "INVALID_JSON" }, { status: 400 });
  }
  const stance = normalizeAnonymousStance(body.stance);
  if (!stance) {
    return NextResponse.json({ error: "INVALID_STANCE", message: "请选择支持、反对或无所谓。" }, { status: 400 });
  }
  const note = normalizeAnonymousNote(body.note);
  const building = buildingFor(id);

  const admin = createAdminClient();
  const { data: inserted, error } = await admin
    .from("room_messages")
    .insert({
      issue_id: id,
      sender_id: null,
      message_type: "text",
      body: anonymousStanceBody(stance.stance, note),
      payload: {
        kind: "anonymous_stance",
        anonymous: true,
        stance: stance.stance,
        note,
        building,
        author_name: anonymousDisplayName(building),
        host_ai: false,
      },
    })
    .select("id, created_at")
    .single();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  await admin.from("audit_logs").insert({
    actor_id: context.userId,
    action: "anonymous_stance_submitted",
    target_type: "issue",
    target_id: id,
    metadata: { stance: stance.stance, has_note: Boolean(note), message_id: inserted?.id ?? null },
  });

  return NextResponse.json(
    {
      message: "已匿名发布。别人只会看到“匿名邻居”，不会看到你的名字。",
      id: inserted?.id ?? null,
    },
    { status: 201 }
  );
}
