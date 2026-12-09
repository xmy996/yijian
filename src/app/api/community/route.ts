import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { COMMUNITIES, communityName, isCommunityId } from "@/lib/community";
import { getUserCommunity, setUserCommunity } from "@/lib/server/community-store";

/** 当前用户所属社区 + 可切换的社区列表 */
export async function GET() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });

  const admin = createAdminClient();
  const current = await getUserCommunity(admin, user.id);
  const communities = [...COMMUNITIES];
  if (current.startsWith("custom:")) {
    communities.unshift({ id: current, name: communityName(current) });
  }
  return NextResponse.json({ current, communities });
}

/** 切换当前用户所属社区 */
export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });

  let body: { community_id?: unknown };
  try {
    body = (await request.json()) as { community_id?: unknown };
  } catch {
    return NextResponse.json({ error: "INVALID_JSON" }, { status: 400 });
  }
  const admin = createAdminClient();
  const current = await getUserCommunity(admin, user.id);
  if (!isCommunityId(body.community_id) || (body.community_id.startsWith("custom:") && body.community_id !== current)) {
    return NextResponse.json({ error: "INVALID_COMMUNITY" }, { status: 400 });
  }

  try {
    await setUserCommunity(admin, user.id, body.community_id);
  } catch (error) {
    return NextResponse.json(
      { error: "SET_COMMUNITY_FAILED", message: error instanceof Error ? error.message : String(error) },
      { status: 500 }
    );
  }
  return NextResponse.json({ current: body.community_id });
}
