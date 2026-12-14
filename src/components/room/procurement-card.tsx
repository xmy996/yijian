"use client";

import { useState } from "react";

interface QuoteRow {
  id: string;
  vendor_name: string;
  amount: number;
  duration_days: number;
  qualifications: string | null;
  note: string | null;
  support_count?: number;
}

interface ProcurementPayload {
  kind: "procurement_request" | "procurement_compare";
  request?: { id: string; title: string; scope: string; budget: number; deadline: string | null };
  request_id?: string;
  quotes?: QuoteRow[];
}

/** 报价对比卡：公开资质 / 报价 / 工期与居民支持数；不评优劣、不推荐中标 */
export function ProcurementCard({ issueId, payload }: { issueId: string; payload: ProcurementPayload }) {
  const [quotes, setQuotes] = useState<QuoteRow[]>(payload.quotes ?? []);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const request = payload.request;

  async function support(quoteId: string) {
    setBusyId(quoteId);
    setNotice(null);
    try {
      const response = await fetch(`/api/issues/${issueId}/procurement/${quoteId}/support`, { method: "POST" });
      const payloadBody = (await response.json()) as { count?: number; message?: string; error?: string };
      if (!response.ok) throw new Error(payloadBody.message ?? payloadBody.error ?? "操作失败");
      setQuotes((prev) =>
        prev.map((quote) =>
          quote.id === quoteId ? { ...quote, support_count: payloadBody.count ?? quote.support_count } : quote
        )
      );
      setNotice(payloadBody.message ?? null);
    } catch (reason) {
      setNotice(reason instanceof Error ? reason.message : "操作失败");
    } finally {
      setBusyId(null);
    }
  }

  if (!request) {
    return <p className="text-xs text-stone-500">采买需求信息缺失。</p>;
  }

  return (
    <div data-testid="procurement-card" className="rounded-2xl border border-teal-200 bg-teal-50/50 p-3">
      <div className="flex items-center gap-2">
        <span className="rounded-full bg-teal-700 px-2 py-0.5 text-[10px] text-white">阳光采买</span>
        <p className="min-w-0 flex-1 truncate text-sm font-semibold text-teal-950">{request.title}</p>
        <span className="shrink-0 font-mono text-[10px] text-teal-800">预算 ¥{request.budget.toLocaleString("zh-CN")}</span>
      </div>
      <p className="mt-1 line-clamp-2 text-[11px] leading-5 text-teal-900/70">{request.scope}</p>

      {quotes.length === 0 ? (
        <p className="mt-2 rounded-lg bg-white/70 px-2.5 py-2 text-[11px] text-teal-900/60">
          等待供应商报价。需求说明书已生成专属填报链接，报价会自动汇总到这张卡。
        </p>
      ) : (
        <div className="mt-2 space-y-1.5">
          {quotes.map((quote) => (
            <div key={quote.id} className="flex items-center gap-2 rounded-lg bg-white px-2.5 py-2">
              <div className="min-w-0 flex-1">
                <p className="truncate text-[12px] font-medium text-stone-800">
                  {quote.vendor_name}
                  {quote.qualifications ? (
                    <span className="ml-1 rounded bg-stone-100 px-1 text-[9px] font-normal text-stone-500">
                      {quote.qualifications.slice(0, 16)}
                    </span>
                  ) : null}
                </p>
                <p className="font-mono text-[10px] text-stone-500">
                  ¥{quote.amount.toLocaleString("zh-CN")} · 工期 {quote.duration_days} 天
                </p>
              </div>
              <button
                type="button"
                disabled={busyId === quote.id}
                onClick={() => void support(quote.id)}
                className="shrink-0 rounded-full border border-teal-300 px-2 py-1 text-[10px] text-teal-800 disabled:opacity-50"
              >
                支持 {quote.support_count ?? 0}
              </button>
            </div>
          ))}
        </div>
      )}
      <p className="mt-1.5 text-[9px] leading-4 text-teal-900/50">
        支持只是意向，不等于中标；AI 不推荐任何一家，最终由业主按议事规则决定。
      </p>
      {notice && <p className="mt-1 text-[10px] text-teal-800">{notice}</p>}
    </div>
  );
}
