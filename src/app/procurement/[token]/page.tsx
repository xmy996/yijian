"use client";

import { useEffect, useState } from "react";

interface RequestInfo {
  id: string;
  title: string;
  scope: string;
  budget: number;
  deadline: string | null;
}

/** 供应商免注册填报页：只看到需求说明书，不接触任何居民数据 */
export default function ProcurementQuotePage({ params }: { params: Promise<{ token: string }> }) {
  const [token, setToken] = useState<string>("");
  const [info, setInfo] = useState<RequestInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [vendorName, setVendorName] = useState("");
  const [contact, setContact] = useState("");
  const [amount, setAmount] = useState("");
  const [duration, setDuration] = useState("");
  const [qualifications, setQualifications] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);

  useEffect(() => {
    void params.then((value) => setToken(value.token));
  }, [params]);

  useEffect(() => {
    if (!token) return;
    fetch(`/api/procurement/${token}`, { cache: "no-store" })
      .then(async (response) => {
        const payload = (await response.json()) as { request?: RequestInfo; message?: string };
        if (!response.ok || !payload.request) throw new Error(payload.message ?? "链接无效或已过期");
        setInfo(payload.request);
      })
      .catch((reason: unknown) => setError(reason instanceof Error ? reason.message : "链接无效或已过期"));
  }, [token]);

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(`/api/procurement/${token}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          vendor_name: vendorName,
          contact,
          amount: Number(amount),
          duration_days: Number(duration),
          qualifications,
          note,
        }),
      });
      const payload = (await response.json()) as { message?: string; error?: string };
      if (!response.ok) throw new Error(payload.message ?? payload.error ?? "提交失败");
      setDone("报价已提交，并会同步到居民可见的报价对比卡。");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "提交失败");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto min-h-screen max-w-lg bg-stone-50 px-4 py-8">
      <h1 className="text-lg font-semibold text-stone-800">议见 · 阳光采买报价</h1>
      <p className="mt-1 text-[11px] leading-5 text-stone-500">
        这是社区发布的公共维修需求。无需注册，填写报价与工期即可；报价会公开出现在议见厅，供居民查看。
      </p>

      {error && <p className="mt-4 rounded-xl bg-rose-50 px-3 py-2 text-xs text-rose-700">{error}</p>}
      {info && (
        <section className="mt-4 rounded-2xl border border-teal-200 bg-white p-4">
          <p className="text-sm font-semibold text-teal-950">{info.title}</p>
          <p className="mt-1 text-[11px] leading-5 text-stone-600">{info.scope}</p>
          <p className="mt-1 font-mono text-[10px] text-stone-500">
            预算上限 ¥{info.budget.toLocaleString("zh-CN")}
            {info.deadline ? ` · 截止 ${new Date(info.deadline).toLocaleString("zh-CN")}` : ""}
          </p>
        </section>
      )}

      {done ? (
        <p className="mt-4 rounded-xl bg-emerald-50 px-3 py-2 text-xs text-emerald-700">{done}</p>
      ) : (
        info && (
          <section className="mt-4 space-y-2 rounded-2xl bg-white p-4">
            <input
              value={vendorName}
              onChange={(event) => setVendorName(event.target.value)}
              placeholder="供应商 / 物业名称（必填）"
              className="w-full rounded-lg border border-stone-200 px-3 py-2 text-xs outline-none focus:border-teal-400"
            />
            <input
              value={contact}
              onChange={(event) => setContact(event.target.value)}
              placeholder="联系人 / 电话（仅主持人可见）"
              className="w-full rounded-lg border border-stone-200 px-3 py-2 text-xs outline-none focus:border-teal-400"
            />
            <div className="grid grid-cols-2 gap-2">
              <input
                type="number"
                value={amount}
                onChange={(event) => setAmount(event.target.value)}
                placeholder="总报价（元）"
                className="rounded-lg border border-stone-200 px-3 py-2 text-xs outline-none focus:border-teal-400"
              />
              <input
                type="number"
                value={duration}
                onChange={(event) => setDuration(event.target.value)}
                placeholder="施工周期（天）"
                className="rounded-lg border border-stone-200 px-3 py-2 text-xs outline-none focus:border-teal-400"
              />
            </div>
            <input
              value={qualifications}
              onChange={(event) => setQualifications(event.target.value)}
              placeholder="资质说明，例如：建筑装修二级 / 高空作业证"
              className="w-full rounded-lg border border-stone-200 px-3 py-2 text-xs outline-none focus:border-teal-400"
            />
            <textarea
              value={note}
              onChange={(event) => setNote(event.target.value)}
              rows={3}
              placeholder="补充说明（选填）：材料品牌、质保期、付款方式"
              className="w-full resize-none rounded-lg border border-stone-200 px-3 py-2 text-xs outline-none focus:border-teal-400"
            />
            <button
              type="button"
              disabled={busy}
              onClick={() => void submit()}
              className="w-full rounded-full bg-teal-700 px-4 py-2.5 text-sm font-medium text-white disabled:opacity-50"
            >
              {busy ? "提交中…" : "提交报价"}
            </button>
            <p className="text-[10px] leading-4 text-stone-400">
              提交即表示同意报价与资质在社区内公示；联系人仅主持人可见，不展示给居民。
            </p>
          </section>
        )
      )}
    </main>
  );
}
