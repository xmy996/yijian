import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { loadUserAvatar } from "@/lib/server/avatars";
import { getUserLocationAddress } from "@/lib/server/location-store";
import type { AvatarConfig } from "@/lib/avatar";

/**
 * 轻量会话端点：给顶部导航判断登录态与角色，避免每个页面都打较重的 /api/me。
 * 未登录返回 200 { logged_in:false }，不返回 401，减少导航栏的无效请求噪音。
 *
 * 地址展示统一走 getUserLocationAddress：居民手填地址 > 社区配置 > 内置默认名，
 * 不再依赖硬编码的假网格树，保证真实社区落地时地址准确。
 */
export async function GET() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ logged_in: false });

  const admin = createAdminClient();
  const [profileResult, address, avatar] = await Promise.all([
    admin.from("profiles").select("display_name, role").eq("id", user.id).maybeSingle(),
    getUserLocationAddress(admin, user.id),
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
      community_id: address.community_id,
      community_name: address.community_name,
      building: address.building,
      location_short: address.location_short,
      location_full: address.location_full,
      // 定位弹窗回显用：省 / 市 / 区 / 街道 / 社区 / 小区 / 楼栋
      location: address.location,
    },
  });
}
