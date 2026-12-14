import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { loadIssueContext } from "@/lib/server/issue-context";
import { checkMessagePolicy } from "@/lib/message-policy";
import { maybeInterveneOnTension } from "@/lib/server/host-messages";
import { isUserMuted } from "@/lib/server/moderation-store";
import { toGuestMessage } from "@/lib/privacy-mask";
import { resolveDisplayName } from "@/lib/privacy";

/** 访客最多看最近 50 条，且不可继续下拉翻历史，避免整站被爬 */
const GUEST_LIMIT = 50;

/** 给消息补上真实发言人昵称：payload 里没有 author_name 时，从 profiles 回填 */
async function attachAuthorNames(
  admin: ReturnType<typeof createAdminClient>,
  rows: Array<Record<string, unknown>>
) {
  const senderIds = [
    ...new Set(rows.map((row) => row.sender_id).filter((value): value is string => typeof value === "string")),
  ];
  if (senderIds.length === 0) return rows;
  const { data: profiles } = await admin.from("profiles").select("id, display_name").in("id", senderIds);
  const nameMap = new Map(
    (profiles ?? []).map((profile) => [
      profile.id as string,
      resolveDisplayName(profile.display_name as string | null, profile.id as string),
    ])
  );
  return rows.map((row) => {
    const payload = (row.payload ?? {}) as Record<string, unknown>;
    if (payload.author_name === "小议" || payload.host_ai === true) return row;
    const existing = typeof payload.author_name === "string" ? payload.author_name.trim() : "";
    // 历史种子数据把作者写成了“议题成员”，同样按 profiles 回填真实昵称
    if (existing && existing !== "议题成员") return row;
    const senderId = typeof row.sender_id === "string" ? row.sender_id : null;
    const name = (senderId ? nameMap.get(senderId) : null) ?? "一位邻居";
    return { ...row, payload: { ...payload, author_name: name } };
  });
}

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const context = await loadIssueContext(id);

  // 访客模式：未登录也能看公开议题的最近 50 条，但所有隐私字段掩码、禁止翻页
  if (!context) {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      const admin = createAdminClient();
      const { data: issueRow } = await admin.from("issues").select("id").eq("id", id).maybeSingle();
      if (!issueRow) {
        return NextResponse.json({ error: "NOT_FOUND", message: "议题不存在" }, { status: 404 });
      }
      const { data: guestRows, error: guestError } = await admin
        .from("room_messages")
        .select("*")
        .eq("issue_id", id)
        .order("created_at", { ascending: false })
        .limit(GUEST_LIMIT);
      if (guestError) {
        return NextResponse.json({ error: "MESSAGE_LOAD_FAILED", message: guestError.message }, { status: 500 });
      }
      return NextResponse.json({
        messages: (guestRows ?? []).slice().reverse().map((row) => toGuestMessage(row)),
        has_more: false,
        guest: true,
        guest_limit: GUEST_LIMIT,
      });
    }
    return NextResponse.json({ error: "UNAUTHORIZED_OR_NOT_FOUND", message: "请先登录，且议题需存在" }, { status: 401 });
  }
  const canRead =
    context.isMember ||
    context.isHost ||
    ["facilitator", "admin"].includes(context.role) ||
    context.role === "observer";
  if (!canRead) {
    return NextResponse.json({ error: "FORBIDDEN", message: "加入议题后才能查看历史消息" }, { status: 403 });
  }

  const url = new URL(request.url);
  const before = url.searchParams.get("before");
  const requested = Number(url.searchParams.get("limit") ?? 50);
  const limit = Number.isFinite(requested) ? Math.min(100, Math.max(1, Math.floor(requested))) : 50;

  const admin = createAdminClient();
  let query = admin
    .from("room_messages")
    .select("*")
    .eq("issue_id", id)
    .order("created_at", { ascending: false })
    .limit(limit);
  if (before && !Number.isNaN(Date.parse(before))) {
    query = query.lt("created_at", before);
  }
  const { data, error } = await query;
  if (error) {
    return NextResponse.json({ error: "MESSAGE_LOAD_FAILED", message: error.message }, { status: 500 });
  }
  const rows = (data ?? []).slice().reverse();
  const enriched = await attachAuthorNames(admin, rows as Array<Record<string, unknown>>);
  return NextResponse.json({ messages: enriched, has_more: (data ?? []).length === limit });
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const context = await loadIssueContext(id);
  if (!context) {
    return NextResponse.json({ error: "UNAUTHORIZED_OR_NOT_FOUND", message: "请先登录，且议题需存在" }, { status: 401 });
  }

  let body: { message_type?: unknown; body?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "INVALID_JSON" }, { status: 400 });
  }

  const messageType = typeof body.message_type === "string" ? body.message_type : "text";
  const text = typeof body.body === "string" ? body.body.trim() : "";

  const policy = checkMessagePolicy({
    messageType,
    stage: context.issue.current_stage,
    isMember: context.isMember,
    isHost: context.isHost,
    role: context.role,
  });
  if (!policy.ok) {
    return NextResponse.json({ error: policy.code, message: policy.message }, { status: policy.status });
  }

  if (messageType !== "system" && !text) {
    return NextResponse.json({ error: "EMPTY_MESSAGE", message: "消息内容不能为空" }, { status: 400 });
  }

  const admin = createAdminClient();
  if (messageType !== "system" && (await isUserMuted(admin, id, context.userId))) {
    return NextResponse.json(
      { error: "MUTED", message: "你已被主持人设为只读，暂时不能发言；如有疑问请联系主持人解除。" },
      { status: 403 }
    );
  }
  const { data: message, error } = await admin
    .from("room_messages")
    .insert({
      issue_id: id,
      sender_id: context.userId,
      message_type: messageType,
      body: messageType === "system" ? text : text,
      payload: {},
    })
    .select()
    .single();

  if (error) {
    // 数据库冻结触发器兜底
    const frozen = error.message.includes("ISSUE_FROZEN_READ_ONLY");
    return NextResponse.json(
      {
        error: frozen ? "ISSUE_FROZEN" : "MESSAGE_INSERT_FAILED",
        message: frozen ? "议题已冻结，当前只能发送系统消息" : error.message,
      },
      { status: frozen ? 409 : 400 }
    );
  }

  if (messageType === "system") {
    await admin.from("audit_logs").insert({
      actor_id: context.userId,
      action: "system_message_sent",
      target_type: "issue",
      target_id: id,
      metadata: { message_id: message.id },
    });
  }

  // 小议主动劝架：检测到过激或连续对呛时，以系统消息插入提醒（带节流）
  const hostMessage = await maybeInterveneOnTension(
    admin,
    id,
    (context.issue.created_by as string | null) ?? null
  );

  return NextResponse.json({ message, host_message: hostMessage }, { status: 201 });
}
