"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";

/** 登录后只出现一次的两句话公约；未登录和访客预览不打扰。 */
export function PrivacyConsent() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void fetch("/api/privacy")
      .then(async (response) => {
        if (!response.ok) return null;
        return (await response.json()) as { consented?: boolean };
      })
      .then((payload) => {
        if (active && payload) setOpen(!payload.consented);
      })
      .catch(() => null);
    return () => {
      active = false;
    };
  }, [pathname]);

  async function accept() {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch("/api/privacy", { method: "POST" });
      if (!response.ok) throw new Error("确认失败，请检查网络后重试。");
      setOpen(false);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "确认失败，请重试。");
    } finally {
      setBusy(false);
    }
  }

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/45 p-4 backdrop-blur-sm">
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="privacy-consent-title"
        data-testid="privacy-consent"
        className="w-full max-w-sm rounded-3xl border border-orange-100 bg-[#fffbf5] p-6 shadow-2xl"
      >
        <h2 id="privacy-consent-title" className="text-lg font-semibold">
          《社区议事隐私与文明公约》
        </h2>
        <ol className="mt-4 list-decimal space-y-2 pl-5 text-sm leading-6 text-stone-700">
          <li>您的发言将公开给本议题成员。</li>
          <li>请文明发言，遵守社区秩序。</li>
        </ol>
        <button
          type="button"
          data-testid="accept-privacy"
          onClick={() => void accept()}
          disabled={busy}
          className="mt-5 w-full rounded-xl bg-teal-700 px-4 py-3 text-sm font-medium text-white disabled:opacity-50"
        >
          {busy ? "正在确认…" : "我已阅读并同意"}
        </button>
        {error && <p className="mt-3 text-xs text-rose-700">{error}</p>}
      </section>
    </div>
  );
}
