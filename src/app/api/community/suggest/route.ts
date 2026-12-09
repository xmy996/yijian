import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { suggestCommunities } from "@/lib/server/location-store";

/**
 * 历史小区模糊联想：居民在定位弹窗输入小区名时，检索同区县已存在的小区。
 * 命中可一键回填省市区街道社区与小区名；未命中返回空数组，由用户直接手打（绝不编造）。
 */
export async function GET(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });

  const url = new URL(request.url);
  const suggestions = await suggestCommunities(createAdminClient(), {
    province: url.searchParams.get("province") ?? undefined,
    city: url.searchParams.get("city") ?? undefined,
    district: url.searchParams.get("district") ?? undefined,
    q: url.searchParams.get("q") ?? undefined,
  });

  return NextResponse.json({ suggestions });
}
