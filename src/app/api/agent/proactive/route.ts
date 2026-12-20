import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getUserCommunityAccess } from "@/lib/server/community-store";
import { getProactiveReminder, handleProactiveAction } from "@/lib/server/companion-proactive";

/** GET：议小伴的主动私下提醒（最多一条可确认卡，带冷却；不自动发送） */
export async function GET() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });

  const admin = createAdminClient();
  const access = await getUserCommunityAccess(admin, user.id);
  if (!access.communityId || access.needsCommunity) {
    return NextResponse.json({ reminder: null, needs_community: true, community_id: null });
  }
  const reminder = await getProactiveReminder(admin, {
    userId: user.id,
    communityId: access.communityId,
  });
  return NextResponse.json({
    reminder,
    needs_community: false,
    community_id: access.communityId,
    source: "template",
    source_label: "模板 · 仅你可见",
  });
}

/** POST：用户关闭 / 确认提醒（只写审计日志，不自动执行对外动作） */
export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });

  let body: { key?: unknown; action?: unknown; issue_id?: unknown; kind?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "INVALID_JSON" }, { status: 400 });
  }
  const key = typeof body.key === "string" ? body.key.trim().slice(0, 200) : "";
  const action = typeof body.action === "string" ? body.action : "";
  if (!key) return NextResponse.json({ error: "INVALID_KEY" }, { status: 400 });
  if (!["dismiss", "acknowledge", "relay_acknowledge", "relay_dismiss"].includes(action)) {
    return NextResponse.json({ error: "INVALID_ACTION" }, { status: 400 });
  }
  const admin = createAdminClient();
  const access = await getUserCommunityAccess(admin, user.id);
  const result = await handleProactiveAction(admin, {
    userId: user.id,
    communityId: access.communityId ?? null,
    key,
    action: action as "dismiss" | "acknowledge" | "relay_acknowledge" | "relay_dismiss",
    issueId: typeof body.issue_id === "string" ? body.issue_id : null,
    kind: typeof body.kind === "string" ? body.kind : undefined,
  });
  return NextResponse.json(result);
}
