"use client";

import { useCallback, useEffect, useState } from "react";

interface RequestRow {
  id: string;
  title: string;
  scope: string;
  budget: number;
  deadline: string | null;
  created_at: string;
  quotes: Array<{
    id: string;
    vendor_name: string;
    amount: number;
    duration_days: number;
    qualifications: string | null;
    contact: string | null;
    note: string | null;
    created_at: string;
  }>;
}

interface Payload {
  enabled: boolean;
  is_host: boolean;
  requests: RequestRow[];
  supports: Array<{ quote_id: string; user_id: string }>;
}

/** 治理台阳光采买：主持人发需求说明书、复制供应商填报链接、查看报价与居民支持数 */
export function ProcurementPanel({ issueId }: { issueId: string }) {
  const [data, setData] = useState<Payload | null>(null);
  const [title, setTitle] = useState("");
  const [scope, setScope] = useState("");
  const [budget, setBudget] = useState("");
  const [deadline, setDeadline] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const response = await fetch(`/api/issues/${issueId}/procurement`, { cache: "no-store" });
      if (!response.ok) return;
      setData((await response.json()) as Payload);
    } catch {
      // 保留下一次刷新
    }
  }, [issueId]);

  useEffect(() => {
    void load();
    const timer = window.setInterval(() => void load(), 12000);
    return () => window.clearInterval(timer);
  }, [load]);

  async function create() {
    setBusy(true);
    setNotice(null);
    try {
      const response = await fetch(`/api/issues/${issueId}/procurement`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title,
          scope,
          budget: Number(budget),
          deadline: deadline ? new Date(deadline).toISOString() : null,
        }),
      });
      const payload = (await response.json()) as { message?: string; error?: string };
      if (!response.ok) throw new Error(payload.message ?? payload.error ?? "发布失败");
      setNotice("需求说明书已发布，链接已生成，可复制给物业 / 供应商。");
      setTitle("");
      setScope("");
      setBudget("");
      setDeadline("");
      await load();
    } catch (reason) {
      setNotice(reason instanceof Error ? reason.message : "发布失败");
    } finally {
      setBusy(false);
    }
  }

  if (!data?.enabled) return null;

  const supportCount = new Map<string, number>();
  for (const row of data.supports) {
    supportCount.set(row.quote_id, (supportCount.get(row.quote_id) ?? 0) + 1);
  }

  return (
    <section data-testid="procurement-panel" className="mt-6 rounded-2xl border border-teal-200 bg-teal-50/40 p-4">
      <div className="flex items-center gap-2">
        <h2 className="text-sm font-medium text-teal-950">阳光采买</h2>
        <span className="rounded-full bg-white px-2 py-0.5 text-[10px] text-teal-700">
          公共维修 / 公共资金 · 多方比价
        </span>
      </div>
      <p className="mt-1 text-[11px] leading-5 text-teal-900/70">
        发布需求说明书后生成专属填报链接，物业 / 供应商无需注册即可报价；报价与居民支持数会同步到议见厅公屏。
      </p>

      {data.is_host && (
        <div className="mt-3 grid gap-2 rounded-xl bg-white p-3 sm:grid-cols-2">
          <input
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            placeholder="需求标题，例如：3号楼外墙维修"
            className="rounded-lg border border-teal-100 px-3 py-2 text-xs outline-none focus:border-teal-400"
          />
          <input
            type="number"
            value={budget}
            onChange={(event) => setBudget(event.target.value)}
            placeholder="预算（元），例如：50000"
            className="rounded-lg border border-teal-100 px-3 py-2 text-xs outline-none focus:border-teal-400"
          />
          <textarea
            value={scope}
            onChange={(event) => setScope(event.target.value)}
            rows={2}
            placeholder="需求说明：范围、材料要求、验收标准（至少 10 字）"
            className="sm:col-span-2 rounded-lg border border-teal-100 px-3 py-2 text-xs outline-none focus:border-teal-400"
          />
          <label className="text-[10px] text-teal-900/60">
            报价截止（可选）
            <input
              type="datetime-local"
              value={deadline}
              onChange={(event) => setDeadline(event.target.value)}
              className="mt-0.5 w-full rounded-lg border border-teal-100 px-2 py-1.5 text-xs outline-none focus:border-teal-400"
            />
          </label>
          <button
            type="button"
            disabled={busy}
            onClick={() => void create()}
            className="self-end rounded-full bg-teal-700 px-4 py-2 text-xs font-medium text-white disabled:opacity-50"
          >
            {busy ? "发布中…" : "发布需求说明书"}
          </button>
        </div>
      )}

      {notice && <p className="mt-2 text-[11px] text-teal-900">{notice}</p>}

      <div className="mt-3 space-y-3">
        {data.requests.map((request) => {
          const link = typeof window === "undefined" ? "" : `${window.location.origin}/procurement/${request.id}`;
          return (
            <article key={request.id} className="rounded-xl bg-white p-3">
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-xs font-semibold text-teal-950">{request.title}</p>
                <span className="font-mono text-[10px] text-teal-800">预算 ¥{request.budget.toLocaleString("zh-CN")}</span>
                <span className="text-[10px] text-stone-400">{request.quotes.length} 家报价</span>
              </div>
              <p className="mt-1 line-clamp-2 text-[11px] leading-5 text-stone-500">{request.scope}</p>
              <div className="mt-1.5 flex flex-wrap items-center gap-2">
                <code className="min-w-0 flex-1 truncate rounded bg-stone-50 px-2 py-1 text-[10px] text-stone-500">{link}</code>
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard.writeText(link);
                    setNotice("填报链接已复制。");
                  }}
                  className="rounded-full border border-teal-300 px-2.5 py-1 text-[10px] text-teal-700"
                >
                  复制填报链接
                </button>
              </div>
              {request.quotes.length > 0 && (
                <div className="mt-2 overflow-x-auto">
                  <table className="w-full text-left text-[11px]">
                    <thead className="text-stone-400">
                      <tr>
                        <th className="py-1">供应商</th>
                        <th>报价</th>
                        <th>工期</th>
                        <th>资质</th>
                        <th>居民支持</th>
                      </tr>
                    </thead>
                    <tbody className="text-stone-600">
                      {request.quotes.map((quote) => (
                        <tr key={quote.id} className="border-t border-stone-100">
                          <td className="py-1">{quote.vendor_name}</td>
                          <td className="font-mono">¥{quote.amount.toLocaleString("zh-CN")}</td>
                          <td>{quote.duration_days} 天</td>
                          <td className="max-w-[120px] truncate">{quote.qualifications ?? "—"}</td>
                          <td>{supportCount.get(quote.id) ?? 0}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </article>
          );
        })}
        {data.requests.length === 0 && (
          <p className="text-[11px] text-stone-400">还没有采买需求。发布后，供应商与居民都会看到同一张报价对比卡。</p>
        )}
      </div>
    </section>
  );
}
