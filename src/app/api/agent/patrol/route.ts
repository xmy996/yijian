import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getUserCommunityAccess } from "@/lib/server/community-store";
import {
  authorizePatrolActor,
  buildPatrolResponse,
  runDailyPatrol,
} from "@/lib/server/agent-patrol";

function safeEqual(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** 手动/定时触发主任巡检：POST /api/agent/patrol */
export async function POST(request: Request) {
  let body: { community_id?: unknown } = {};
  try {
    const text = await request.text();
    if (text.trim()) body = (JSON.parse(text) as { community_id?: unknown }) ?? {};
  } catch {
    return NextResponse.json({ error: "INVALID_JSON", message: "请求体不是合法 JSON" }, { status: 400 });
  }
  const requestedCommunityId = typeof body.community_id === "string" ? body.community_id.trim() : "";
  const admin = createAdminClient();

  // 定时任务独立密钥：不使用 service_role key，也不依赖用户登录态
  const cronSecret = process.env.PATROL_CRON_SECRET?.trim() ?? "";
  const headerSecret =
    request.headers.get("x-patrol-secret")?.trim() ??
    (request.headers.get("authorization")?.startsWith("Bearer ")
      ? request.headers.get("authorization")?.slice(7).trim()
      : "") ??
    "";
  if (cronSecret && headerSecret && safeEqual(headerSecret, cronSecret)) {
    if (!requestedCommunityId) {
      return NextResponse.json(
        { error: "COMMUNITY_REQUIRED", message: "定时巡检必须提供 community_id" },
        { status: 400 }
      );
    }
    try {
      const run = await runDailyPatrol(admin, requestedCommunityId);
      return NextResponse.json(buildPatrolResponse(run));
    } catch (reason) {
      console.error("[patrol] cron patrol failed", reason);
      return NextResponse.json({ error: "PATROL_FAILED", message: "巡检执行失败" }, { status: 500 });
    }
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "UNAUTHORIZED", message: "请先登录" }, { status: 401 });

  const [{ data: profile }, access] = await Promise.all([
    admin.from("profiles").select("role").eq("id", user.id).maybeSingle(),
    getUserCommunityAccess(admin, user.id),
  ]);
  const auth = authorizePatrolActor({
    userId: user.id,
    role: profile?.role as string | null | undefined,
    access,
    requestedCommunityId,
  });
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error, message: auth.message }, { status: auth.status });
  }

  try {
    const run = await runDailyPatrol(admin, auth.communityId);
    return NextResponse.json(buildPatrolResponse(run));
  } catch (reason) {
    console.error("[patrol] manual patrol failed", reason);
    return NextResponse.json({ error: "PATROL_FAILED", message: "巡检执行失败" }, { status: 500 });
  }
}
