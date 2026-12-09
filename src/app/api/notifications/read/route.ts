import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { isValidNotificationId } from "@/lib/notifications";

/** 标记通知已读：不新增表，写入 audit_logs（action = notification_read） */
export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });

  let body: { ids?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "INVALID_JSON" }, { status: 400 });
  }
  const ids = Array.isArray(body.ids)
    ? [...new Set(body.ids.filter((item): item is string => typeof item === "string"))].slice(0, 100)
    : [];
  const valid = ids.filter(isValidNotificationId);
  if (valid.length === 0) {
    return NextResponse.json({ error: "INVALID_NOTIFICATION_IDS" }, { status: 400 });
  }

  const admin = createAdminClient();
  const { data: readRows } = await admin
    .from("audit_logs")
    .select("metadata")
    .eq("actor_id", user.id)
    .eq("action", "notification_read")
    .order("created_at", { ascending: false })
    .limit(500);
  const already = new Set(
    (readRows ?? [])
      .map((row) => {
        const metadata = (row.metadata ?? {}) as Record<string, unknown>;
        return typeof metadata.notification_id === "string" ? metadata.notification_id : "";
      })
      .filter(Boolean)
  );
  const missing = valid.filter((id) => !already.has(id));
  if (missing.length > 0) {
    await admin.from("audit_logs").insert(
      missing.map((id) => ({
        actor_id: user.id,
        action: "notification_read",
        target_type: "notification",
        metadata: { notification_id: id },
      }))
    );
  }
  return NextResponse.json({ ok: true, marked: missing.length });
}
