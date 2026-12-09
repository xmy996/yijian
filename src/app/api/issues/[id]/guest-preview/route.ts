import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getIssueScope } from "@/lib/server/grid-store";

const SILENT_HEADER = { "x-yijian-silent": "1" };

/**
 * 访客预览：未登录用户可只读查看“全小区可见”的公共议题讨论。
 * - 楼栋级议题不向访客开放（返回 403）；
 * - 只返回公开消息流，不返回立场卡草稿、委托、审计等内部数据。
 */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const admin = createAdminClient();

  const [{ data: issue }, scope] = await Promise.all([
    admin
      .from("issues")
      .select("id, title, description, template_type, current_stage, consensus_threshold, created_at")
      .eq("id", id)
      .maybeSingle(),
    getIssueScope(admin, id),
  ]);

  if (!issue) {
    return NextResponse.json({ error: "ISSUE_NOT_FOUND" }, { status: 404, headers: SILENT_HEADER });
  }
  if (scope.scope === "building") {
    return NextResponse.json(
      { error: "BUILDING_RESTRICTED", message: "该议题仅对指定楼栋开放，请登录后查看。" },
      { status: 403, headers: SILENT_HEADER }
    );
  }

  const [{ data: messages }, { count }] = await Promise.all([
    admin
      .from("room_messages")
      .select("id, sender_id, message_type, body, payload, round_number, created_at")
      .eq("issue_id", id)
      .order("created_at", { ascending: false })
      .limit(100),
    admin.from("issue_members").select("user_id", { count: "exact", head: true }).eq("issue_id", id),
  ]);

  return NextResponse.json(
    {
      issue,
      scope,
      member_count: count ?? 0,
      messages: (messages ?? []).slice().reverse(),
      guest: true,
    },
    { headers: SILENT_HEADER }
  );
}
