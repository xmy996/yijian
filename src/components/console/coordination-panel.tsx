"use client";

import { useCallback, useEffect, useState } from "react";
import type { CoordinationCluster } from "@/lib/cross-issue";

interface Payload {
  active_issue_count: number;
  pool_total: number | null;
  clusters: CoordinationCluster[];
}

const KIND_LABEL: Record<CoordinationCluster["kind"], string> = {
  space: "空间撞车",
  budget: "资金撞车",
  template: "同类改造",
};

/**
 * 第六十一阶段：跨议题宏观统筹。
 * 只给合并建议与一键关联，最终是否合并由主持人决定；AI 不评价议题优先级。
 */
export function CoordinationPanel() {
  const [payload, setPayload] = useState<Payload | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const response = await fetch("/api/console/coordination", { cache: "no-store" });
      const data = (await response.json()) as Payload & { error?: string; message?: string };
      if (!response.ok) throw new Error(data.message ?? data.error ?? "统筹分析失败");
      setPayload(data);
      setError(null);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "统筹分析失败");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function act(cluster: CoordinationCluster, action: "merge" | "link") {
    setBusy(cluster.key);
    setMessage(null);
    try {
      const response = await fetch("/api/console/coordination", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action,
          issue_ids: cluster.issue_ids,
          joint_title: action === "merge" ? cluster.merge_title : null,
        }),
      });
      const data = (await response.json()) as { error?: string; message?: string };
      if (!response.ok) throw new Error(data.message ?? data.error ?? "操作失败");
      setMessage(
        action === "merge"
          ? `已合并为《${cluster.merge_title}》，原议题时间线保留。`
          : "已建立关联，双方时间线独立保留。"
      );
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "操作失败");
    } finally {
      setBusy(null);
    }
  }

  return (
    <section
      className="mt-4 rounded-3xl border border-stone-200 bg-white p-5 shadow-sm"
      data-testid="coordination-panel"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-stone-900">🧩 跨议题统筹</h2>
          <p className="mt-1 text-xs text-stone-500">
            自动识别在议议题里「同一笔维修基金 / 同一块公共场地 / 同一类改造」的潜在撞车，只给合并建议，不替你做决定。
          </p>
        </div>
        <button
          type="button"
          onClick={() => void load()}
          className="rounded-xl border border-stone-200 px-3 py-1.5 text-xs text-stone-600 hover:bg-stone-50"
        >
          重新扫描
        </button>
      </div>

      {error && <p className="mt-3 rounded-xl bg-rose-50 p-2 text-xs text-rose-700">{error}</p>}
      {message && <p className="mt-3 rounded-xl bg-emerald-50 p-2 text-xs text-emerald-700">{message}</p>}

      {!payload ? (
        <p className="mt-4 text-xs text-stone-400">正在比对在议议题的资源占用…</p>
      ) : payload.clusters.length === 0 ? (
        <p className="mt-4 rounded-xl bg-stone-50 p-3 text-xs text-stone-500">
          暂未发现明显撞车：当前 {payload.active_issue_count} 个在议议题没有共用预算、场地或同类改造。
        </p>
      ) : (
        <ul className="mt-4 space-y-3">
          {payload.clusters.map((cluster) => (
            <li key={cluster.key} className="rounded-2xl border border-amber-200 bg-amber-50/60 p-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-medium text-amber-800">
                  {KIND_LABEL[cluster.kind]} · {cluster.label}
                </span>
                <span className="text-[11px] text-stone-500">{cluster.issue_ids.length} 个议题</span>
                {cluster.estimated_saving > 0 && (
                  <span className="text-[11px] text-emerald-700">
                    预计可省 ¥{cluster.estimated_saving.toLocaleString("zh-CN")}
                  </span>
                )}
              </div>
              <p className="mt-2 text-sm leading-relaxed text-stone-800">{cluster.suggestion}</p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {cluster.issue_titles.map((title, index) => (
                  <span
                    key={`${cluster.key}-${index}`}
                    className="rounded-lg bg-white px-2 py-1 text-[11px] text-stone-600"
                  >
                    {title}
                  </span>
                ))}
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={busy === cluster.key}
                  onClick={() => void act(cluster, "merge")}
                  className="rounded-xl bg-stone-900 px-3 py-1.5 text-xs text-white disabled:opacity-50"
                >
                  {busy === cluster.key ? "处理中…" : "合并为联合议题"}
                </button>
                <button
                  type="button"
                  disabled={busy === cluster.key}
                  onClick={() => void act(cluster, "link")}
                  className="rounded-xl border border-stone-300 px-3 py-1.5 text-xs text-stone-700 disabled:opacity-50"
                >
                  建立关联
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
