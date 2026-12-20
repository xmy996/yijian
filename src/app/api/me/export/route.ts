import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * 居民数据权利：一键导出个人数据（JSON）。
 * 匿名表态不含原文（只含表态类型 + 时间 + 议题 ID）。
 */
export async function GET() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });

  const admin = createAdminClient();
  const { data: profile } = await admin
    .from("profiles")
    .select("id, display_name, role, created_at")
    .eq("id", user.id)
    .maybeSingle();
  const { data: neg } = await admin.from("negotiation_profiles").select("value_tags, concern_domains, expression_style").eq("user_id", user.id).maybeSingle();

  // 公开立场卡（不含匿名表态原文）
  const { data: cards } = await admin
    .from("position_cards")
    .select("id, issue_id, position, reasons, acceptable_boundaries, status, round_number, created_at")
    .eq("user_id", user.id)
    .order("created_at", { ascending: false });

  // 参与的议题（作为成员）
  const { data: memberships } = await admin
    .from("issue_members")
    .select("issue_id, stakeholder_type, joined_at")
    .eq("user_id", user.id);

  // 任务
  const { data: tasks } = await admin
    .from("tasks")
    .select("id, issue_id, description, due_date, status")
    .eq("assignee", user.id)
    .order("created_at", { ascending: false });

  const exportData = {
    exported_at: new Date().toISOString(),
    version: 1,
    profile: profile ?? null,
    negotiation_profile: neg ?? null,
    position_cards: cards ?? [],
    issue_memberships: memberships ?? [],
    tasks: tasks ?? [],
    note: "匿名表态原文不属于个人数据，不包含在导出中；若有消息原文需导出，请另行联系居委会核实。",
  };

  return NextResponse.json(exportData, {
    headers: {
      "Content-Disposition": `attachment; filename="yijian-export-${user.id.slice(0, 8)}-${new Date().toISOString().slice(0, 10)}.json"`,
    },
  });
}
