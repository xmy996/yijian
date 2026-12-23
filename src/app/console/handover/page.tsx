"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

interface HandoverPayload {
  community_name: string;
  scope_label?: string;
  generated_at: string;
  generated_by: string;
  summary: {
    total_issues: number;
    active_issues: number;
    closed_consensus: number;
    pending_kb: number;
    pending_reviews: number;
    unfinished_tasks: number;
  };
  key_people: Array<{ name: string; cards: number; boundary_cards: number; issue_count: number; note: string }>;
  sensitive_issues: Array<{ id: string; title: string; stage: string; reason: string; note: string }>;
  stuck_issues: Array<{ id: string; title: string; pauses: number; missing_info: string; trigger: string }>;
  unfinished_tasks: Array<{ issue_title: string; description: string; due_date: string | null }>;
  pitfalls: string[];
  checklist: Array<{ label: string; done: boolean }>;
}

export default function HandoverPage() {
  const [data, setData] = useState<HandoverPayload | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void fetch("/api/console/handover", { cache: "no-store" })
      .then(async (response) => {
        const payload = (await response.json()) as HandoverPayload & { message?: string; error?: string };
        if (!response.ok) throw new Error(payload.message ?? payload.error ?? "交接报告生成失败");
        if (active) setData(payload);
      })
      .catch((reason) => {
        if (active) setError(reason instanceof Error ? reason.message : "交接报告生成失败");
      });
    return () => {
      active = false;
    };
  }, []);

  return (
    <>
      <style>{`
        @media print {
          body { background: #fff !important; }
          .no-print { display: none !important; }
          .handover-sheet { box-shadow: none !important; border: none !important; padding: 0 !important; }
          .handover-block { break-inside: avoid; page-break-inside: avoid; }
          @page { size: A4; margin: 14mm; }
        }
      `}</style>
      <main className="mx-auto max-w-3xl px-4 pb-16 pt-6">
        <div className="no-print mb-4 flex flex-wrap items-center justify-between gap-2">
          <Link href="/console/admin" className="text-xs text-black/45 hover:text-black">
            ← 返回 AI 指挥中心
          </Link>
          <button
            type="button"
            data-testid="handover-print"
            onClick={() => window.print()}
            className="rounded-lg bg-stone-900 px-3 py-2 text-xs font-medium text-white hover:bg-stone-800"
          >
            打印 / 导出 PDF
          </button>
        </div>

        <div className="handover-sheet rounded-2xl border border-stone-200 bg-[#fffdf8] p-6 shadow-sm sm:p-9">
          {error && <p className="text-sm text-rose-600">{error}</p>}
          {!data && !error && <p className="text-sm text-stone-400">主任助手正在翻阅历届议事记录，生成避坑指南……</p>}

          {data && (
            <>
              <header className="border-b-2 border-stone-800 pb-4">
                <p className="text-[10px] tracking-[0.4em] text-stone-400">议见 · 居委会工作交接</p>
                <h1 className="mt-2 text-2xl font-bold text-stone-900">《新主任避坑指南》</h1>
                <p className="mt-1 text-sm text-stone-600">
                  {data.community_name} · 基于 {data.summary.total_issues} 个真实议题自动生成
                </p>
                <p data-testid="stats-scope" className="mt-1 text-[10px] text-stone-400">
                  {data.scope_label ?? `统计范围：${data.community_name} · 累计（全部历史）`}
                </p>
                <p className="mt-2 text-[10px] text-stone-400">
                  生成时间 {new Date(data.generated_at).toLocaleString("zh-CN")} · 生成人 {data.generated_by}
                </p>
              </header>

              <section className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
                {[
                  ["进行中议题", data.summary.active_issues],
                  ["有共识结案", data.summary.closed_consensus],
                  ["待确认谈拢卡", data.summary.pending_reviews],
                  ["未收尾任务", data.summary.unfinished_tasks],
                ].map(([label, value]) => (
                  <div key={String(label)} className="rounded-lg border border-stone-200 bg-white p-2.5">
                    <p className="text-[10px] text-stone-400">{label}</p>
                    <p className="mt-0.5 text-lg font-semibold text-stone-800">{value}</p>
                  </div>
                ))}
              </section>

              <section className="handover-block mt-6">
                <h2 className="text-sm font-semibold text-stone-900">一、先记住这几个人</h2>
                <p className="mt-1 text-[11px] leading-5 text-stone-500">
                  以下只统计公开议事行为，不代表对任何人的性格评价。沟通前先看原话，再下判断。
                </p>
                <div className="mt-2 space-y-2">
                  {data.key_people.length === 0 && (
                    <p className="text-[11px] text-stone-400">暂无足够的正式立场记录。</p>
                  )}
                  {data.key_people.map((person) => (
                    <div key={person.name} className="rounded-xl border border-stone-200 bg-white p-3">
                      <p className="text-xs font-medium text-stone-800">
                        {person.name}
                        <span className="ml-2 font-normal text-stone-400">
                          立场卡 {person.cards} 份 · 写明条件 {person.boundary_cards} 次 · 涉及 {person.issue_count} 个议题
                        </span>
                      </p>
                      <p className="mt-1 text-[11px] leading-5 text-stone-600">{person.note}</p>
                    </div>
                  ))}
                </div>
              </section>

              <section className="handover-block mt-6">
                <h2 className="text-sm font-semibold text-stone-900">二、这些钱最敏感</h2>
                <div className="mt-2 space-y-2">
                  {data.sensitive_issues.length === 0 && (
                    <p className="text-[11px] text-stone-400">近期没有涉及资金分摊的议题。</p>
                  )}
                  {data.sensitive_issues.map((issue) => (
                    <div key={issue.id} className="rounded-xl border border-amber-200 bg-amber-50/50 p-3">
                      <p className="text-xs font-medium text-amber-900">{issue.title}</p>
                      <p className="mt-1 text-[11px] leading-5 text-stone-600">历史卡点：{issue.reason}</p>
                      <p className="mt-0.5 text-[11px] leading-5 text-amber-900">{issue.note}</p>
                    </div>
                  ))}
                </div>
              </section>

              <section className="handover-block mt-6">
                <h2 className="text-sm font-semibold text-stone-900">三、这些事还没谈完</h2>
                <div className="mt-2 space-y-2">
                  {data.stuck_issues.length === 0 && (
                    <p className="text-[11px] text-stone-400">没有经历多次休会仍卡住的议题。</p>
                  )}
                  {data.stuck_issues.map((issue) => (
                    <div key={issue.id} className="rounded-xl border border-rose-100 bg-rose-50/40 p-3">
                      <p className="text-xs font-medium text-stone-800">
                        {issue.title}
                        <span className="ml-2 font-normal text-rose-700">休会 {issue.pauses} 次</span>
                      </p>
                      <p className="mt-1 text-[11px] leading-5 text-stone-600">
                        最近卡在：{issue.trigger}；缺失信息：{issue.missing_info}
                      </p>
                    </div>
                  ))}
                </div>
              </section>

              <section className="handover-block mt-6">
                <h2 className="text-sm font-semibold text-stone-900">四、这些任务还没收尾</h2>
                {data.unfinished_tasks.length === 0 ? (
                  <p className="mt-2 text-[11px] text-stone-400">没有未完成任务。</p>
                ) : (
                  <ul className="mt-2 space-y-1.5">
                    {data.unfinished_tasks.map((task, index) => (
                      <li key={index} className="rounded-lg border border-stone-200 bg-white px-3 py-2 text-[11px] text-stone-600">
                        <span className="text-stone-800">{task.issue_title}</span>：{task.description}
                        {task.due_date ? `（截止 ${task.due_date}）` : ""}
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              <section className="handover-block mt-6 rounded-xl border border-teal-200 bg-teal-50/40 p-4">
                <h2 className="text-sm font-semibold text-teal-900">五、避坑清单</h2>
                <ol className="mt-2 space-y-1.5 text-[11px] leading-6 text-stone-700">
                  {data.pitfalls.map((pitfall, index) => (
                    <li key={index}>
                      <span className="mr-1 text-teal-800">{index + 1}.</span>
                      {pitfall}
                    </li>
                  ))}
                </ol>
              </section>

              <section className="handover-block mt-6">
                <h2 className="text-sm font-semibold text-stone-900">六、接任检查清单</h2>
                <ul className="mt-2 space-y-1.5">
                  {data.checklist.map((item) => (
                    <li key={item.label} className="flex items-center gap-2 text-[11px] text-stone-600">
                      <span
                        className={`flex h-4 w-4 items-center justify-center rounded border text-[9px] ${
                          item.done ? "border-teal-600 bg-teal-600 text-white" : "border-stone-300 bg-white text-transparent"
                        }`}
                      >
                        ✓
                      </span>
                      {item.label}
                    </li>
                  ))}
                </ul>
              </section>

              <footer className="mt-7 border-t border-stone-200 pt-3 text-[10px] leading-5 text-stone-400">
                本报告由「议见」根据本社区真实议题、立场卡、休会记录与任务清单生成，仅用于工作交接，不构成对任何居民的评价。
                涉及个人信息的页面请在交接后妥善保管。
              </footer>
            </>
          )}
        </div>
      </main>
    </>
  );
}
