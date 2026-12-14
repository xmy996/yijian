import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { computeContribution } from "@/lib/server/contribution";
import { cardRank, cardVerifyCode } from "@/lib/community-card";

/** 社区数字名片：数据全部来自真实贡献；防伪码由服务端计算，前端无法伪造 */
export async function GET() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });

  const admin = createAdminClient();
  const [profileRes, stats, memberRes] = await Promise.all([
    admin.from("profiles").select("display_name, role").eq("id", user.id).maybeSingle(),
    computeContribution(admin, user.id),
    admin.from("issue_members").select("issue_id").eq("user_id", user.id),
  ]);
  const displayName = (profileRes.data?.display_name as string) || "社区居民";
  const role = (profileRes.data?.role as string) || "resident";
  const roleLabel =
    role === "facilitator" ? "议事主持人" : role === "admin" ? "社区管理员" : role === "expert" ? "特邀专家" : "社区居民";
  const badges: string[] = [];
  if (stats.initiated > 0) badges.push("议题发起人");
  if (stats.votes > 0) badges.push("积极表态者");
  if (stats.adopted_cards > 0) badges.push("共识推动者");
  if (stats.warmth > 0) badges.push("暖邻");
  if (badges.length === 0) badges.push("社区新邻居");

  const verifyCode = cardVerifyCode(user.id, stats.points, badges.length);
  const verifyUrl = `/card/${user.id}?code=${verifyCode}`;
  return NextResponse.json({
    card: {
      user_id: user.id,
      display_name: displayName,
      role_label: roleLabel,
      badges,
      points: stats.points,
      joined_issues: memberRes.data?.length ?? 0,
      verify_code: verifyCode,
      issued_at: new Date().toISOString(),
      rank: cardRank(stats.points).label,
      rank_tone: cardRank(stats.points).tone,
      verify_url: verifyUrl,
    },
    stats,
  });
}
