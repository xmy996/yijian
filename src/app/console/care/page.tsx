"use client";

import { useEffect, useState } from "react";

interface CareCandidate {
  user_id: string;
  name: string;
  age_mode: string | null;
  days_inactive: number | null;
  distress_signals: number;
  reason: string;
  suggested_action: string;
  level: "urgent" | "watch";
}

interface CarePayload {
  candidates: CareCandidate[];
  summary: {
    checked: number;
    inactive_seniors: number;
    distressed: number;
    total: number;
  };
  generated_at: string;
  message?: string;
  error?: string;
}

export default function CareRadarPage() {
  const [data, setData] = useState<CarePayload | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void fetch("/api/admin/care-radar", { cache: "no-store" })
      .then(async (response) => {
        const payload = (await response.json()) as CarePayload;
        if (!response.ok) throw new Error(payload.message ?? payload.error ?? "关怀雷达加载失败");
        if (active) setData(payload);
      })
      .catch((reason) => {
        if (active) setError(reason instanceof Error ? reason.message : "关怀雷达加载失败");
      });
    return () => {
      active = false;
    };
  }, []);

  return (
    <main className="min-h-screen bg-[#fbf5ec] text-stone-900">
      <div className="mx-auto max-w-4xl px-4 py-8 print:max-w-none print:px-0">
        <header className="no-print mb-6 flex flex-wrap items-start justify-between gap-3">
          <div>
            <a href="/console/admin" className="text-xs text-stone-400 hover:text-stone-600">
              ← 返回 AI 指挥中心
            </a>
            <h1 className="mt-2 text-2xl font-semibold">关怀雷达</h1>
            <p className="mt-1 max-w-xl text-sm leading-6 text-stone-500">
              只看真实信号：很久没露面的长者，和在私域里反复说撑不住的人。私聊原话从不保存，名单也只给治理端。
            </p>
          </div>
          <button
            type="button"
            onClick={() => window.print()}
            className="rounded-full border border-stone-300 bg-white px-4 py-2 text-xs text-stone-600"
          >
            打印走访清单
          </button>
        </header>

        {error && <p className="rounded-2xl bg-rose-50 p-4 text-sm text-rose-700">{error}</p>}

        {!data && !error && (
          <div className="space-y-3">
            <div className="h-24 animate-pulse rounded-3xl bg-white/70" />
            <div className="h-24 animate-pulse rounded-3xl bg-white/70" />
          </div>
        )}

        {data && (
          <>
            <section className="mb-4 grid gap-3 sm:grid-cols-4">
              {[
                ["已检查成员", data.summary.checked, "人"],
                ["长者静默", data.summary.inactive_seniors, "人"],
                ["情绪求助", data.summary.distressed, "人"],
                ["建议走访", data.summary.total, "人"],
              ].map(([label, value, unit]) => (
                <div key={String(label)} className="rounded-2xl border border-orange-100 bg-white p-4 shadow-sm">
                  <p className="text-[11px] text-stone-400">{label}</p>
                  <p className="mt-1 text-2xl font-semibold text-stone-800">
                    {value}
                    <span className="ml-1 text-xs font-normal text-stone-400">{unit}</span>
                  </p>
                </div>
              ))}
            </section>

            <p className="mb-3 text-[11px] leading-5 text-stone-400">
              生成时间：{new Date(data.generated_at).toLocaleString("zh-CN")} · 依据：登录记录、公开发言、私域情绪信号（不含原话）
            </p>

            {data.candidates.length === 0 ? (
              <section className="rounded-3xl border border-teal-100 bg-white p-8 text-center">
                <p className="text-lg font-medium text-teal-900">暂时没有需要特别走访的人。</p>
                <p className="mt-2 text-sm leading-6 text-stone-500">
                  没有消息不是坏事。但如果您知道谁最近家里有事，也可以手动记一笔，不必等系统提醒。
                </p>
              </section>
            ) : (
              <ul className="space-y-3">
                {data.candidates.map((candidate) => (
                  <li
                    key={candidate.user_id}
                    className={`rounded-3xl border bg-white p-5 shadow-sm ${
                      candidate.level === "urgent" ? "border-orange-200" : "border-stone-100"
                    }`}
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[10px] font-medium ${
                          candidate.level === "urgent" ? "bg-orange-100 text-orange-800" : "bg-stone-100 text-stone-600"
                        }`}
                      >
                        {candidate.level === "urgent" ? "尽快看看" : "留意"}
                      </span>
                      <p className="text-base font-semibold text-stone-800">{candidate.name}</p>
                      {candidate.age_mode === "senior" && (
                        <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[10px] text-amber-800">长者模式</span>
                      )}
                      {candidate.days_inactive !== null && (
                        <span className="text-[11px] text-stone-400">最近登录：{candidate.days_inactive} 天前</span>
                      )}
                      {candidate.distress_signals > 0 && (
                        <span className="text-[11px] text-rose-500">近 30 天情绪求助 {candidate.distress_signals} 次</span>
                      )}
                    </div>
                    <p className="mt-3 text-sm leading-6 text-stone-600">{candidate.reason}</p>
                    <div className="mt-3 rounded-2xl bg-stone-50 p-3">
                      <p className="text-[11px] font-medium text-teal-900">建议动作</p>
                      <p className="mt-1 text-xs leading-5 text-stone-600">{candidate.suggested_action}</p>
                    </div>
                  </li>
                ))}
              </ul>
            )}

            <section className="mt-6 rounded-2xl border border-amber-100 bg-amber-50/60 p-4 text-[11px] leading-5 text-amber-900/80">
              关怀不是监控。雷达只提示“可能需要人去看看”，不评价任何居民，也不会自动发消息、打电话或通知家属。
              走访前请先确认本人意愿；如涉及紧急安全风险，请按社区应急预案处理。
            </section>
          </>
        )}
      </div>
    </main>
  );
}
