import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { isCommunityId } from "@/lib/community";
import { setUserCommunity } from "@/lib/server/community-store";
import { setUserBuilding } from "@/lib/server/grid-store";
import { getCommunityBuildings, isValidBuildingForCommunity } from "@/lib/grid-locations";

/**
 * 保存用户的网格定位：所属小区（community_id）+ 楼栋。
 * 楼栋可选：只选小区不选楼栋也允许（此时只能看全小区级议题）。
 * 原子写入既有 audit_logs（community_selected / user_building），并补一条 location_selected 审计。
 */
export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });

  let body: { community_id?: unknown; building?: unknown };
  try {
    body = (await request.json()) as { community_id?: unknown; building?: unknown };
  } catch {
    return NextResponse.json({ error: "INVALID_JSON" }, { status: 400 });
  }

  const communityId = typeof body.community_id === "string" ? body.community_id.trim() : "";
  if (!isCommunityId(communityId)) {
    return NextResponse.json({ error: "INVALID_COMMUNITY", message: "请选择一个有效的小区" }, { status: 400 });
  }

  const building = typeof body.building === "string" ? body.building.trim() : "";
  if (building && !isValidBuildingForCommunity(communityId, building)) {
    return NextResponse.json(
      { error: "INVALID_BUILDING", message: "所选楼栋不属于该小区，请重新选择" },
      { status: 400 }
    );
  }

  const admin = createAdminClient();
  try {
    await setUserCommunity(admin, user.id, communityId);
    if (building) {
      await setUserBuilding(admin, user.id, building);
    }
  } catch (reason) {
    return NextResponse.json(
      { error: "LOCATION_SAVE_FAILED", message: reason instanceof Error ? reason.message : String(reason) },
      { status: 500 }
    );
  }

  await admin.from("audit_logs").insert({
    actor_id: user.id,
    action: "location_selected",
    target_type: "user",
    target_id: user.id,
    metadata: { community_id: communityId, building: building || null },
  });

  return NextResponse.json({
    community_id: communityId,
    building: building || null,
    buildings: getCommunityBuildings(communityId),
  });
}
