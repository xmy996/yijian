"use client";

import { useEffect, useState } from "react";

interface CardPayload {
  card: {
    user_id: string;
    display_name: string;
    role_label: string;
    badges: string[];
    points: number;
    joined_issues: number;
    verify_code: string;
    verify_url: string;
    rank: string;
    rank_tone: string;
  };
}

/** 社区数字名片：可打印、可扫码核验；只展示徽章、积分与防伪码，不展示手机号 */
export function CommunityCardPanel() {
  const [data, setData] = useState<CardPayload["card"] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetch("/api/me/card", { cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) throw new Error("名片加载失败");
        return (await response.json()) as CardPayload;
      })
      .then((payload) => {
        if (active) setData(payload.card);
      })
      .catch((reason: unknown) => {
        if (active) setError(reason instanceof Error ? reason.message : "名片加载失败");
      });
    return () => {
      active = false;
    };
  }, []);

  if (error) {
    return <p className="mt-5 rounded-xl bg-stone-100 px-4 py-3 text-xs text-stone-500">{error}</p>;
  }
  if (!data) {
    return <p className="mt-5 rounded-xl bg-stone-100 px-4 py-3 text-xs text-stone-400">正在生成你的社区名片…</p>;
  }

  const verifyUrl = `${typeof window === "undefined" ? "" : window.location.origin}${data.verify_url}`;
  const qrSrc = `/api/qr?size=220&url=${encodeURIComponent(verifyUrl)}`;

  return (
    <section data-testid="community-card" className="mt-5 overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-sm">
      <div className={`bg-gradient-to-br ${data.rank_tone} px-4 py-3 text-white`}>
        <p className="text-[9px] tracking-[0.35em] text-white/70">YIJIAN COMMUNITY CARD</p>
        <div className="mt-0.5 flex items-end justify-between">
          <h3 className="text-base font-semibold">社区数字名片</h3>
          <span className="text-[10px] text-white/80">{data.rank}</span>
        </div>
      </div>
      <div className="flex gap-3 p-4">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2.5">
            <span className="flex h-11 w-11 items-center justify-center rounded-full bg-stone-100 text-base font-semibold text-stone-600">
              {data.display_name.slice(0, 1)}
            </span>
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-stone-800">{data.display_name}</p>
              <p className="text-[10px] text-stone-400">{data.role_label}</p>
            </div>
          </div>
          <div className="mt-2 flex flex-wrap gap-1">
            {data.badges.map((badge) => (
              <span key={badge} className="rounded-full bg-amber-50 px-2 py-0.5 text-[10px] text-amber-800">
                {badge}
              </span>
            ))}
          </div>
          <div className="mt-2 grid grid-cols-2 gap-2 text-center">
            <div className="rounded-lg bg-stone-50 py-1.5">
              <p className="text-lg font-bold text-stone-800">{data.points}</p>
              <p className="text-[9px] text-stone-400">贡献积分</p>
            </div>
            <div className="rounded-lg bg-stone-50 py-1.5">
              <p className="text-lg font-bold text-stone-800">{data.joined_issues}</p>
              <p className="text-[9px] text-stone-400">参与议题</p>
            </div>
          </div>
          <p className="mt-2 font-mono text-[10px] tracking-widest text-stone-400">
            防伪码 {data.verify_code}
          </p>
        </div>
        <div className="shrink-0 text-center">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={qrSrc} alt="社区名片二维码" width={92} height={92} className="rounded-lg border border-stone-100" />
          <p className="mt-1 w-[92px] text-[9px] leading-3 text-stone-400">线下扫码核验</p>
        </div>
      </div>
      <p className="border-t border-stone-100 px-4 py-2 text-[10px] leading-4 text-stone-400">
        居委会可打印发给热心居民；扫码只显示打码昵称、徽章与积分，不暴露手机号和账号。
      </p>
    </section>
  );
}
