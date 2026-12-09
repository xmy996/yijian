import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { isValidAvatarInput, normalizeAvatar } from "@/lib/avatar";
import { loadUserAvatar } from "@/lib/server/avatars";

/** 读取当前用户的头像配置（没有设置过时返回稳定生成的默认头像） */
export async function GET() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });

  const admin = createAdminClient();
  const avatar = await loadUserAvatar(admin, user.id);
  return NextResponse.json({ avatar });
}

/** 保存捏脸结果：脸型 / 发型 / 肤色 / 表情 / 配饰 / 背景色，全部白名单校验 */
export async function PUT(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "INVALID_JSON" }, { status: 400 });
  }

  if (!isValidAvatarInput(body)) {
    return NextResponse.json(
      { error: "INVALID_AVATAR", message: "头像只能从提供的脸型、发型、肤色、表情、配饰和背景色中选择" },
      { status: 400 }
    );
  }

  const avatar = normalizeAvatar(body);
  const admin = createAdminClient();
  const { error } = await admin.from("audit_logs").insert({
    actor_id: user.id,
    action: "avatar_updated",
    target_type: "user",
    target_id: user.id,
    metadata: avatar,
  });
  if (error) {
    return NextResponse.json({ error: "AVATAR_SAVE_FAILED", message: error.message }, { status: 400 });
  }

  return NextResponse.json({ avatar });
}
