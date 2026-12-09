import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getIssueCommunityMap, getUserCommunity, resolveIssueCommunity } from "@/lib/server/community-store";

const STALE_HOURS = 72;

/** 议题健康度巡检：找出超过 72 小时没有发言的“濒死”议题 */
export async function GET() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });

  const admin = createAdminClient();
  const { data: profile } = await admin.from("profiles").select("role").eq("id", user.id).maybeSingle();
  if (!profile || !["facilitator", "admin"].includes(profile.role)) {
    return NextResponse.json({ error: "FORBIDDEN", message: "仅主持人或管理员可以巡检议题健康度" }, { status: 403 });
  }

  const communityId = await getUserCommunity(admin, user.id);
  const { data: issueRows } = await admin
    .from("issues")
    .select("id, title, current_stage, created_at, updated_at")
    .neq("current_stage", "CLOSED")
    .order("updated_at", { ascending: false })
    .limit(300);
  const rows = issueRows ?? [];
  const communityMap = await getIssueCommunityMap(admin, rows.map((row) => row.id as string));
  const scoped = rows.filter((row) => resolveIssueCommunity(row.id as string, communityMap) === communityId);
  const issueIds = scoped.map((row) => row.id as string);

  const [lastMessages, memberRows] = await Promise.all([
    Promise.all(
      issueIds.map((id) =>
        admin
          .from("room_messages")
          .select("created_at")
          .eq("issue_id", id)
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle()
          .then((result) => ({ id, last: result.data?.created_at as string | undefined }))
      )
    ),
    issueIds.length
      ? admin.from("issue_members").select("issue_id").in("issue_id", issueIds)
      : Promise.resolve({ data: [] as Array<Record<string, unknown>> }),
  ]);

  const lastMap = new Map(lastMessages.map((item) => [item.id, item.last ?? null]));
  const memberCount = new Map<string, number>();
  for (const row of memberRows.data ?? []) {
    const issueId = row.issue_id as string;
    memberCount.set(issueId, (memberCount.get(issueId) ?? 0) + 1);
  }

  const now = Date.now();
  const items = scoped
    .map((row) => {
      const base = lastMap.get(row.id as string) ?? (row.created_at as string);
      const hours = Math.max(0, Math.round((now - new Date(base).getTime()) / 3600000));
      return {
        id: row.id as string,
        title: row.title as string,
        current_stage: row.current_stage as string,
        last_message_at: lastMap.get(row.id as string) ?? null,
        created_at: row.created_at as string,
        hours_silent: hours,
        member_count: memberCount.get(row.id as string) ?? 0,
        stale: hours >= STALE_HOURS,
      };
    })
    .sort((a, b) => b.hours_silent - a.hours_silent);

  return NextResponse.json({
    checked_at: new Date().toISOString(),
    stale_hours: STALE_HOURS,
    stale_count: items.filter((item) => item.stale).length,
    issues: items,
  });
}
