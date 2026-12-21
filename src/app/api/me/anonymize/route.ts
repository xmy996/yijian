import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { ANONYMOUS_NAME, anonymizeMessagePayload } from "@/lib/privacy";

/** 用户主动申请脱敏：真名从个人资料、历史消息与立场卡作者名中移除，发言内容保留。 */
export async function POST() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });

  const admin = createAdminClient();
  const { data: messages, error: readError } = await admin
    .from("room_messages")
    .select("id, payload")
    .eq("sender_id", user.id)
    .limit(2000);
  if (readError) {
    return NextResponse.json({ error: "ANONYMIZE_READ_FAILED", message: readError.message }, { status: 500 });
  }

  const rows = messages ?? [];
  for (let start = 0; start < rows.length; start += 10) {
    await Promise.all(
      rows.slice(start, start + 10).map((message) => {
        return admin
          .from("room_messages")
          .update({ payload: anonymizeMessagePayload(message.payload) })
          .eq("id", message.id);
      })
    );
  }

  // 立场卡作者名由 profiles 实时关联，更新个人资料即可同步脱敏
  const { error: profileError } = await admin
    .from("profiles")
    .update({ display_name: ANONYMOUS_NAME })
    .eq("id", user.id);
  if (profileError) {
    return NextResponse.json(
      { error: "ANONYMIZE_FAILED", message: profileError.message },
      { status: 500 }
    );
  }

  // 第七十四阶段：脱敏时一并清掉议小伴记住的个人档案与关注，不再注入后续对话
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
      metadata: { building: "", reason: "user_anonymized" },
    },
    {
      actor_id: user.id,
      action: "user_ownership",
      target_type: "profile",
      target_id: null,
      metadata: { ownership: null, reason: "user_anonymized" },
    },
    {
      actor_id: user.id,
      action: "companion_memory_deleted",
      target_type: "companion_memory",
      target_id: null,
      metadata: { kind: "all", item_id: "all", reason: "user_anonymized" },
    },
    {
      actor_id: user.id,
      action: "user_anonymized",
      target_type: "profile",
      target_id: user.id,
      metadata: { messages_updated: rows.length },
    },
  ]);

  return NextResponse.json({ anonymized: true, display_name: ANONYMOUS_NAME, messages_updated: rows.length });
}
