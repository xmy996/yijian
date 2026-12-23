import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getUserCommunityAccess } from "@/lib/server/community-store";
import {
  authorizePatrolActor,
  buildPatrolResponse,
  getTodayPatrol,
} from "@/lib/server/agent-patrol";

/** 读取当天主任巡检结果；不存在则触发一次：GET /api/agent/patrol/today */
export async function GET() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "UNAUTHORIZED", message: "请先登录" }, { status: 401 });

  const admin = createAdminClient();
  const [{ data: profile }, access] = await Promise.all([
    admin.from("profiles").select("role").eq("id", user.id).maybeSingle(),
    getUserCommunityAccess(admin, user.id),
  ]);
  const auth = authorizePatrolActor({
    userId: user.id,
    role: profile?.role as string | null | undefined,
    access,
  });
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error, message: auth.message }, { status: auth.status });
  }

  try {
    const run = await getTodayPatrol(admin, auth.communityId);
    return NextResponse.json(buildPatrolResponse(run));
  } catch (reason) {
    console.error("[patrol] today patrol failed", reason);
    return NextResponse.json({ error: "PATROL_FAILED", message: "巡检执行失败" }, { status: 500 });
  }
}
