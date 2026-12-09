"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import type { CovenantDraft } from "@/lib/covenant";
import { EvidenceFingerprint } from "@/components/evidence-fingerprint";
import type { EvidenceInfo } from "@/lib/evidence";

interface CovenantResponse {
  covenant: CovenantDraft | null;
  evidence?: EvidenceInfo | null;
  reason?: string;
  issue?: { id: string; title: string; template_type: string; current_stage: string };
  error?: string;
  message?: string;
}

/** 《社区公约（草案）》：由行为规约类议题的结案共识自动提炼，可打印 / 保存 PDF */
export default function CovenantPage() {
  const params = useParams<{ id: string }>();
  const issueId = params?.id ?? "";
  const [covenant, setCovenant] = useState<CovenantDraft | null>(null);
  const [evidence, setEvidence] = useState<EvidenceInfo | null>(null);
  const [reason, setReason] = useState<string | null>(null);
  const [issueTitle, setIssueTitle] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!issueId) return;
    let active = true;
    setLoading(true);
    void fetch(`/api/issues/${issueId}/covenant`)
      .then(async (response) => {
        const payload = (await response.json()) as CovenantResponse;
        if (!response.ok) throw new Error(payload.message ?? payload.error ?? "公约加载失败");
        if (!active) return;
        setCovenant(payload.covenant);
        setEvidence(payload.evidence ?? null);
        setReason(payload.reason ?? null);
        setIssueTitle(payload.issue?.title ?? "");
      })
      .catch((reasonValue: unknown) => {
        if (active) setError(reasonValue instanceof Error ? reasonValue.message : "公约加载失败");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [issueId]);

  return (
    <>
      <style>{`
        @media print {
          @page { size: A4 portrait; margin: 16mm; }
        }
      `}</style>
      <main className="mx-auto max-w-3xl px-4 pb-16 pt-6">
        <div className="no-print mb-4 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-3 text-xs text-black/45">
            <a href={`/issue/${issueId}/room`} className="hover:text-black">
              ← 返回议见厅
            </a>
            <a href={`/console/issue/${issueId}`} className="hover:text-black">
              议事工作台
            </a>
            <a href={`/issue/${issueId}/minutes`} className="hover:text-black">
              红头纪要
            </a>
          </div>
          <button
            type="button"
            onClick={() => window.print()}
            className="rounded-full bg-red-700 px-4 py-2 text-sm font-medium text-white"
          >
            打印公约 / 保存 PDF
          </button>
        </div>

        {loading && (
          <p className="rounded-xl border border-dashed border-orange-200 p-6 text-sm text-stone-500">
            正在从谈拢卡提炼公约条款…
          </p>
        )}

        {!loading && error && (
          <p className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">{error}</p>
        )}

        {!loading && !error && !covenant && (
          <div className="rounded-xl border border-dashed border-orange-200 p-6 text-sm text-stone-500">
            <p className="font-medium text-stone-700">暂未生成《社区公约（草案）》</p>
            <p className="mt-1 text-xs leading-5">{reason ?? "议题尚未结案或没有可提炼的共识条款。"}</p>
            <p className="mt-2 text-xs leading-5 text-black/40">
              公约只从“行为规约”类议题结案后的谈拢卡条款自动提炼，不额外编造内容。
            </p>
          </div>
        )}

        {!loading && covenant && (
          <article className="covenant-sheet relative rounded-2xl border border-stone-200 bg-white p-8 text-stone-800 shadow-lg">
            <span className="pointer-events-none absolute right-6 top-6 rotate-12 rounded border-2 border-red-300 px-3 py-1 text-xs font-medium text-red-400">
              草案
            </span>

            <header className="text-center">
              <p className="text-xs tracking-[0.35em] text-red-700">议见 · 社区议事成果</p>
              <h1 className="mt-4 text-2xl font-bold leading-snug">{covenant.title}</h1>
              <p className="mt-1 text-xs text-black/50">{covenant.document_number}</p>
              <div className="mx-auto mt-3 h-[3px] w-full bg-red-700" />
            </header>

            <p className="mt-6 text-sm leading-7 indent-8">{covenant.preamble}</p>

            <section className="mt-5 space-y-3">
              {covenant.clauses.map((clause) => (
                <div key={clause.label} className="text-sm leading-7">
                  <p className="indent-8">
                    <span className="font-semibold">{clause.label}</span>　{clause.text}
                  </p>
                  {clause.kind === "condition" && (
                    <p className="ml-8 text-[11px] text-teal-700">（执行条件）</p>
                  )}
                </div>
              ))}
            </section>

            <section className="mt-7">
              <h2 className="text-sm font-semibold text-rose-800">附：未采纳的少数意见及理由</h2>
              <ul className="mt-2 space-y-1.5 text-xs leading-6 text-black/70">
                {covenant.appendix.map((item, index) => (
                  <li key={index} className="rounded-lg bg-rose-50/70 px-3 py-1.5">
                    {index + 1}. {item}
                  </li>
                ))}
              </ul>
            </section>

            <section className="mt-6 rounded-xl bg-stone-50 p-3 text-xs leading-5 text-black/60">
              <p>{covenant.effect_text}</p>
              <p className="mt-1">{covenant.source_note}</p>
            </section>

            <footer className="mt-10 flex items-end justify-between text-sm">
              <span>{issueTitle ? `议题来源：${issueTitle}` : ""}</span>
              <span className="text-right text-xs text-black/50">
                社区居民委员会 / 业主委员会（盖章）
                <br />
                {new Date(covenant.generated_at).toLocaleDateString("zh-CN")}
              </span>
            </footer>

            <EvidenceFingerprint evidence={evidence} label="社区公约" />
          </article>
        )}
      </main>
    </>
  );
}
