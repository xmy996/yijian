import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { buildNotifications } from "@/lib/notifications";
import { DEFAULT_COMMUNITY_ID } from "@/lib/community";
import { logBelongsToCommunity } from "@/lib/community-isolation";
import {
  getIssueCommunityMap,
  getUserCommunityAccess,
  resolveIssueCommunity,
} from "@/lib/server/community-store";

/** 站内通知中心：由任务、议见厅关键事件与复议记录实时聚合（按当前社区隔离） */
export async function GET() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "UNAUTHORIZED", items: [], unread_count: 0 }, { status: 401 });

  const admin = createAdminClient();
  const since = new Date(Date.now() - 14 * 24 * 60 * 60 * 1000).toISOString();
  const access = await getUserCommunityAccess(admin, user.id);
  // 第七十一阶段：未选小区不聚合任何别区通知；已选小区只按当前社区计算未读红点
  if (!access.communityId) {
    return NextResponse.json({ items: [], unread_count: 0, needs_community: true });
  }
  const communityId = access.communityId;

  const [{ data: memberships }, { data: tasks }, { data: readRows }] = await Promise.all([
    admin.from("issue_members").select("issue_id").eq("user_id", user.id).limit(500),
    admin
      .from("tasks")
      .select("id, issue_id, description, due_date, status, created_at")
      .eq("assignee", user.id)
      .neq("status", "done")
      .gte("created_at", since)
      .order("created_at", { ascending: false })
      .limit(30),
    admin
      .from("audit_logs")
      .select("metadata")
      .eq("actor_id", user.id)
      .eq("action", "notification_read")
      .order("created_at", { ascending: false })
      .limit(500),
  ]);

  const memberIssueIds = [...new Set((memberships ?? []).map((row) => row.issue_id as string))];
  const communityMap = await getIssueCommunityMap(admin, memberIssueIds);
  const issueIds = memberIssueIds.filter((id) => resolveIssueCommunity(id, communityMap) === communityId);
  const scopedIssueIdSet = new Set(issueIds);
  const scopedTasks = (tasks ?? []).filter((task) => scopedIssueIdSet.has(task.issue_id as string));

  const [messagesResult, reconsiderResult, wishResult] = await Promise.all([
    issueIds.length
      ? admin
          .from("room_messages")
          .select("id, issue_id, sender_id, body, payload, created_at")
          .in("issue_id", issueIds)
          .gte("created_at", since)
          .order("created_at", { ascending: false })
          .limit(300)
      : Promise.resolve({ data: [] as Array<Record<string, unknown>> }),
    issueIds.length
      ? admin
          .from("audit_logs")
          .select("id, target_id, created_at")
          .eq("action", "reconsideration_granted")
          .in("target_id", issueIds)
          .gte("created_at", since)
          .order("created_at", { ascending: false })
          .limit(50)
      : Promise.resolve({ data: [] as Array<Record<string, unknown>> }),
    admin
      .from("audit_logs")
      .select("id, action, metadata, created_at")
      .in("action", ["micro_wish_match", "micro_wish_helped_notice"])
      .eq("target_id", user.id)
      .gte("created_at", since)
      .order("created_at", { ascending: false })
      .limit(30),
  ]);

  const readIds = (readRows ?? [])
    .map((row) => {
      const metadata = (row.metadata ?? {}) as Record<string, unknown>;
      return typeof metadata.notification_id === "string" ? metadata.notification_id : "";
    })
    .filter(Boolean);

  const payload = buildNotifications({
    userId: user.id,
    messages: (messagesResult.data ?? []) as never,
    tasks: scopedTasks as never,
    reconsiderations: ((reconsiderResult.data ?? []) as Array<{ id: string; target_id: string; created_at: string }>)
      .filter((row) => row.target_id)
      .map((row) => ({ id: row.id, issue_id: row.target_id, created_at: row.created_at })),
    microWishes: ((wishResult.data ?? []) as Array<{
      id: string;
      action: string;
      metadata: unknown;
      created_at: string;
    }>)
      .filter((row) => logBelongsToCommunity(row.metadata, communityId, DEFAULT_COMMUNITY_ID))
      .map((row) => {
        const metadata = (row.metadata ?? {}) as Record<string, unknown>;
        return {
          id: row.id,
          title: typeof metadata.post_title === "string" ? metadata.post_title : "邻里互助",
          author_name: typeof metadata.author_name === "string" ? metadata.author_name : "邻居",
          helper_name: row.action === "micro_wish_helped_notice" ? String(metadata.helper_name ?? "一位邻居") : null,
          created_at: row.created_at,
        };
      }),
    readIds,
  });

  return NextResponse.json(payload);
}
