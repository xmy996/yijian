import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });

  const admin = createAdminClient();
  const { data: profile } = await admin.from("profiles").select("role").eq("id", user.id).maybeSingle();
  if (!profile || !["facilitator", "admin"].includes(profile.role)) {
    return NextResponse.json({ error: "FORBIDDEN" }, { status: 403 });
  }

  let body: { decision?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "INVALID_JSON" }, { status: 400 });
  }
  const decision = body.decision;
  if (decision !== "approved" && decision !== "rejected" && decision !== "pending") {
    return NextResponse.json({ error: "INVALID_REVIEW_DECISION" }, { status: 400 });
  }

  const { data: entry, error } = await admin
    .from("kb_entries")
    .update({ approved: decision === "approved", review_status: decision })
    .eq("id", id)
    .select("id, title, approved, review_status")
    .maybeSingle();
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  if (!entry) return NextResponse.json({ error: "KB_ENTRY_NOT_FOUND" }, { status: 404 });

  await admin.from("audit_logs").insert({
    actor_id: user.id,
    action: "kb_entry_reviewed",
    target_type: "kb_entry",
    target_id: id,
    metadata: { decision },
  });

  // AI 复盘生成的“经验卡片”：居委会核实后单独留痕，议见厅检索时不再显示“未核实”警示
  const title = (entry.title as string | null) ?? "";
  if (title.startsWith("【AI复盘】")) {
    await admin.from("audit_logs").insert({
      actor_id: user.id,
      action: decision === "approved" ? "experience_verified" : "experience_review_updated",
      target_type: "kb_entry",
      target_id: id,
      metadata: { decision, title },
    });
  }
  return NextResponse.json({ entry });
}
