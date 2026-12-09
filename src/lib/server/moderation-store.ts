import type { createAdminClient } from "@/lib/supabase/admin";

type Admin = ReturnType<typeof createAdminClient>;

/**
 * 议题内的“只读/禁言”状态：不新增表，复用 audit_logs。
 * 以每个用户最新一条 member_muted / member_unmuted 记录为准。
 */
export async function getMutedUserIds(admin: Admin, issueId: string): Promise<string[]> {
  const { data } = await admin
    .from("audit_logs")
    .select("action, metadata, created_at")
    .eq("target_type", "issue")
    .eq("target_id", issueId)
    .in("action", ["member_muted", "member_unmuted"])
    .order("created_at", { ascending: true });
  const latest = new Map<string, string>();
  for (const row of data ?? []) {
    const userId = (row.metadata as Record<string, unknown> | null)?.user_id;
    if (typeof userId === "string") latest.set(userId, row.action as string);
  }
  return [...latest.entries()].filter(([, action]) => action === "member_muted").map(([userId]) => userId);
}

export async function isUserMuted(admin: Admin, issueId: string, userId: string): Promise<boolean> {
  const muted = await getMutedUserIds(admin, issueId);
  return muted.includes(userId);
}

export async function setUserMuted(
  admin: Admin,
  issueId: string,
  actorId: string,
  targetId: string,
  muted: boolean
) {
  const { error } = await admin.from("audit_logs").insert({
    actor_id: actorId,
    action: muted ? "member_muted" : "member_unmuted",
    target_type: "issue",
    target_id: issueId,
    metadata: { user_id: targetId },
  });
  if (error) throw error;
}
