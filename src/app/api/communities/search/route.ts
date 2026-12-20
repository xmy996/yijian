import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { searchCommunityDirectory } from "@/lib/server/community-directory";

/** 公开小区搜索：登录前也能查小区是否已存在（已存在走申请加入，不存在走申请创建）。 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const admin = createAdminClient();
  const communities = await searchCommunityDirectory(admin, {
    q: url.searchParams.get("q") ?? "",
    province: url.searchParams.get("province") ?? "",
    city: url.searchParams.get("city") ?? "",
    district: url.searchParams.get("district") ?? "",
  });
  return NextResponse.json({ communities: communities.slice(0, 30), total: communities.length });
}
