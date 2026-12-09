import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

/** 首次登录后确认《社区议事隐私与文明公约》，确认记录存审计日志。 */
export async function GET() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });

  const admin = createAdminClient();
  const { data } = await admin
    .from("audit_logs")
    .select("created_at")
    .eq("actor_id", user.id)
    .eq("action", "privacy_consent")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  return NextResponse.json({ consented: Boolean(data), consented_at: data?.created_at ?? null });
}

export async function POST() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });

  const admin = createAdminClient();
  const { error } = await admin.from("audit_logs").insert({
    actor_id: user.id,
    action: "privacy_consent",
    target_type: "profile",
    target_id: user.id,
    metadata: { version: "community-civility-v1" },
  });
  if (error) return NextResponse.json({ error: "CONSENT_SAVE_FAILED", message: error.message }, { status: 500 });
  return NextResponse.json({ consented: true });
}
