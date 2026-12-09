import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { decideActivation } from "@/lib/server/activation";
import { roleLabel } from "@/lib/roles";

/**
 * 官方身份激活：所有新用户默认 resident，只有输入正确暗号才升级为
 * admin（居委会主任）或 facilitator（物业/协管员）。
 * 激活码只在服务端比对，不回传到前端；升级动作写入 audit_logs 留痕（不存暗号本身）。
 */
export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });

  let body: { code?: unknown };
  try {
    body = (await request.json()) as { code?: unknown };
  } catch {
    return NextResponse.json({ error: "INVALID_JSON" }, { status: 400 });
  }
  const code = typeof body.code === "string" ? body.code : "";

  const admin = createAdminClient();
  const { data: profile } = await admin.from("profiles").select("role").eq("id", user.id).maybeSingle();
  const currentRole = (profile?.role as string | null) ?? "resident";

  const decision = decideActivation(currentRole, code);
  if (!decision.ok) {
    return NextResponse.json(
      { error: decision.code, message: decision.message },
      { status: decision.code === "INVALID_CODE" ? 400 : 409 }
    );
  }

  const { error } = await admin.from("profiles").update({ role: decision.role }).eq("id", user.id);
  if (error) {
    return NextResponse.json({ error: "UPDATE_FAILED", message: error.message }, { status: 500 });
  }

  await admin.from("audit_logs").insert({
    actor_id: user.id,
    action: "role_activated",
    target_type: "user",
    target_id: user.id,
    metadata: { role: decision.role, method: "activation_code", previous_role: currentRole },
  });

  return NextResponse.json({
    role: decision.role,
    role_label: roleLabel(decision.role),
    message: `认证成功，你现在的身份是「${decision.label}」。`,
  });
}
