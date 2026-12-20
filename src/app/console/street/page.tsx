"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

interface Grant {
  token: string;
  created_at: string;
  expires_at: string;
  note: string;
  active: boolean;
}

export default function StreetAccessPage() {
  const [grants, setGrants] = useState<Grant[]>([]);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [origin, setOrigin] = useState("");

  const load = useCallback(async () => {
    try {
      const response = await fetch("/api/console/street-access", { cache: "no-store" });
      const data = (await response.json()) as { grants?: Grant[]; error?: string; message?: string };
      if (!response.ok) throw new Error(data.message ?? data.error ?? "读取失败");
      setGrants(data.grants ?? []);
      setError(null);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "读取失败");
    }
  }, []);

  useEffect(() => {
    setOrigin(window.location.origin);
    void load();
  }, [load]);

  async function createGrant() {
    setBusy(true);
    setMessage(null);
    try {
      const response = await fetch("/api/console/street-access", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ note }),
      });
      const data = (await response.json()) as { grant?: Grant; error?: string; message?: string };
      if (!response.ok || !data.grant) throw new Error(data.message ?? data.error ?? "生成失败");
      setMessage("只读链接已生成（默认 72 小时有效），仅可查看与备案，不能发言或投票。");
      setNote("");
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "生成失败");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto max-w-3xl px-4 py-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-stone-900">🏛️ 街道办只读入口</h1>
          <p className="mt-1 text-xs text-stone-500">
            向上透明、不干预自治：上级可查看宏观治理数据、红线预警、紧急直通车归档与合规摘要，并对「先处置后补流程」做线上备案确认。
          </p>
        </div>
        <Link href="/console/admin" className="text-xs text-stone-500 hover:text-orange-700">
          ← 返回治理台
        </Link>
      </div>

      <section className="mt-5 rounded-2xl border border-stone-200 bg-white p-4 shadow-sm">
        <h2 className="text-sm font-semibold text-stone-900">生成临时只读链接</h2>
        <input
          value={note}
          onChange={(event) => setNote(event.target.value)}
          placeholder="备注给谁看，如「街道办城建科 · 年度检查」"
          className="mt-2 w-full rounded-xl border border-stone-200 px-3 py-2 text-sm outline-none focus:border-orange-300"
        />
        <button
          type="button"
          disabled={busy}
          onClick={() => void createGrant()}
          className="mt-3 rounded-xl bg-stone-900 px-4 py-2 text-xs text-white disabled:opacity-50"
        >
          {busy ? "生成中…" : "生成 72 小时只读链接"}
        </button>
        {message && <p className="mt-2 rounded-xl bg-emerald-50 p-2 text-xs text-emerald-700">{message}</p>}
        {error && <p className="mt-2 rounded-xl bg-rose-50 p-2 text-xs text-rose-700">{error}</p>}
      </section>

      <section className="mt-4 rounded-2xl border border-stone-200 bg-white p-4 shadow-sm">
        <h2 className="text-sm font-semibold text-stone-900">最近生成的链接</h2>
        {grants.length === 0 ? (
          <p className="mt-3 text-xs text-stone-400">还没有生成过只读链接。</p>
        ) : (
          <ul className="mt-3 space-y-2">
            {grants.map((grant) => {
              const url = `${origin}/street/${grant.token}`;
              return (
                <li key={grant.token} className="rounded-xl border border-stone-100 bg-stone-50/70 p-3 text-xs">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={
                        grant.active
                          ? "rounded-full bg-emerald-50 px-2 py-0.5 text-emerald-700"
                          : "rounded-full bg-stone-200 px-2 py-0.5 text-stone-500"
                      }
                    >
                      {grant.active ? "有效" : "已过期"}
                    </span>
                    <span className="text-stone-600">{grant.note || "未填写备注"}</span>
                    <span className="ml-auto text-stone-400">{new Date(grant.expires_at).toLocaleString("zh-CN")} 到期</span>
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <code className="break-all rounded-lg bg-white px-2 py-1 text-[11px] text-stone-600">{url}</code>
                    <button
                      type="button"
                      onClick={() => void navigator.clipboard.writeText(url)}
                      className="rounded-lg border border-stone-200 bg-white px-2 py-1 text-[11px] text-stone-600"
                    >
                      复制
                    </button>
                    <a href={url} target="_blank" rel="noreferrer" className="text-[11px] text-orange-700 hover:underline">
                      打开只读视图
                    </a>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </main>
  );
}
