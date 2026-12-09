import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getUserCommunity } from "@/lib/server/community-store";
import { getUserBuilding } from "@/lib/server/grid-store";
import { loadUserAvatar } from "@/lib/server/avatars";
import { communityName } from "@/lib/community";
import { fullLocationLabel, shortLocationLabel } from "@/lib/grid-locations";
import type { AvatarConfig } from "@/lib/avatar";

/**
 * 轻量会话端点：给顶部导航判断登录态与角色，避免每个页面都打较重的 /api/me。
 * 未登录返回 200 { logged_in:false }，不返回 401，减少导航栏的无效请求噪音。
 */
export async function GET() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ logged_in: false });

  const admin = createAdminClient();
  const [profileResult, communityId, building, avatar] = await Promise.all([
    admin.from("profiles").select("display_name, role").eq("id", user.id).maybeSingle(),
    getUserCommunity(admin, user.id),
    getUserBuilding(admin, user.id),
    loadUserAvatar(admin, user.id),
  ]);

  const profile = profileResult.data;
  const displayName = profile?.display_name ?? user.email?.split("@")[0] ?? "居民";
  const role = (profile?.role as string | null) ?? "resident";

  return NextResponse.json({
    logged_in: true,
    user: {
      id: user.id,
      display_name: displayName,
      role,
      avatar: avatar as AvatarConfig,
      community_id: communityId,
      community_name: communityName(communityId),
      building,
      location_short: shortLocationLabel(communityId, building),
      location_full: fullLocationLabel(communityId, building),
    },
  });
}
