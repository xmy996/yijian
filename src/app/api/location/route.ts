import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  formatUserLocationAddress,
  formatUserLocationShort,
  normalizeUserLocationInput,
} from "@/lib/community-settings";
import { saveUserLocation } from "@/lib/server/location-store";

/**
 * 保存居民的网格定位：省 / 市 / 区 + 街道 / 社区 / 小区（手填）+ 楼栋（选填）。
 *
 * 设计要点（真实社区落地）：
 * - 浏览器只能拿到经纬度，无法转成街道/社区/小区，因此这三层必须由居民或居委会手填。
 * - 省 / 市 / 区 走 element-china-area-data 真实级联；街道 / 社区 / 小区 为文本输入。
 * - 同一真实小区（同省市区 + 同名）的居民会收敛到同一个 community_id；新小区创建 custom 社区，
 *   并把地址沉淀进 community_settings，便于后续居民被「历史小区联想」命中。
 * - 所有写入走既有 audit_logs，不新增表、不迁移。
 */
export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "INVALID_JSON" }, { status: 400 });
  }

  const normalized = normalizeUserLocationInput(body);
  if (!normalized.ok) {
    return NextResponse.json(
      { error: "INVALID_INPUT", message: normalized.message },
      { status: 400 }
    );
  }

  const admin = createAdminClient();
  try {
    const resolved = await saveUserLocation(admin, user.id, normalized.value);
    return NextResponse.json({
      ok: true,
      community_id: resolved.community_id,
      community_name: resolved.community_name,
      building: resolved.building || null,
      location_full: formatUserLocationAddress(resolved) || resolved.community_name,
      location_short: formatUserLocationShort(resolved) || resolved.community_name,
    });
  } catch (reason) {
    return NextResponse.json(
      { error: "LOCATION_SAVE_FAILED", message: reason instanceof Error ? reason.message : String(reason) },
      { status: 500 }
    );
  }
}
