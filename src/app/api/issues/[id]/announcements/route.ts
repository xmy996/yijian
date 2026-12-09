import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { loadIssueContext } from "@/lib/server/issue-context";

const OFFICIAL_TYPES = new Set(["committee", "property_management"]);

/** 居委会 / 物业以官方身份发布公告（信息提供，而非表态） */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const context = await loadIssueContext(id);
  if (!context) {
    return NextResponse.json({ error: "UNAUTHORIZED_OR_NOT_FOUND" }, { status: 401 });
  }

  let body: { body?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "INVALID_JSON" }, { status: 400 });
  }
  const text = typeof body.body === "string" ? body.body.trim() : "";
  if (!text) return NextResponse.json({ error: "EMPTY_ANNOUNCEMENT" }, { status: 400 });
  if (text.length > 2000) return NextResponse.json({ error: "ANNOUNCEMENT_TOO_LONG" }, { status: 400 });

  const admin = createAdminClient();
  const { data: membership } = await admin
    .from("issue_members")
    .select("stakeholder_type")
    .eq("issue_id", id)
    .eq("user_id", context.userId)
    .maybeSingle();

  const stakeholder = (membership?.stakeholder_type as string | undefined) ?? "";
  const isOfficial = OFFICIAL_TYPES.has(stakeholder);
  const canManage = context.isHost || context.role === "facilitator" || context.role === "admin";
  if (!isOfficial && !canManage) {
    return NextResponse.json(
      { error: "FORBIDDEN", message: "只有居委会、物业或主持人可以发布官方公告" },
      { status: 403 }
    );
  }

  const roleLabel = stakeholder === "property_management" ? "物业" : "居委会";
  const { data: message, error } = await admin
    .from("room_messages")
    .insert({
      issue_id: id,
      sender_id: context.userId,
      message_type: "system",
      body: text,
      payload: {
        author_name: `${context.displayName}（${roleLabel}）`,
        official: true,
        official_role: stakeholder || "committee",
        kind: "announcement",
      },
    })
    .select()
    .single();

  if (error) {
    return NextResponse.json({ error: "ANNOUNCEMENT_FAILED", message: error.message }, { status: 400 });
  }

  await admin.from("audit_logs").insert({
    actor_id: context.userId,
    action: "official_announcement_sent",
    target_type: "issue",
    target_id: id,
    metadata: { message_id: message.id, official_role: stakeholder || "committee" },
  });

  return NextResponse.json({ message }, { status: 201 });
}
