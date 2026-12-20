import type { createAdminClient } from "@/lib/supabase/admin";

type Admin = ReturnType<typeof createAdminClient>;

/**
 * 第六十九阶段：议题发起后，在社区大群生成一条“议题已发起”卡片。
 * 复用 audit_logs(action=community_group_message) + metadata.kind=issue_launch，不新增表。
 */
export async function postIssueLaunchCard(
  admin: Admin,
  input: {
    actorId: string;
    communityId: string | null | undefined;
    issue: { id: string; title: string };
  }
): Promise<void> {
  if (!input.communityId) return;
  await admin.from("audit_logs").insert({
    actor_id: input.actorId,
    action: "community_group_message",
    target_type: "community_group",
    target_id: null,
    metadata: {
      community_id: input.communityId,
      body: `议题已发起：「${input.issue.title}」。感兴趣的邻居可以点“加入议题群”，只在确认后加入，不自动拉全小区。`,
      author_id: input.actorId,
      author_name: "小议",
      author_role: "host",
      kind: "issue_launch",
      issue_id: input.issue.id,
      issue_title: input.issue.title,
      host_ai: true,
    },
  });
}
