import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { DEFAULT_COMMUNITY_ID } from "@/lib/community";
import {
  getIssueCommunityMap,
  getUserCommunityAccess,
  resolveIssueCommunity,
} from "@/lib/server/community-store";

/**
 * 公开议题（只返回标题/模板/阶段等公开信息，不含成员与消息）。
 * 第七十阶段修复：
 * - 未登录访客：仅看默认社区的公开演示议题；
 * - 已登录用户：只看自己当前所属社区的议题；还没选择/创建小区时返回空，绝不把别的小区的公开议题推给新小区。
 */
export async function GET() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const admin = createAdminClient();

  let communityId: string | null = DEFAULT_COMMUNITY_ID;
  if (user) {
    // 旧演示账号（默认社区历史足迹）仍归属默认社区；全新未选小区用户返回空
    const access = await getUserCommunityAccess(admin, user.id);
    communityId = access.communityId;
  }
  if (!communityId) {
    return NextResponse.json({ community_id: null, issues: [] });
  }

  const { data } = await admin
    .from("issues")
    .select("id, title, description, template_type, current_stage, updated_at")
    .order("updated_at", { ascending: false })
    .limit(40);
  const rows = data ?? [];
  const map = await getIssueCommunityMap(
    admin,
    rows.map((row) => row.id as string)
  );
  const issues = rows
    .filter((row) => resolveIssueCommunity(row.id as string, map) === communityId)
    .filter((row) => row.current_stage !== "DRAFT")
    .slice(0, 5)
    .map((row) => ({
      id: row.id as string,
      title: (row.title as string) ?? "未命名议题",
      summary: typeof row.description === "string" ? row.description.slice(0, 90) : "",
      template_type: (row.template_type as string) ?? "general",
      stage: (row.current_stage as string) ?? "DRAFT",
      updated_at: (row.updated_at as string) ?? null,
    }));
  return NextResponse.json({ community_id: communityId, issues });
}
