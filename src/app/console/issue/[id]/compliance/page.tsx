"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import type { ComplianceCheckStatus, ComplianceReport } from "@/lib/compliance-trace";
import { STAGE_LABELS, TEMPLATE_LABELS } from "@/lib/compliance-trace";

interface CompliancePayload {
  report: ComplianceReport;
  digest: string;
  checksum: string;
  photo_urls: Record<string, string>;
  issued: { at: string; digest: string; checksum: string; tampered: boolean } | null;
}

const CHECK_STYLE: Record<ComplianceCheckStatus, { dot: string; ring: string; text: string; label: string }> = {
  pass: {
    dot: "bg-emerald-500",
    ring: "ring-emerald-200 bg-emerald-50/70",
    text: "text-emerald-900",
    label: "已留痕",
  },
  warn: {
    dot: "bg-amber-500",
    ring: "ring-amber-200 bg-amber-50/70",
    text: "text-amber-900",
    label: "建议补充",
  },
  missing: {
    dot: "bg-rose-500",
    ring: "ring-rose-200 bg-rose-50/70",
    text: "text-rose-900",
    label: "缺少记录",
  },
};

function formatTime(value: string | null | undefined): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString("zh-CN", { hour12: false });
}

export default function ComplianceReportPage() {
  const params = useParams<{ id: string }>();
  const issueId = params?.id;
  const [data, setData] = useState<CompliancePayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [issuing, setIssuing] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!issueId) return;
    setLoading(true);
    try {
      const response = await fetch(`/api/issues/${issueId}/compliance`, { cache: "no-store" });
      const payload = (await response.json()) as CompliancePayload & { error?: string; message?: string };
      if (!response.ok) throw new Error(payload.message ?? payload.error ?? "报告加载失败");
      setData(payload);
      setError(null);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "报告加载失败");
    } finally {
      setLoading(false);
    }
  }, [issueId]);

  useEffect(() => {
    void load();
  }, [load]);

  const report = data?.report;
  const passedCount = useMemo(
    () => report?.checks.filter((check) => check.status === "pass").length ?? 0,
    [report]
  );

  async function issueReport() {
    if (!issueId || issuing) return;
    setIssuing(true);
    setNotice(null);
    try {
      const response = await fetch(`/api/issues/${issueId}/compliance`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "issue" }),
      });
      const payload = (await response.json()) as { checksum?: string; error?: string; message?: string };
      if (!response.ok) throw new Error(payload.message ?? payload.error ?? "出具失败");
      setNotice(`已归档本次校验码 ${payload.checksum ?? ""}，后续任何记录变更都会被识别。`);
      await load();
    } catch (reason) {
      setNotice(reason instanceof Error ? reason.message : "出具失败");
    } finally {
      setIssuing(false);
    }
  }

  async function copyChecksum() {
    if (!data?.checksum) return;
    try {
      await navigator.clipboard.writeText(data.checksum);
      setNotice("校验码已复制，可直接粘贴到值班记录或工作群。");
    } catch {
      setNotice(`校验码：${data.checksum}`);
    }
  }

  return (
    <>
      <style>{`
        @media print {
          body { background: #fff !important; }
          .no-print { display: none !important; }
          .report-sheet { box-shadow: none !important; border: none !important; margin: 0 !important; max-width: none !important; padding: 0 !important; }
          .timeline-item { break-inside: avoid; page-break-inside: avoid; }
          @page { size: A4; margin: 12mm; }
        }
      `}</style>

      <main className="mx-auto max-w-4xl px-4 pb-16 pt-6">
        <div className="no-print mb-4 flex flex-wrap items-center justify-between gap-2">
          <Link href={`/console/issue/${issueId}`} className="text-xs text-black/50 hover:text-black">
            ← 返回议事工作台
          </Link>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              data-testid="compliance-copy"
              onClick={() => void copyChecksum()}
              className="rounded-lg border border-teal-300 bg-white px-3 py-2 text-xs font-medium text-teal-800 hover:border-teal-500"
            >
              复制校验码
            </button>
            <button
              type="button"
              data-testid="compliance-issue"
              onClick={() => void issueReport()}
              disabled={issuing || loading || !data}
              className="rounded-lg border border-orange-300 bg-white px-3 py-2 text-xs font-medium text-orange-800 hover:border-orange-500 disabled:opacity-50"
            >
              {issuing ? "正在归档…" : "生成并归档校验码"}
            </button>
            <button
              type="button"
              data-testid="compliance-print"
              onClick={() => window.print()}
              className="rounded-lg bg-orange-600 px-3 py-2 text-xs font-medium text-white hover:bg-orange-700"
            >
              打印 / 导出 PDF
            </button>
          </div>
        </div>

        {notice && (
          <p className="no-print mb-3 rounded-lg bg-stone-100 px-3 py-2 text-xs text-stone-600">{notice}</p>
        )}

        <div className="report-sheet rounded-2xl border border-orange-100 bg-white p-6 shadow-sm sm:p-8">
          {loading && <p className="text-sm text-black/45">小议正在调取完整议事卷宗，生成合规溯源报告……</p>}
          {error && <p className="text-sm text-rose-600">{error}</p>}

          {report && data && (
            <>
              <header className="border-b-4 border-double border-orange-600 pb-4 text-center">
                <p className="text-[11px] tracking-[0.45em] text-orange-700">议见 · 社区议事平台</p>
                <h1 className="mt-2 text-2xl font-bold text-stone-900">《决策合规溯源报告》</h1>
                <p className="mt-1 text-sm text-stone-600">{report.issue.title}</p>
                <p className="mt-2 text-[11px] text-black/45">
                  报告编号 {data.checksum} · 生成时间 {formatTime(report.generated_at)}
                </p>
              </header>

              <section className="mt-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-sm font-semibold text-stone-800">一、程序结论摘要</h2>
                  <span
                    className={`rounded-full px-2.5 py-1 text-[11px] ${
                      report.checks.some((check) => check.status === "missing")
                        ? "bg-amber-50 text-amber-800"
                        : "bg-emerald-50 text-emerald-800"
                    }`}
                  >
                    {passedCount}/{report.checks.length} 项程序已留痕
                  </span>
                </div>
                <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
                  <SummaryCell label="议题模板" value={TEMPLATE_LABELS[report.issue.template_type] ?? report.issue.template_type} />
                  <SummaryCell label="当前阶段" value={STAGE_LABELS[report.issue.current_stage] ?? report.issue.current_stage} />
                  <SummaryCell label="参与相关方" value={`${report.stats.member_count} 人`} />
                  <SummaryCell
                    label="议事周期"
                    value={`${report.stats.days_open} 天`}
                  />
                  <SummaryCell
                    label={report.issue.template_type === "quick_poll" ? "表决投票" : "立场卡"}
                    value={
                      report.issue.template_type === "quick_poll"
                        ? `${report.stats.poll_vote_count} 票`
                        : `${report.stats.position_count} 份`
                    }
                  />
                  <SummaryCell label="休会记录" value={`${report.stats.pause_count} 次`} />
                  <SummaryCell
                    label={report.issue.template_type === "quick_poll" ? "表决票数" : "方案 / 盲评"}
                    value={
                      report.issue.template_type === "quick_poll"
                        ? `${report.stats.poll_vote_count} 票`
                        : `${report.stats.bundle_count} / ${report.stats.evaluation_count}`
                    }
                  />
                  <SummaryCell label="线下补录" value={`${report.stats.offline_count} 场`} />
                </div>
                <p className="mt-3 rounded-xl border border-orange-100 bg-orange-50/40 p-3 text-xs leading-6 text-stone-600">
                  本报告只陈述平台已记录的事实与时间戳，不评价任何一方的对错，也不替代居民表决。
                  若出现争议，可将本报告连同校验码一并提交，用于证明议事程序是否完整留痕。
                </p>
              </section>

              <section className="mt-6">
                <h2 className="text-sm font-semibold text-stone-800">二、合规决策树</h2>
                <div className="mt-3 space-y-2">
                  {report.checks.map((check, index) => {
                    const style = CHECK_STYLE[check.status];
                    return (
                      <div key={check.key} className="timeline-item relative pl-6">
                        {index < report.checks.length - 1 && (
                          <span className="absolute left-[7px] top-4 h-full w-px bg-orange-100" aria-hidden />
                        )}
                        <span className={`absolute left-0 top-2 h-3.5 w-3.5 rounded-full ring-4 ring-white ${style.dot}`} aria-hidden />
                        <div className={`rounded-xl p-3 ring-1 ${style.ring}`}>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className={`text-xs font-medium ${style.text}`}>{check.label}</span>
                            <span className={`rounded-full bg-white/80 px-2 py-0.5 text-[10px] ${style.text}`}>
                              {style.label}
                            </span>
                          </div>
                          <p className="mt-1 text-[11px] leading-5 text-stone-600">{check.detail}</p>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>

              <section className="mt-6">
                <h2 className="text-sm font-semibold text-stone-800">三、关键证据清单</h2>
                <div className="mt-3 overflow-hidden rounded-xl border border-orange-100">
                  <table className="w-full border-collapse text-left text-[11px]">
                    <thead>
                      <tr className="bg-orange-50/60 text-stone-500">
                        <th className="px-3 py-2 font-medium">证据项</th>
                        <th className="px-3 py-2 font-medium">记录内容</th>
                        <th className="px-3 py-2 font-medium">数据来源</th>
                      </tr>
                    </thead>
                    <tbody>
                      {report.evidence.map((item) => (
                        <tr key={item.key} className="border-t border-orange-50 align-top">
                          <td className="whitespace-nowrap px-3 py-2 text-stone-700">{item.label}</td>
                          <td className="px-3 py-2 leading-5 text-stone-600">{item.value}</td>
                          <td className="px-3 py-2 text-black/40">{item.source}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>

              <section className="mt-6">
                <h2 className="text-sm font-semibold text-stone-800">四、完整时间戳链</h2>
                <ol className="mt-3 space-y-0">
                  {report.events.map((event, index) => (
                    <li key={`${event.at}-${index}`} className="timeline-item flex gap-3 border-l border-orange-100 pb-3 pl-4">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                          <span className="text-[10px] tabular-nums text-black/40">{formatTime(event.at)}</span>
                          <span className="text-xs font-medium text-stone-800">{event.label}</span>
                          {event.actor && <span className="text-[10px] text-teal-700">{event.actor}</span>}
                          {event.ref && <span className="text-[10px] text-black/30">{event.ref}</span>}
                        </div>
                        <p className="mt-0.5 text-[11px] leading-5 text-stone-600">{event.detail}</p>
                      </div>
                    </li>
                  ))}
                </ol>
              </section>

              {report.consensus && (
                <section className="mt-6">
                  <h2 className="text-sm font-semibold text-stone-800">五、谈拢卡与少数意见</h2>
                  <div className="mt-3 rounded-xl border border-teal-100 bg-teal-50/40 p-3">
                    <p className="text-[11px] text-stone-600">
                      谈拢卡状态：
                      <span className="font-medium text-teal-900">
                        {report.consensus.status === "confirmed" ? "已逐项确认生效" : "草稿待确认"}
                      </span>
                      {report.consensus.confirmed_at && ` · ${formatTime(report.consensus.confirmed_at)}`}
                    </p>
                    {report.consensus.items.length > 0 && (
                      <ul className="mt-2 space-y-1 text-[11px] leading-5 text-stone-600">
                        {report.consensus.items.map((item, index) => (
                          <li key={index}>· {item}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                  <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50/40 p-3">
                    <p className="text-[11px] font-medium text-amber-900">
                      未采纳的少数意见及理由（{report.consensus.minority_opinions.length} 条，原文保留）
                    </p>
                    {report.consensus.minority_opinions.length === 0 ? (
                      <p className="mt-1 text-[11px] leading-5 text-stone-600">
                        谈拢卡明确记录为 0 条少数意见，字段未被删除。
                      </p>
                    ) : (
                      <ul className="mt-2 space-y-2 text-[11px] leading-5 text-stone-600">
                        {report.consensus.minority_opinions.map((item, index) => (
                          <li key={index}>
                            <span className="font-medium text-stone-800">{item.held_by}：</span>
                            {item.opinion}
                            <span className="block text-[10px] text-black/45">未采纳理由：{item.reason_not_adopted}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </section>
              )}

              {report.offline.length > 0 && (
                <section className="mt-6">
                  <h2 className="text-sm font-semibold text-stone-800">六、线下共识证据</h2>
                  <div className="mt-3 space-y-3">
                    {report.offline.map((item) => (
                      <div key={item.id} className="rounded-xl border border-stone-200 p-3">
                        <p className="text-[11px] text-stone-700">
                          {formatTime(item.held_at ?? item.created_at)} · 现场签字 {item.signed_count} 人 · 补录人{" "}
                          {item.recorder_name ?? "未标注"}
                          {item.ai_scanned ? " · 签字表经辅助识别" : ""}
                        </p>
                        {item.notes && <p className="mt-1 text-[11px] leading-5 text-stone-600">{item.notes}</p>}
                        <div className="mt-2 grid grid-cols-3 gap-2 sm:grid-cols-4">
                          {item.photos.slice(0, 8).map((photo) => {
                            const url = data.photo_urls[photo];
                            return url ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img
                                key={photo}
                                src={url}
                                alt="线下议事现场"
                                className="h-20 w-full rounded-lg object-cover ring-1 ring-stone-200"
                              />
                            ) : (
                              <span key={photo} className="rounded-lg bg-stone-100 p-2 text-[10px] text-stone-500">
                                照片待加载
                              </span>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              )}

              <section className="mt-7 border-t-2 border-dashed border-orange-200 pt-4">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <h2 className="text-sm font-semibold text-stone-800">防篡改校验码</h2>
                    <p className="mt-1 text-[10px] leading-5 text-black/45">
                      基于议题事实、时间线、证据清单与少数意见计算 SHA-256 摘要。记录一旦被改动，校验码将不再匹配。
                    </p>
                  </div>
                  <div className="rounded-xl border-2 border-stone-800 px-4 py-3 text-center">
                    <p className="font-mono text-base font-bold tracking-wider text-stone-900">{data.checksum}</p>
                    <p className="mt-1 text-[9px] tracking-[0.3em] text-stone-500">YIJIAN · COMPLIANCE</p>
                  </div>
                </div>
                <p className="mt-2 break-all font-mono text-[9px] leading-4 text-black/35">SHA-256: {data.digest}</p>
                <p className="mt-2 text-[10px] leading-5 text-black/45">
                  {data.issued
                    ? data.issued.tampered
                      ? `⚠ 本报告生成后记录已发生变更（上次归档 ${formatTime(data.issued.at)}，校验码 ${
                          data.issued.checksum
                        }）。请重新生成并归档后再对外出具。`
                      : `✓ 已归档校验码与当前记录一致，归档时间 ${formatTime(data.issued.at)}。`
                    : "尚未归档校验码。点击上方「生成并归档校验码」，把当前版本固定下来，方便日后核对。"}
                </p>
              </section>

              <footer className="mt-6 border-t border-orange-100 pt-3 text-[10px] leading-5 text-black/40">
                本报告由「议见」根据本议题真实记录自动生成，数据来源：issues / position_cards / pause_reports /
                proposal_bundles / consensus_cards / tasks / audit_logs。报告仅证明程序留痕，不代表对任何一方的评价。
                出具单位：{report.issue.created_by_name} · {formatTime(report.generated_at)}
              </footer>
            </>
          )}
        </div>
      </main>
    </>
  );
}

function SummaryCell({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-orange-100 bg-orange-50/30 p-2.5">
      <p className="text-[10px] text-black/45">{label}</p>
      <p className="mt-0.5 text-xs font-medium text-stone-800">{value}</p>
    </div>
  );
}
