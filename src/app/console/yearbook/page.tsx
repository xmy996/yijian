"use client";

import { useEffect, useState } from "react";

interface YearbookPayload {
  year: number;
  community_name: string;
  generated_at: string;
  stats: {
    issues: number;
    closed: number;
    consensus: number;
    consensus_rate: number | null;
    messages: number;
    participants: number;
    tasks_done: number;
    warm_moments: number;
  };
  first_issue: { title: string; created_at: string; creator: string } | null;
  fiercest_issue: { title: string; messages: number } | null;
  most_moving: {
    issue_title: string;
    opinion: string;
    held_by: string;
    reason: string;
    confirmed_at: string;
  } | null;
  warm_moment: { title: string; author_name: string; helper_name: string; at: string } | null;
  note: string;
  message?: string;
  error?: string;
}

function day(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString("zh-CN", { month: "long", day: "numeric" });
}

export default function YearbookPage() {
  const [data, setData] = useState<YearbookPayload | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void fetch("/api/console/yearbook", { cache: "no-store" })
      .then(async (response) => {
        const payload = (await response.json()) as YearbookPayload;
        if (!response.ok) throw new Error(payload.message ?? payload.error ?? "年鉴加载失败");
        if (active) setData(payload);
      })
      .catch((reason) => {
        if (active) setError(reason instanceof Error ? reason.message : "年鉴加载失败");
      });
    return () => {
      active = false;
    };
  }, []);

  return (
    <main data-testid="yearbook" className="min-h-screen bg-[#f6ecdd] text-stone-900">
      <style>{`
        @media print {
          .no-print { display: none !important; }
          main { background: #fff !important; }
          .yb-page { box-shadow: none !important; margin: 0 !important; }
        }
        .yb-grain {
          background-image: radial-gradient(rgba(120,80,40,.06) 1px, transparent 1px);
          background-size: 18px 18px;
        }
      `}</style>

      <div className="no-print mx-auto flex max-w-3xl items-center justify-between px-5 py-5">
        <a href="/console/admin" className="text-xs text-stone-500 hover:text-stone-800">
          ← 返回 AI 指挥中心
        </a>
        <button
          type="button"
          onClick={() => window.print()}
          className="rounded-full border border-stone-300 bg-white/70 px-4 py-2 text-xs text-stone-600"
        >
          打印 / 存为长图
        </button>
      </div>

      {error && <p className="mx-auto max-w-3xl px-5 text-sm text-rose-700">{error}</p>}

      {!data && !error && (
        <div className="mx-auto max-w-3xl space-y-4 px-5 pb-16">
          <div className="h-72 animate-pulse rounded-3xl bg-white/60" />
          <div className="h-40 animate-pulse rounded-3xl bg-white/60" />
        </div>
      )}

      {data && (
        <article className="yb-page yb-grain mx-auto mb-10 max-w-3xl overflow-hidden rounded-[28px] bg-[#fdf8ef] shadow-[0_20px_60px_-30px_rgba(90,60,30,0.45)] ring-1 ring-stone-200/60">
          <header className="relative overflow-hidden px-8 pb-12 pt-14 text-center">
            <div className="pointer-events-none absolute -left-16 -top-20 h-56 w-56 rounded-full bg-orange-200/30 blur-3xl" />
            <div className="pointer-events-none absolute -right-16 top-24 h-56 w-56 rounded-full bg-teal-200/30 blur-3xl" />
            <p className="text-[10px] tracking-[0.5em] text-stone-400">YIJIAN · COMMUNITY YEARBOOK</p>
            <h1 className="mt-6 font-serif text-5xl font-semibold tracking-wide text-stone-800">
              {data.community_name}
            </h1>
            <p className="mt-3 font-serif text-xl text-stone-500">二〇二{data.year % 10}年 · 社区微年鉴</p>
            <p className="mx-auto mt-6 max-w-md font-serif text-base leading-8 text-stone-600">
              这一年，我们把很多“说了也没用”的事，
              <br />
              一句一句谈成了可以执行的结果。
            </p>
            <div className="mx-auto mt-8 h-px w-16 bg-stone-300" />
          </header>

          <section className="grid grid-cols-2 gap-px bg-stone-200/70 sm:grid-cols-4">
            {[
              [data.stats.issues, "场议事"],
              [data.stats.messages, "条发言"],
              [data.stats.participants, "位邻居开口"],
              [data.stats.warm_moments, "次搭把手"],
            ].map(([value, label]) => (
              <div key={String(label)} className="bg-[#fdf8ef] px-4 py-6 text-center">
                <p className="font-serif text-4xl font-semibold text-stone-800">{value}</p>
                <p className="mt-1 text-[11px] tracking-widest text-stone-400">{label}</p>
              </div>
            ))}
          </section>

          <section className="px-8 py-10">
            <p className="text-[10px] tracking-[0.4em] text-orange-700/60">第一章 · 起点</p>
            <h2 className="mt-2 font-serif text-2xl text-stone-800">本年度第一场会</h2>
            {data.first_issue ? (
              <div className="mt-4 rounded-2xl border border-orange-100 bg-orange-50/50 p-5">
                <p className="font-serif text-lg leading-8 text-stone-800">《{data.first_issue.title}》</p>
                <p className="mt-2 text-xs leading-6 text-stone-500">
                  {day(data.first_issue.created_at)}，由 <span className="text-stone-700">{data.first_issue.creator}</span> 发起。
                  那时候大家还不知道能不能谈成，但有人先把话说出来了。
                </p>
              </div>
            ) : (
              <p className="mt-3 text-sm leading-7 text-stone-500">这一年还没有新的议题。空白也是记录，等下一句话开始。</p>
            )}
          </section>

          <section className="px-8 py-10">
            <p className="text-[10px] tracking-[0.4em] text-rose-700/60">第二章 · 最难的时候</p>
            <h2 className="mt-2 font-serif text-2xl text-stone-800">最激烈的一次争吵</h2>
            {data.fiercest_issue ? (
              <div className="mt-4 border-l-2 border-rose-200 pl-5">
                <p className="font-serif text-lg leading-8 text-stone-800">《{data.fiercest_issue.title}》</p>
                <p className="mt-2 text-sm leading-7 text-stone-500">
                  这一年里，它收到了 <span className="font-semibold text-rose-700">{data.fiercest_issue.messages}</span> 条发言。
                  吵得最凶的一次，也没有人退场。
                </p>
              </div>
            ) : (
              <p className="mt-3 text-sm leading-7 text-stone-500">这一年没有留下争吵的记录。平稳，也是一种运气。</p>
            )}
          </section>

          <section className="px-8 py-10">
            <p className="text-[10px] tracking-[0.4em] text-teal-700/60">第三章 · 让步</p>
            <h2 className="mt-2 font-serif text-2xl text-stone-800">最感人的一次让步</h2>
            {data.most_moving ? (
              <figure className="mt-4 rounded-3xl bg-teal-50/60 p-6 ring-1 ring-teal-100">
                <span className="rounded-full bg-white px-2.5 py-1 text-[10px] text-teal-800">
                  少数意见被完整写进谈拢卡
                </span>
                <blockquote className="mt-4 font-serif text-lg leading-9 text-stone-800">
                  “{data.most_moving.opinion}”
                </blockquote>
                <figcaption className="mt-3 text-xs leading-6 text-stone-500">
                  —— {data.most_moving.held_by}，在《{data.most_moving.issue_title}》里
                  <br />
                  没有采纳，但理由被记下来了：{data.most_moving.reason}
                </figcaption>
              </figure>
            ) : (
              <p className="mt-3 text-sm leading-7 text-stone-500">
                这一年还没有已确认的谈拢卡，或者少数意见尚未被记录。制度上，我们不允许它们被悄悄删掉。
              </p>
            )}
          </section>

          <section className="px-8 py-10">
            <p className="text-[10px] tracking-[0.4em] text-amber-700/60">第四章 · 人情</p>
            <h2 className="mt-2 font-serif text-2xl text-stone-800">最暖的一次搭把手</h2>
            {data.warm_moment ? (
              <div className="mt-4 rounded-2xl border border-amber-100 bg-amber-50/50 p-5">
                <p className="text-sm leading-7 text-stone-700">
                  <span className="font-medium">{data.warm_moment.helper_name}</span> 帮{" "}
                  <span className="font-medium">{data.warm_moment.author_name}</span> 完成了“
                  {data.warm_moment.title}”。
                </p>
                <p className="mt-2 text-xs text-stone-400">{day(data.warm_moment.at)} · 来自社区动态</p>
              </div>
            ) : (
              <p className="mt-3 text-sm leading-7 text-stone-500">
                这一年还没有记录搭把手。也许帮助发生过，只是没被记下来——下一次，别不好意思点“我来搭把手”。
              </p>
            )}
          </section>

          <section className="px-8 pb-12">
            <div className="rounded-3xl bg-stone-900 px-6 py-8 text-center text-stone-100">
              <p className="text-[10px] tracking-[0.4em] text-stone-400">这一年，我们完成</p>
              <p className="mt-3 font-serif text-3xl">
                {data.stats.tasks_done} 项任务 · {data.stats.closed} 件事结案
              </p>
              <p className="mt-2 text-xs text-stone-400">
                其中 {data.stats.consensus} 件有共识
                {data.stats.consensus_rate !== null ? `，共识率 ${data.stats.consensus_rate}%` : ""}
              </p>
              <div className="mx-auto my-6 h-px w-12 bg-stone-700" />
              <p className="font-serif text-lg tracking-[0.2em] text-stone-200">议见，直到谈拢。</p>
              <p className="mt-3 text-[10px] text-stone-500">
                生成于 {new Date(data.generated_at).toLocaleString("zh-CN")}
              </p>
            </div>
            <p className="mt-4 text-center text-[10px] leading-5 text-stone-400">{data.note}</p>
          </section>
        </article>
      )}
    </main>
  );
}
