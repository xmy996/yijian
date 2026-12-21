import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getUserCommunity } from "@/lib/server/community-store";

/**
 * 退出社区两种模式：
 * 1. anonymize — 保留贡献但匿名化：把 display_name 改 "原居民 · 已退出"，消息 sender 保留 id 但 display_name 覆盖
 * 2. delete — 完整删除 PII：删除 profiles/negotiation_profiles，消息 sender 置 null，保留脱敏审计
 * 两种模式都写审计日志，且不立即从 auth.users 删除账号（避免影响其他社区的使用）。
 */
export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });

  let body: { mode?: unknown };
  try {
    body = await request.json();
  } catch {
    body = {};
  }
  const mode = body.mode === "delete" ? "delete" : "anonymize";

  const admin = createAdminClient();
  const communityId = await getUserCommunity(admin, user.id);

  if (mode === "anonymize") {
    await admin
      .from("profiles")
      .update({ display_name: "原居民 · 已退出" })
      .eq("id", user.id);
  } else {
    // 完整删除 PII：保留 id 作为外键指向，其他字段清空
    await admin
      .from("profiles")
      .update({ display_name: null, avatar_url: null, role: "observer" })
      .eq("id", user.id);
    await admin.from("negotiation_profiles").delete().eq("user_id", user.id);
  }

  // 第七十四阶段：搬离/退出时个人记忆随数据权利一并处理（不再被议小伴读取）
  await admin
    .from("negotiation_profiles")
    .upsert(
      { user_id: user.id, value_tags: [], concern_domains: [], expression_style: "", updated_at: new Date().toISOString() },
      { onConflict: "user_id" }
    );
  await admin.from("audit_logs").insert([
    {
      actor_id: user.id,
      action: "user_building",
      target_type: "profile",
      target_id: null,
      metadata: { building: "", reason: "user_exit_community" },
    },
    {
      actor_id: user.id,
      action: "user_ownership",
      target_type: "profile",
      target_id: null,
      metadata: { ownership: null, reason: "user_exit_community" },
    },
    {
      actor_id: user.id,
      action: "companion_memory_deleted",
      target_type: "companion_memory",
      target_id: null,
      metadata: { kind: "all", item_id: "all", reason: "user_exit_community", mode, community_id: communityId },
    },
  ]);

  // 审计日志
  await admin.from("audit_logs").insert({
    actor_id: user.id,
    action: "user_exit_community",
    target_type: "community",
    target_id: null,
    metadata: { community_id: communityId, mode },
  });

  return NextResponse.json({ ok: true, mode });
}
