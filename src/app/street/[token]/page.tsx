"use client";

import { useCallback, useEffect, useState } from "react";

interface StreetPayload {
  community_name: string;
  note: string;
  expires_at: string;
  readonly_notice: string;
  stats: {
    total_issues: number;
    active_issues: number;
    closed_this_month: number;
    consensus_rate: number;
    redline_blocks: number;
    emergency_archived: number;
    filings_confirmed: number;
    stage_buckets: Array<{ stage: string; count: number }>;
  };
  redlines: Array<{ issue_id: string; issue_title: string; codes: string[]; at: string }>;
  emergencies: Array<{
    issue_id: string;
    issue_title: string;
    at: string;
    agrees: number;
    required: number;
    filed: boolean;
    filed_at: string | null;
  }>;
}

export default function StreetPage({ params }: { params: Promise<{ token: string }> }) {
  const [token, setToken] = useState<string | null>(null);
  const [data, setData] = useState<StreetPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    void params.then((value) => setToken(value.token));
  }, [params]);

  const load = useCallback(async () => {
    if (!token) return;
    try {
      const response = await fetch(`/api/street/${token}`, { cache: "no-store" });
      const payload = (await response.json()) as StreetPayload & { error?: string; message?: string };
      if (!response.ok) throw new Error(payload.message ?? payload.error ?? "读取失败");
      setData(payload);
      setError(null);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "读取失败");
    }
  }, [token]);

  useEffect(() => {
    void load();
  }, [load]);

  async function confirmFiling(issueId: string) {
    if (!token) return;
    setBusy(issueId);
    try {
      const response = await fetch(`/api/street/${token}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "confirm_filing", issue_id: issueId }),
      });
      const payload = (await response.json()) as { error?: string; message?: string };
      if (!response.ok) throw new Error(payload.message ?? payload.error ?? "备案失败");
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "备案失败");
    } finally {
      setBusy(null);
    }
  }

  if (error && !data) {
    return (
      <main className="mx-auto max-w-lg px-4 py-16 text-center">
        <p className="text-3xl" aria-hidden>🔒</p>
        <h1 className="mt-3 text-lg font-semibold text-stone-900">只读视图暂不可用</h1>
        <p className="mt-2 text-sm text-stone-500">{error}</p>
      </main>
    );
  }
  if (!data) {
    return <main className="mx-auto max-w-lg px-4 py-16 text-center text-sm text-stone-400">正在加载监管视图…</main>;
  }

  const statCards = [
    { label: "在议议题", value: data.stats.active_issues },
    { label: "本月结案", value: data.stats.closed_this_month },
    { label: "共识率", value: `${data.stats.consensus_rate}%` },
    { label: "红线拦截", value: data.stats.redline_blocks },
    { label: "紧急归档", value: data.stats.emergency_archived },
    { label: "已备案", value: data.stats.filings_confirmed },
  ];

  return (
    <main className="mx-auto max-w-4xl px-4 py-8">
      <header className="rounded-3xl border border-stone-200 bg-white p-5 shadow-sm">
        <p className="text-[11px] font-medium uppercase tracking-wider text-stone-400">街道办 · 穿透监管（只读）</p>
        <h1 className="mt-1 text-xl font-semibold text-stone-900">{data.community_name}</h1>
        <p className="mt-1 text-xs text-stone-500">{data.readonly_notice}</p>
        <p className="mt-2 text-[11px] text-stone-400">
          授权到期：{new Date(data.expires_at).toLocaleString("zh-CN")}
          {data.note ? ` · 备注：${data.note}` : ""}
        </p>
      </header>

      {error && <p className="mt-3 rounded-xl bg-rose-50 p-3 text-xs text-rose-700">{error}</p>}

      <section className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3" data-testid="street-stats">
        {statCards.map((card) => (
          <div key={card.label} className="rounded-2xl border border-stone-200 bg-white p-3 text-center shadow-sm">
            <p className="text-lg font-semibold text-stone-900">{card.value}</p>
            <p className="mt-0.5 text-[11px] text-stone-500">{card.label}</p>
          </div>
        ))}
      </section>

      <section className="mt-4 rounded-2xl border border-stone-200 bg-white p-4 shadow-sm">
        <h2 className="text-sm font-semibold text-stone-900">议题阶段分布</h2>
        <div className="mt-2 flex flex-wrap gap-2">
          {data.stats.stage_buckets.length === 0 ? (
            <span className="text-xs text-stone-400">暂无议题</span>
          ) : (
            data.stats.stage_buckets.map((bucket) => (
              <span key={bucket.stage} className="rounded-xl bg-stone-50 px-2.5 py-1 text-[11px] text-stone-600">
                {bucket.stage} · {bucket.count}
              </span>
            ))
          )}
        </div>
      </section>

      <section className="mt-4 rounded-2xl border border-rose-200 bg-white p-4 shadow-sm">
        <h2 className="text-sm font-semibold text-stone-900">⚠️ 红线预警与合规溯源</h2>
        {data.redlines.length === 0 ? (
          <p className="mt-2 text-xs text-stone-400">近期没有触发程序红线拦截。</p>
        ) : (
          <ul className="mt-2 space-y-2">
            {data.redlines.map((item, index) => (
              <li key={`${item.issue_id}-${index}`} className="rounded-xl bg-rose-50/70 p-3 text-xs">
                <p className="font-medium text-rose-800">{item.issue_title}</p>
                <p className="mt-0.5 text-stone-600">拦截规则：{item.codes.join("、") || "程序未达标"}</p>
                <p className="mt-0.5 text-[11px] text-stone-400">{new Date(item.at).toLocaleString("zh-CN")}</p>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="mt-4 rounded-2xl border border-amber-200 bg-white p-4 shadow-sm" data-testid="street-emergencies">
        <h2 className="text-sm font-semibold text-stone-900">🚨 紧急直通车归档与备案</h2>
        <p className="mt-1 text-[11px] text-stone-500">社区可先处置后补流程；上级在这里完成线上备案确认，不代替居民表决。</p>
        {data.emergencies.length === 0 ? (
          <p className="mt-2 text-xs text-stone-400">暂无紧急归档记录。</p>
        ) : (
          <ul className="mt-2 space-y-2">
            {data.emergencies.map((item) => (
              <li key={item.issue_id} className="rounded-xl bg-amber-50/60 p-3 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium text-stone-800">{item.issue_title}</span>
                  <span className="text-[11px] text-stone-500">
                    归档同意 {item.agrees}/{item.required} 人
                  </span>
                  {item.filed ? (
                    <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] text-emerald-700">
                      已备案
                      {item.filed_at ? ` · ${new Date(item.filed_at).toLocaleDateString("zh-CN")}` : ""}
                    </span>
                  ) : (
                    <button
                      type="button"
                      disabled={busy === item.issue_id}
                      onClick={() => void confirmFiling(item.issue_id)}
                      className="ml-auto rounded-xl bg-stone-900 px-3 py-1.5 text-[11px] text-white disabled:opacity-50"
                      data-testid="street-confirm-filing"
                    >
                      {busy === item.issue_id ? "备案中…" : "线上备案确认"}
                    </button>
                  )}
                </div>
                <p className="mt-1 text-[11px] text-stone-400">归档时间：{new Date(item.at).toLocaleString("zh-CN")}</p>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
