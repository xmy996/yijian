"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { CommunityTimeline } from "@/components/console/community-timeline";
import {
  formatRate,
  TIMELINE_TAG_META,
  type EffectivenessData,
} from "@/lib/effectiveness";

export default function ConsoleReportPage() {
  const [data, setData] = useState<EffectivenessData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void fetch("/api/admin/effectiveness")
      .then(async (response) => {
        const payload = (await response.json()) as EffectivenessData & { error?: string; message?: string };
        if (!response.ok) throw new Error(payload.message ?? payload.error ?? "加载失败");
        if (active) setData(payload);
      })
      .catch((reason: unknown) => {
        if (active) setError(reason instanceof Error ? reason.message : "加载失败");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const period = data ? "累计（全部历史）" : "";

  return (
    <>
      <style>{`
        @media print {
          body { background: #fff !important; }
          .no-print { display: none !important; }
          .report-page { box-shadow: none !important; border: none !important; margin: 0 !important; max-width: none !important; }
          @page { size: A4; margin: 12mm; }
        }
      `}</style>

      <main className="mx-auto max-w-4xl px-4 pb-16 pt-6">
        <div className="no-print mb-4 flex flex-wrap items-center justify-between gap-3">
          <Link href="/console/admin" className="text-xs text-black/50 hover:text-black">
            ← 返回治理台
          </Link>
          <button
            type="button"
            onClick={() => window.print()}
            className="rounded-lg bg-orange-600 px-4 py-2 text-xs font-medium text-white hover:bg-orange-700"
          >
            打印 / 导出 PDF
          </button>
        </div>

        <div className="report-page rounded-2xl border border-orange-100 bg-white p-8 shadow-sm">
          {loading && <p className="text-sm text-black/50">正在生成汇报…</p>}
          {error && <p className="text-sm text-rose-600">{error}</p>}

          {data && (
            <>
              <header className="border-b-2 border-orange-600 pb-4 text-center">
                <p className="text-xs tracking-[0.4em] text-orange-700">议见 · 社区议事</p>
                <h1 className="mt-2 text-2xl font-bold text-stone-800">
                  《{data.community_name}议事工作汇报》
                </h1>
                <p data-testid="stats-scope" className="mt-1 text-xs text-black/50">
                  {data.scope_label ?? `统计范围：${data.community_name} · ${period}`} · 生成时间：
                  {new Date(data.generated_at).toLocaleString("zh-CN")}
                </p>
              </header>

              <section className="mt-5">
                <h2 className="text-sm font-semibold text-stone-700">一、数据概览</h2>
                <div className="mt-3 grid grid-cols-4 gap-3">
                  <MetricCard label="累计解决议题" value={String(data.metrics.closed_total)} unit={`/ ${data.metrics.total_issues}`} />
                  <MetricCard
                    label="平均解决周期"
                    value={data.metrics.avg_cycle_days == null ? "暂无数据" : String(data.metrics.avg_cycle_days)}
                    unit={data.metrics.avg_cycle_days == null ? "" : "天"}
                  />
                  <MetricCard label="共识达成率" value={formatRate(data.metrics.consensus_rate)} unit="" />
                  <MetricCard label="进行中议题" value={String(data.metrics.active_issues)} unit="" />
                </div>
              </section>

              <section className="mt-6">
                <h2 className="text-sm font-semibold text-stone-700">二、居民参与情况</h2>
                <div className="mt-3 grid grid-cols-3 gap-3">
                  <MiniStat label="深度发言人数" value={data.participation.deep_speakers.length} note="发过立场卡" />
                  <MiniStat
                    label="快速表态人数"
                    value={data.participation.leaders.length + data.participation.quick_only.length}
                    note="点过支持/反对"
                  />
                  <MiniStat label="沉默成员" value={data.participation.silent_count} note="加入但未表态" />
                </div>
                {data.participation.leaders.length > 0 && (
                  <div className="mt-3">
                    <p className="text-xs text-black/55">社区意见领袖（深度发言 + 快速表态）：</p>
                    <p className="mt-1 text-sm text-stone-700">
                      {data.participation.leaders
                        .map((s) => `${s.display_name}（立场卡 ${s.card_count}、表态 ${s.stance_count}）`)
                        .join("；")}
                    </p>
                  </div>
                )}
              </section>

              <section className="mt-6">
                <h2 className="text-sm font-semibold text-stone-700">三、议事大事记</h2>
                {data.timeline.length === 0 ? (
                  <p className="mt-3 text-xs text-black/45">本期暂无结案或休会议题。</p>
                ) : (
                  <table className="mt-3 w-full border-collapse text-sm">
                    <thead>
                      <tr className="border-b border-orange-100 bg-orange-50/40 text-left text-xs text-stone-500">
                        <th className="py-2 pr-3">日期</th>
                        <th className="py-2 pr-3">结果</th>
                        <th className="py-2 pr-3">议题</th>
                        <th className="py-2 pr-3">周期</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.timeline.map((item) => {
                        const meta = TIMELINE_TAG_META[item.tag];
                        return (
                          <tr key={item.id} className="border-b border-orange-50">
                            <td className="py-2 pr-3 text-xs text-black/55">
                              {new Date(item.closed_at ?? item.updated_at).toLocaleDateString("zh-CN")}
                            </td>
                            <td className="py-2 pr-3 text-xs">
                              <span className={`rounded-full px-2 py-0.5 ${meta.className}`}>
                                {meta.emoji} {meta.label}
                              </span>
                            </td>
                            <td className="py-2 pr-3 text-stone-700">{item.title}</td>
                            <td className="py-2 pr-3 text-xs text-black/55">
                              {item.cycle_days != null ? `${item.cycle_days} 天` : "—"}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )}
              </section>

              <footer className="mt-8 border-t border-orange-100 pt-3 text-right text-[11px] text-black/40">
                本汇报由「议见」议事平台自动生成，数据来源：本社区议题真实记录 · 仅供街道办工作参考
              </footer>
            </>
          )}
        </div>
      </main>
    </>
  );
}

function MetricCard({ label, value, unit }: { label: string; value: string; unit: string }) {
  return (
    <div className="rounded-xl border border-orange-100 bg-orange-50/30 p-3 text-center">
      <p className="text-[11px] text-black/55">{label}</p>
      <p className="mt-1 text-xl font-bold text-stone-800">
        {value}
        {unit && <span className="ml-1 text-[11px] font-normal text-black/45">{unit}</span>}
      </p>
    </div>
  );
}

function MiniStat({ label, value, note }: { label: string; value: number; note: string }) {
  return (
    <div className="rounded-xl border border-stone-200 p-3 text-center">
      <p className="text-[11px] text-black/55">{label}</p>
      <p className="mt-1 text-2xl font-bold text-stone-800">{value}</p>
      <p className="text-[10px] text-black/40">{note}</p>
    </div>
  );
}
