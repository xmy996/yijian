"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";

/** 从 /api/me/fidelity 拉取的履约信用快照 */
interface FidelitySnapshot {
  user_id: string;
  total: number;
  done: number;
  cancelled: number;
  overdue: number;
  pending: number;
  on_time_rate: number;
  overdue_rate: number;
  latest_due: string | null;
  upcoming: Array<{ id: string; title: string; due_date: string | null; issue_title: string | null }>;
  overdue_list: Array<{ id: string; title: string; due_date: string | null; issue_title: string | null }>;
  done_recent: Array<{ id: string; title: string; due_date: string | null; issue_title: string | null }>;
}

export function FidelitySummaryCard() {
  const [snapshot, setSnapshot] = useState<FidelitySnapshot | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const response = await fetch("/api/me/fidelity", { cache: "no-store" });
      if (!response.ok) throw new Error("加载失败");
      const payload = (await response.json()) as { snapshot: FidelitySnapshot };
      setSnapshot(payload.snapshot);
    } catch {
      setSnapshot(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  if (loading) {
    return (
      <section className="rounded-3xl bg-white/85 p-4 shadow-sm md:p-5">
        <p className="text-xs text-stone-400">正在核对你的履约信用…</p>
      </section>
    );
  }

  if (!snapshot) return null;

  return (
    <section
      data-testid="fidelity-summary"
      className="rounded-3xl border border-teal-100 bg-gradient-to-br from-white via-teal-50/40 to-white p-4 shadow-sm md:p-5"
    >
      <div className="flex items-center justify-between">
        <div>
          <h3 className="text-sm font-semibold text-stone-900">履约信用 · 摘要</h3>
          <p className="text-[11px] text-stone-500">兑现率 = 已兑现 / (总数 - 已取消)。逾期只做提醒，不扣分。</p>
        </div>
        <button
          type="button"
          onClick={() => void load()}
          className="rounded-full bg-teal-50 px-2.5 py-1 text-[10px] text-teal-700 hover:bg-teal-100"
        >
          刷新
        </button>
      </div>

      <div className="mt-3 grid grid-cols-3 gap-2 text-center">
        <div className="rounded-xl bg-teal-50/80 py-2">
          <p className="text-lg font-bold text-teal-700 tabular-nums">{snapshot.on_time_rate}%</p>
          <p className="text-[10px] text-stone-500">兑现率</p>
        </div>
        <div className="rounded-xl bg-white py-2 ring-1 ring-stone-100">
          <p className="text-lg font-bold text-stone-700 tabular-nums">
            {snapshot.done}/{Math.max(1, snapshot.total - snapshot.cancelled)}
          </p>
          <p className="text-[10px] text-stone-500">承诺项</p>
        </div>
        <div className="rounded-xl bg-white py-2 ring-1 ring-stone-100">
          <p
            className={`text-lg font-bold tabular-nums ${
              snapshot.overdue > 0 ? "text-rose-600" : "text-emerald-600"
            }`}
          >
            {snapshot.overdue}
          </p>
          <p className="text-[10px] text-stone-500">逾期中</p>
        </div>
      </div>

      {snapshot.overdue_list.length > 0 && (
        <div className="mt-3 rounded-xl border border-rose-100 bg-rose-50/70 p-2.5">
          <p className="text-[11px] font-medium text-rose-800">逾期提醒</p>
          <ul className="mt-1 space-y-0.5">
            {snapshot.overdue_list.slice(0, 2).map((item) => (
              <li key={item.id} className="truncate text-[11px] text-rose-700/90">
                · {item.title}
                {item.issue_title ? ` · ${item.issue_title}` : ""}
              </li>
            ))}
          </ul>
        </div>
      )}

      {snapshot.upcoming.length > 0 && (
        <div className="mt-2 rounded-xl bg-white p-2.5 ring-1 ring-stone-100">
          <p className="text-[11px] font-medium text-stone-600">近期承诺</p>
          <ul className="mt-1 space-y-0.5">
            {snapshot.upcoming.slice(0, 2).map((item) => (
              <li key={item.id} className="truncate text-[11px] text-stone-600">
                · {item.title}
                {item.due_date ? ` · ${item.due_date.slice(0, 10)}` : ""}
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

interface DataRightsCardProps {
  sessionUserId: string | null;
}

export function DataRightsCard({ sessionUserId }: DataRightsCardProps) {
  const [exporting, setExporting] = useState(false);
  const [exiting, setExiting] = useState(false);
  const [exitMode, setExitMode] = useState<"anonymize" | "delete" | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function handleExport() {
    if (exporting) return;
    setExporting(true);
    setNotice(null);
    try {
      const response = await fetch("/api/me/export", { cache: "no-store" });
      if (!response.ok) throw new Error("导出失败");
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `个人数据_${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    } catch (reason) {
      setNotice(reason instanceof Error ? reason.message : "导出失败");
    } finally {
      setExporting(false);
    }
  }

  async function handleExit() {
    if (!exitMode || exiting) return;
    setExiting(true);
    setNotice(null);
    try {
      const response = await fetch("/api/me/exit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: exitMode }),
      });
      if (!response.ok) {
        const payload = (await response.json().catch(() => ({}))) as { error?: string; message?: string };
        throw new Error(payload.message ?? payload.error ?? "退出失败");
      }
      setNotice(exitMode === "anonymize" ? "你的贡献已保留但匿名化，感谢参与。" : "PII 已删除，感谢参与。");
      setTimeout(() => {
        window.location.href = "/";
      }, 1500);
    } catch (reason) {
      setNotice(reason instanceof Error ? reason.message : "退出失败");
    } finally {
      setExiting(false);
    }
  }

  if (!sessionUserId) return null;

  return (
    <section
      data-testid="data-rights"
      className="rounded-3xl border border-stone-200 bg-white/85 p-4 shadow-sm md:p-5"
    >
      <div className="flex items-center justify-between">
        <div>
          <h3 className="text-sm font-semibold text-stone-900">我的数据 · 权利</h3>
          <p className="text-[11px] leading-4 text-stone-500">
            一键导出你的全部互动记录与承诺项。搬离社区时可以选择保留贡献但匿名化，或完整删除 PII。
          </p>
        </div>
      </div>

      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          data-testid="export-my-data"
          disabled={exporting}
          onClick={() => void handleExport()}
          className="rounded-full bg-teal-500 px-3 py-1.5 text-[11px] font-medium text-white transition hover:bg-teal-600 disabled:bg-stone-300"
        >
          {exporting ? "正在打包…" : "导出 JSON"}
        </button>
        <Link
          href={`/api/me/export?print=1`}
          target="_blank"
          className="rounded-full border border-stone-200 bg-white px-3 py-1.5 text-[11px] text-stone-600 hover:bg-stone-50"
        >
          打印视图
        </Link>
      </div>

      <div className="mt-3 rounded-xl border border-rose-100 bg-rose-50/60 p-2.5">
        <p className="text-[11px] font-medium text-rose-800">搬离 / 退出社区</p>
        <p className="mt-0.5 text-[10px] leading-4 text-rose-700/80">
          退出后你将无法登录本小区议见厅。两种模式都会写入审计日志，可追溯但不可撤回。
        </p>
        <div className="mt-2 flex flex-wrap gap-1.5">
          <button
            type="button"
            data-testid="exit-anonymize"
            onClick={() => setExitMode("anonymize")}
            disabled={exiting}
            className={`rounded-full px-2.5 py-1 text-[10px] transition ${
              exitMode === "anonymize"
                ? "bg-rose-600 text-white"
                : "bg-white text-rose-700 ring-1 ring-rose-200 hover:bg-rose-50"
            }`}
          >
            保留贡献 · 匿名化
          </button>
          <button
            type="button"
            data-testid="exit-delete"
            onClick={() => setExitMode("delete")}
            disabled={exiting}
            className={`rounded-full px-2.5 py-1 text-[10px] transition ${
              exitMode === "delete"
                ? "bg-rose-800 text-white"
                : "bg-white text-rose-700 ring-1 ring-rose-200 hover:bg-rose-50"
            }`}
          >
            完整删除 PII
          </button>
          {exitMode && (
            <button
              type="button"
              data-testid="exit-confirm"
              disabled={exiting}
              onClick={() => void handleExit()}
              className="rounded-full bg-rose-700 px-2.5 py-1 text-[10px] font-medium text-white hover:bg-rose-800 disabled:bg-stone-300"
            >
              {exiting ? "处理中…" : "确认退出"}
            </button>
          )}
        </div>
      </div>

      {notice && (
        <p className="mt-2 rounded-xl bg-amber-50 px-3 py-1.5 text-[11px] text-amber-900">{notice}</p>
      )}
    </section>
  );
}
