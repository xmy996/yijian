import Link from "next/link";
import { createAdminClient } from "@/lib/supabase/admin";
import { computeContribution } from "@/lib/server/contribution";
import { cardRank, cardVerifyCode, maskName } from "@/lib/community-card";

const BADGE_STUB = "社区新邻居";

/** 线下扫码核验页：只展示昵称（打码）、徽章、积分与真伪，不暴露手机号 / 账号 */
export default async function CommunityCardVerifyPage({
  params,
  searchParams,
}: {
  params: Promise<{ userId: string }>;
  searchParams: Promise<{ code?: string }>;
}) {
  const { userId } = await params;
  const { code } = await searchParams;
  const admin = createAdminClient();
  const [profileRes, stats] = await Promise.all([
    admin.from("profiles").select("display_name").eq("id", userId).maybeSingle(),
    computeContribution(admin, userId),
  ]);
  const displayName = (profileRes.data?.display_name as string) || "社区居民";
  const badges: string[] = [];
  if (stats.initiated > 0) badges.push("议题发起人");
  if (stats.votes > 0) badges.push("积极表态者");
  if (stats.adopted_cards > 0) badges.push("共识推动者");
  if (stats.warmth > 0) badges.push("暖邻");
  if (badges.length === 0) badges.push(BADGE_STUB);
  const expected = cardVerifyCode(userId, stats.points, badges.length);
  const passed = (code ?? "").trim().toUpperCase() === expected;
  const rank = cardRank(stats.points);

  return (
    <main className="flex min-h-screen items-center justify-center bg-stone-100 p-6">
      <div className="w-full max-w-sm overflow-hidden rounded-3xl bg-white shadow-xl">
        <div className={`bg-gradient-to-br ${rank.tone} px-6 py-5 text-white`}>
          <p className="text-[10px] tracking-[0.4em] text-white/70">YIJIAN COMMUNITY CARD</p>
          <h1 className="mt-1 text-xl font-bold">议见 · 社区数字名片</h1>
          <p className="mt-0.5 text-xs text-white/80">{rank.label}</p>
        </div>
        <div className="p-6">
          <div className="flex items-center gap-3">
            <span className="flex h-14 w-14 items-center justify-center rounded-full bg-stone-200 text-lg font-semibold text-stone-600">
              {displayName.slice(0, 1)}
            </span>
            <div>
              <p className="text-base font-semibold text-stone-800">{maskName(displayName)}</p>
              <p className="text-[11px] text-stone-400">隐私打码展示 · 仅用于线下核验</p>
            </div>
          </div>
          <div className="mt-4 grid grid-cols-3 gap-2 text-center">
            <div className="rounded-xl bg-stone-50 py-2">
              <p className="text-lg font-bold text-stone-800">{stats.points}</p>
              <p className="text-[10px] text-stone-400">贡献积分</p>
            </div>
            <div className="rounded-xl bg-stone-50 py-2">
              <p className="text-lg font-bold text-stone-800">{stats.adopted_cards}</p>
              <p className="text-[10px] text-stone-400">被采纳立场</p>
            </div>
            <div className="rounded-xl bg-stone-50 py-2">
              <p className="text-lg font-bold text-stone-800">{stats.warmth}</p>
              <p className="text-[10px] text-stone-400">互助次数</p>
            </div>
          </div>
          <div className="mt-3 flex flex-wrap gap-1.5">
            {badges.map((badge) => (
              <span key={badge} className="rounded-full bg-amber-50 px-2 py-0.5 text-[10px] text-amber-800">
                {badge}
              </span>
            ))}
          </div>
          <div
            className={`mt-4 rounded-xl px-3 py-2.5 text-xs ${
              passed ? "bg-emerald-50 text-emerald-800" : "bg-rose-50 text-rose-700"
            }`}
          >
            {passed ? "✅ 防伪码核验通过：这是一张真实签发的社区数字名片。" : "⚠️ 防伪码不匹配：名片可能已被修改或伪造。"}
            <span className="mt-1 block font-mono text-[10px] opacity-70">
              名片码 {expected} · 核验码 {(code ?? "未提供").toUpperCase()}
            </span>
          </div>
          <Link href="/" className="mt-4 block text-center text-xs text-stone-400">
            返回议见
          </Link>
        </div>
      </div>
    </main>
  );
}
