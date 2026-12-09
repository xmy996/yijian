import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getActivationCodes } from "@/lib/server/activation";
import { roleLabel } from "@/lib/roles";

/**
 * 团队与权限（【系统设置 - 团队与权限】）。
 * GET：仅管理端可读，返回两类邀请码与现有官方成员名单。
 * PATCH：仅居委会主任可“取消某人的官方身份”（降级回普通居民）。
 * 邀请码只在此管理端接口返回，绝不进入居民端 bundle。
 */
export async function GET() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });

  const admin = createAdminClient();
  const { data: me } = await admin.from("profiles").select("role").eq("id", user.id).maybeSingle();
  if (!me || !["facilitator", "admin"].includes(me.role)) {
    return NextResponse.json({ error: "FORBIDDEN", message: "仅管理端可查看团队与邀请码" }, { status: 403 });
  }

  const { data: members } = await admin
    .from("profiles")
    .select("id, display_name, role, created_at")
    .in("role", ["admin", "facilitator"])
    .order("created_at", { ascending: true })
    .limit(200);

  return NextResponse.json({
    codes: getActivationCodes(),
    can_revoke: me.role === "admin",
    members: (members ?? []).map((row) => ({
      id: row.id,
      display_name: row.display_name,
      role: row.role,
      role_label: roleLabel(row.role as string),
      created_at: row.created_at,
      is_self: row.id === user.id,
    })),
  });
}

export async function PATCH(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });

  const admin = createAdminClient();
  const { data: me } = await admin.from("profiles").select("role").eq("id", user.id).maybeSingle();
  if (!me || me.role !== "admin") {
    return NextResponse.json({ error: "FORBIDDEN", message: "只有居委会主任可以调整官方成员" }, { status: 403 });
  }

  let body: { user_id?: unknown; action?: unknown };
  try {
    body = (await request.json()) as { user_id?: unknown; action?: unknown };
  } catch {
    return NextResponse.json({ error: "INVALID_JSON" }, { status: 400 });
  }
  const targetId = typeof body.user_id === "string" ? body.user_id : "";
  if (!targetId) return NextResponse.json({ error: "INVALID_USER" }, { status: 400 });
  if (targetId === user.id) {
    return NextResponse.json({ error: "SELF_REVOKE", message: "不能取消自己的官方身份" }, { status: 400 });
  }
  if (body.action !== "revoke") {
    return NextResponse.json({ error: "UNSUPPORTED_ACTION" }, { status: 400 });
  }

  const { data: target } = await admin.from("profiles").select("role").eq("id", targetId).maybeSingle();
  if (!target || !["admin", "facilitator"].includes(target.role)) {
    return NextResponse.json({ error: "NOT_OFFICIAL", message: "该成员不是官方身份" }, { status: 400 });
  }

  const { error } = await admin.from("profiles").update({ role: "resident" }).eq("id", targetId);
  if (error) {
    return NextResponse.json({ error: "UPDATE_FAILED", message: error.message }, { status: 500 });
  }

  await admin.from("audit_logs").insert({
    actor_id: user.id,
    action: "role_revoked",
    target_type: "user",
    target_id: targetId,
    metadata: { previous_role: target.role },
  });

  return NextResponse.json({ ok: true });
}
