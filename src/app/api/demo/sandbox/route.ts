import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  DEMO_ACTION_EVENT,
  DEMO_ACTION_RESET,
  DEMO_COMMUNITY_ID,
  DEMO_TARGET_TYPE,
  sanitizeDemoEvent,
  type DemoEvent,
} from "@/lib/demo-sandbox";

export const dynamic = "force-dynamic";

/**
 * 演示沙盘事件：只读写 audit_logs 中 target_type = demo_cuifang 的演示记录。
 * 不需要登录（成果预览/角色体验），但绝不触碰真实社区表、room_messages 或 issues。
 */
export async function GET() {
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("audit_logs")
    .select("action, metadata, created_at")
    .eq("target_type", DEMO_TARGET_TYPE)
    .in("action", [DEMO_ACTION_EVENT, DEMO_ACTION_RESET])
    .order("created_at", { ascending: true })
    .limit(1000);
  if (error) {
    return NextResponse.json({ error: "DEMO_LOAD_FAILED", message: error.message }, { status: 500 });
  }
  const rows = data ?? [];
  let resetIndex = -1;
  rows.forEach((row, index) => {
    if (row.action === DEMO_ACTION_RESET) resetIndex = index;
  });
  const active = rows.slice(resetIndex + 1);
  const events: DemoEvent[] = [];
  for (const row of active) {
    if (row.action !== DEMO_ACTION_EVENT) continue;
    const meta = (row.metadata ?? {}) as { event?: unknown };
    const clean = sanitizeDemoEvent(meta.event);
    if (clean) events.push(clean);
  }
  return NextResponse.json({
    ok: true,
    community_id: DEMO_COMMUNITY_ID,
    events,
    reset_at: resetIndex >= 0 ? rows[resetIndex]?.created_at ?? null : null,
  });
}

export async function POST(request: Request) {
  let body: { action?: string; event?: unknown };
  try {
    body = (await request.json()) as { action?: string; event?: unknown };
  } catch {
    return NextResponse.json({ error: "INVALID_JSON" }, { status: 400 });
  }
  const admin = createAdminClient();
  const action = body.action;

  if (action === "reset") {
    const { error } = await admin.from("audit_logs").insert({
      actor_id: null,
      action: DEMO_ACTION_RESET,
      target_type: DEMO_TARGET_TYPE,
      target_id: null,
      metadata: { demo: true, community_id: DEMO_COMMUNITY_ID, reset_at: new Date().toISOString() },
    });
    if (error) return NextResponse.json({ error: "DEMO_RESET_FAILED", message: error.message }, { status: 500 });
    return NextResponse.json({ ok: true, events: [], reset_at: new Date().toISOString() });
  }

  if (action === "event") {
    const event = sanitizeDemoEvent(body.event);
    if (!event) {
      return NextResponse.json({ error: "INVALID_EVENT", message: "演示事件格式不合法或包含不允许的字段" }, { status: 400 });
    }
    const { error } = await admin.from("audit_logs").insert({
      actor_id: null,
      action: DEMO_ACTION_EVENT,
      target_type: DEMO_TARGET_TYPE,
      target_id: null,
      metadata: { demo: true, sandbox_only: true, community_id: DEMO_COMMUNITY_ID, event },
    });
    if (error) return NextResponse.json({ error: "DEMO_WRITE_FAILED", message: error.message }, { status: 500 });
    return NextResponse.json({ ok: true, event });
  }

  return NextResponse.json({ error: "UNKNOWN_ACTION" }, { status: 400 });
}
