"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

interface Precedent {
  id: string;
  title: string;
  scenario: string;
  stuck_points: string[];
  compromise: string[];
  procedure: string[];
  trigger: "consensus" | "resume" | "redline";
  source_issue_id: string;
  source_issue_title: string;
  status: "pending" | "verified";
  created_at: string;
  verified_at: string | null;
}

const TRIGGER_LABEL: Record<Precedent["trigger"], string> = {
  consensus: "共识结案",
  resume: "休会复会谈拢",
  redline: "红线拦截",
};

export default function PrecedentsPage() {
  const [items, setItems] = useState<Precedent[]>([]);
  const [pending, setPending] = useState(0);
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<"all" | "pending" | "verified">("all");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ q: query, status });
      const response = await fetch(`/api/console/precedents?${params.toString()}`, { cache: "no-store" });
      const data = (await response.json()) as {
        precedents?: Precedent[];
        pending_count?: number;
        error?: string;
        message?: string;
      };
      if (!response.ok) throw new Error(data.message ?? data.error ?? "判例库加载失败");
      setItems(data.precedents ?? []);
      setPending(data.pending_count ?? 0);
      setError(null);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "判例库加载失败");
    } finally {
      setLoading(false);
    }
  }, [query, status]);

  useEffect(() => {
    void load();
  }, [load]);

  async function verify(id: string) {
    setBusy(id);
    try {
      const response = await fetch(`/api/console/precedents/${id}/verify`, { method: "POST" });
      const data = (await response.json()) as { error?: string; message?: string };
      if (!response.ok) throw new Error(data.message ?? data.error ?? "核实失败");
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "核实失败");
    } finally {
      setBusy(null);
    }
  }

  return (
    <main className="mx-auto max-w-4xl px-4 py-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-stone-900">⚖️ 社区治理判例库</h1>
          <p className="mt-1 text-xs text-stone-500">
            共识结案、暂停复会谈拢、红线拦截都会自动沉淀为判例；居委会核实后才算正式判例，小议才会在梳理分歧阶段引用。
          </p>
        </div>
        <Link href="/console/admin" className="text-xs text-stone-500 hover:text-orange-700">
          ← 返回治理台
        </Link>
      </div>

      <div className="mt-5 flex flex-wrap items-center gap-2">
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="搜索场景、卡点或妥协条件，如「分摊」「外墙」"
          className="min-w-[240px] flex-1 rounded-xl border border-stone-200 px-3 py-2 text-sm outline-none focus:border-orange-300"
        />
        {(["all", "pending", "verified"] as const).map((value) => (
          <button
            key={value}
            type="button"
            onClick={() => setStatus(value)}
            className={
              status === value
                ? "rounded-xl bg-stone-900 px-3 py-1.5 text-xs text-white"
                : "rounded-xl border border-stone-200 px-3 py-1.5 text-xs text-stone-600"
            }
          >
            {value === "all" ? "全部" : value === "pending" ? `待核实 ${pending}` : "已核实"}
          </button>
        ))}
      </div>

      {error && <p className="mt-4 rounded-xl bg-rose-50 p-3 text-xs text-rose-700">{error}</p>}
      {loading ? (
        <p className="mt-6 text-sm text-stone-400">正在读取本小区判例…</p>
      ) : items.length === 0 ? (
        <p className="mt-6 rounded-2xl bg-stone-50 p-4 text-sm text-stone-500">
          还没有匹配的判例。等下一个议题谈拢或触发红线拦截，系统会自动沉淀。
        </p>
      ) : (
        <ul className="mt-5 space-y-3">
          {items.map((item) => (
            <li key={item.id} className="rounded-2xl border border-stone-200 bg-white p-4 shadow-sm">
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-full bg-stone-100 px-2 py-0.5 text-[11px] text-stone-700">
                  {TRIGGER_LABEL[item.trigger]}
                </span>
                <span
                  className={
                    item.status === "verified"
                      ? "rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] text-emerald-700"
                      : "rounded-full bg-amber-50 px-2 py-0.5 text-[11px] text-amber-700"
                  }
                >
                  {item.status === "verified" ? "居委会已核实" : "待核实 · 仅作参考"}
                </span>
                <span className="ml-auto text-[11px] text-stone-400">
                  {new Date(item.created_at).toLocaleDateString("zh-CN")}
                </span>
              </div>
              <p className="mt-2 text-sm font-medium text-stone-900">{item.title}</p>
              <p className="mt-1 text-xs leading-relaxed text-stone-600">适用场景：{item.scenario}</p>
              <p className="mt-1 text-xs text-stone-600">当时卡点：{item.stuck_points.join("；") || "无记录"}</p>
              <p className="mt-1 text-xs text-stone-600">妥协条件：{item.compromise.join("；") || "无记录"}</p>
              <p className="mt-1 text-xs text-stone-600">程序要求：{item.procedure.join("；") || "无记录"}</p>
              <div className="mt-3 flex flex-wrap items-center gap-2 text-[11px] text-stone-500">
                <span>来源议题：{item.source_issue_title}</span>
                <Link
                  href={`/console/issue/${item.source_issue_id}`}
                  className="text-orange-700 hover:underline"
                >
                  查看原议题
                </Link>
                {item.status === "pending" && (
                  <button
                    type="button"
                    disabled={busy === item.id}
                    onClick={() => void verify(item.id)}
                    className="ml-auto rounded-xl bg-stone-900 px-3 py-1.5 text-[11px] text-white disabled:opacity-50"
                  >
                    {busy === item.id ? "核实中…" : "核实为正式判例"}
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
