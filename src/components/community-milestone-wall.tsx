"use client";

import { useEffect, useState } from "react";
import type { CommunityMilestones, MilestoneStatus } from "@/lib/community-milestones";

interface MilestonePayload extends CommunityMilestones {
  community_name: string;
}

/** 社区文化墙 · 里程碑旗帜：达到阈值自动升旗，并写下一段只复述真实数字的社区叙事诗。 */
export function CommunityMilestoneWall() {
  const [data, setData] = useState<MilestonePayload | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void fetch("/api/community/milestones", { cache: "no-store" })
      .then(async (response) => (response.ok ? ((await response.json()) as MilestonePayload) : null))
      .then((payload) => {
        if (!active) return;
        if (payload) setData(payload);
        else setError("里程碑加载失败");
      })
      .catch(() => {
        if (active) setError("里程碑加载失败");
      });
    return () => {
      active = false;
    };
  }, []);

  if (error) {
    return (
      <p data-testid="community-milestones" className="mt-6 text-xs text-stone-400">
        {error}
      </p>
    );
  }

  if (!data) {
    return (
      <p data-testid="community-milestones" className="mt-6 text-xs text-stone-400">
        小议正在数这个小区一起走过的路……
      </p>
    );
  }

  const topReached: MilestoneStatus | null =
    data.reached.length > 0
      ? data.reached.slice().sort((a, b) => b.threshold - a.threshold)[0]
      : null;

  return (
    <section className="no-print mt-6" data-testid="community-milestones">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 className="text-sm font-medium">社区里程碑</h2>
          <p className="mt-1 text-xs text-stone-500">
            不记冰冷的数字，只记我们一起谈拢、一起办成的事。
          </p>
        </div>
        <span className="text-[10px] text-black/35">
          共识 {data.stats.consensus_closed} · 分歧 {data.stats.disputes_resolved} · 实事{" "}
          {data.stats.tasks_completed}
        </span>
      </div>

      {data.poem && topReached ? (
        <article className="relative mt-3 overflow-hidden rounded-3xl bg-gradient-to-br from-[#123f3b] via-[#17574f] to-[#0d2f2b] p-6 text-white shadow-[0_26px_60px_-40px_rgba(18,63,59,0.9)]">
          <span className="pointer-events-none absolute -right-3 -top-2 text-[80px] leading-none opacity-20" aria-hidden>
            {topReached.flag}
          </span>
          <div className="flex items-center gap-2 text-[10px] text-emerald-100/80">
            <span className="rounded-full bg-white/10 px-2.5 py-1">{topReached.flag} {topReached.label}</span>
            <span>刚刚升起</span>
          </div>
          <h3 className="mt-3 text-lg font-semibold leading-7">{data.poem.title}</h3>
          <p className="mt-2 whitespace-pre-line text-sm leading-7 text-emerald-50/90">{data.poem.body}</p>
          <p className="mt-3 text-xs text-emerald-100/70">{data.poem.closing}</p>
        </article>
      ) : (
        <div className="mt-3 rounded-3xl border border-dashed border-teal-200 bg-teal-50/40 p-5">
          <p className="text-sm font-medium text-teal-900">第一面纪念旗，还在路上。</p>
          <p className="mt-1 text-xs leading-6 text-teal-800/80">
            {data.next
              ? `再达成 ${data.next.remaining} ${data.next.unit}，就能升起「${data.next.label}」纪念旗。`
              : "继续把每一件小事谈拢，文化墙会替你们记住。"}
          </p>
        </div>
      )}

      {data.next && (
        <div className="mt-3 rounded-2xl border border-orange-100 bg-white/90 p-4">
          <div className="flex items-center justify-between text-[11px] text-stone-600">
            <span>下一个里程碑：{data.next.label}</span>
            <span className="tabular-nums text-stone-400">
              {Math.min(data.next.count, data.next.threshold)} / {data.next.threshold}
            </span>
          </div>
          <div className="mt-2 h-2 overflow-hidden rounded-full bg-orange-100">
            <div
              className="h-full rounded-full bg-gradient-to-r from-[#FF7A45] to-[#f5b26b] transition-all"
              style={{
                width: `${Math.min(100, Math.round((data.next.count / data.next.threshold) * 100))}%`,
              }}
            />
          </div>
          <p className="mt-1 text-[10px] text-stone-400">还差 {data.next.remaining} {data.next.unit}</p>
        </div>
      )}

      {data.reached.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-2">
          {data.reached.map((item) => (
            <span
              key={`${item.kind}-${item.threshold}`}
              className="rounded-full bg-white px-3 py-1 text-[11px] text-teal-900 ring-1 ring-teal-100"
            >
              {item.flag} {item.label}
            </span>
          ))}
        </div>
      )}
    </section>
  );
}
