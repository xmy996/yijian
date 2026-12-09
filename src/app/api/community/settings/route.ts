import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { BUILDING_OPTIONS } from "@/lib/grid";
import { communityName } from "@/lib/community";
import { normalizeCommunitySettingsInput } from "@/lib/community-settings";
import { getCommunitySettings, getUserCommunity, setCommunitySettings } from "@/lib/server/community-store";

/**
 * 社区基础信息（【系统设置 - 社区基础信息】）。
 * GET：任意登录用户可读（居民定位、导航需要知道社区名与楼栋）。
 * PUT：仅居委会主任 / 物业协管员可写，写入 audit_logs 并可追溯。
 */
export async function GET() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });

  const admin = createAdminClient();
  const communityId = await getUserCommunity(admin, user.id);
  const settings = await getCommunitySettings(admin, communityId);
  return NextResponse.json({
    community_id: communityId,
    name: settings.name || communityName(communityId),
    settings,
    default_buildings: [...BUILDING_OPTIONS],
  });
}

export async function PUT(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });

  const admin = createAdminClient();
  const { data: profile } = await admin.from("profiles").select("role").eq("id", user.id).maybeSingle();
  if (!profile || !["facilitator", "admin"].includes(profile.role)) {
    return NextResponse.json(
      { error: "FORBIDDEN", message: "只有居委会主任或物业协管员可以修改社区基础信息" },
      { status: 403 }
    );
  }

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "INVALID_JSON" }, { status: 400 });
  }

  const normalized = normalizeCommunitySettingsInput(body);
  if (!normalized.ok) {
    return NextResponse.json({ error: "INVALID_INPUT", message: normalized.message }, { status: 400 });
  }

  const communityId = await getUserCommunity(admin, user.id);
  try {
    await setCommunitySettings(admin, communityId, user.id, normalized.value);
  } catch (error) {
    return NextResponse.json(
      { error: "SAVE_FAILED", message: error instanceof Error ? error.message : String(error) },
      { status: 500 }
    );
  }

  const saved = await getCommunitySettings(admin, communityId);
  return NextResponse.json({
    ok: true,
    community_id: communityId,
    name: saved.name || communityName(communityId),
    settings: saved,
  });
}
