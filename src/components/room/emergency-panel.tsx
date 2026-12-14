"use client";

import { useCallback, useEffect, useState } from "react";

interface EmergencyState {
  declared: boolean;
  title: string | null;
  reason: string | null;
  is_member: boolean;
  agrees: number;
  reviews: number;
  owner_count: number;
  required: number;
  ratio: number;
  review_blocked: boolean;
  archived: boolean;
  archived_at: string | null;
  my_action: "agree" | "review" | null;
  can_agree: boolean;
  voting_role: "owner" | "tenant" | "family";
}

/** 紧急直通车决断面板：两键表态，30% 业主同意后自动归档；AI 不替你按任何一个键 */
export function EmergencyPanel({ issueId }: { issueId: string }) {
  const [state, setState] = useState<EmergencyState | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const response = await fetch(`/api/issues/${issueId}/emergency`, { cache: "no-store" });
      if (!response.ok) return;
      setState((await response.json()) as EmergencyState);
    } catch {
      // 离线时保持上一次状态
    }
  }, [issueId]);

  useEffect(() => {
    void load();
    const timer = window.setInterval(() => void load(), 8000);
    return () => window.clearInterval(timer);
  }, [load]);

  async function respond(action: "agree" | "review") {
    setBusy(true);
    setNotice(null);
    try {
      const response = await fetch(`/api/issues/${issueId}/emergency`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const payload = (await response.json()) as EmergencyState & { message?: string; error?: string };
      if (!response.ok) throw new Error(payload.message ?? payload.error ?? "操作失败");
      setState(payload);
      setNotice(payload.message ?? null);
    } catch (reason) {
      setNotice(reason instanceof Error ? reason.message : "操作失败");
    } finally {
      setBusy(false);
    }
  }

  if (!state?.declared) return null;
  const percent = Math.min(100, Math.round((state.agrees / Math.max(1, state.owner_count)) * 100));

  return (
    <section
      data-testid="emergency-panel"
      className="mb-4 overflow-hidden rounded-2xl border-2 border-rose-500 bg-gradient-to-br from-rose-50 via-white to-rose-50 shadow-sm"
    >
      <div className="flex items-center gap-2 bg-rose-600 px-3 py-2 text-white">
        <span className="text-sm">🚨</span>
        <p className="text-xs font-semibold tracking-wider">紧急直通车 · 先处置，后补流程</p>
        {state.archived && (
          <span className="ml-auto rounded-full bg-white/20 px-2 py-0.5 text-[10px]">应急预案已归档</span>
        )}
      </div>
      <div className="p-3">
        <p className="text-sm font-semibold leading-6 text-rose-950">{state.title}</p>
        <p className="mt-1 text-[11px] leading-5 text-rose-900/70">{state.reason}</p>

        <div className="mt-2">
          <div className="flex items-center justify-between text-[10px] text-rose-900/70">
            <span>
              业主同意 {state.agrees}/{state.owner_count} · 需 {state.required} 人（30%）
            </span>
            <span className={state.review_blocked ? "text-rose-700" : ""}>
              复核请求 {state.reviews} 人
            </span>
          </div>
          <div className="mt-1 h-2 overflow-hidden rounded-full bg-rose-100">
            <span className="block h-full bg-rose-500" style={{ width: `${percent}%` }} />
          </div>
        </div>

        {state.archived ? (
          <p className="mt-2 rounded-xl bg-emerald-50 px-3 py-2 text-[11px] leading-5 text-emerald-800">
            已达 30% 业主同意，应急预案已自动归档。居委会可先处置，事后在这里补齐流程与票据。
          </p>
        ) : state.review_blocked ? (
          <p className="mt-2 rounded-xl bg-amber-50 px-3 py-2 text-[11px] leading-5 text-amber-900">
            已有超过 30% 业主要求复核，系统不会自动归档。请主持人召开复核说明会。
          </p>
        ) : (
          <div className="mt-2 grid grid-cols-2 gap-2">
            <button
              type="button"
              data-testid="emergency-agree"
              disabled={busy || !state.can_agree}
              onClick={() => void respond("agree")}
              className="rounded-xl bg-rose-600 px-3 py-2.5 text-sm font-medium text-white disabled:opacity-50"
            >
              紧急同意
            </button>
            <button
              type="button"
              data-testid="emergency-review"
              disabled={busy}
              onClick={() => void respond("review")}
              className="rounded-xl border border-rose-300 bg-white px-3 py-2.5 text-sm font-medium text-rose-700 disabled:opacity-50"
            >
              要求复核
            </button>
          </div>
        )}

        {!state.can_agree && !state.archived && (
          <p className="mt-2 text-[10px] leading-4 text-rose-900/60">
            你是租户：可以选择【要求复核】表达关切；【紧急同意】属于业主表决，按现行规则不计入。
          </p>
        )}
        {state.my_action && (
          <p className="mt-1 text-[10px] text-rose-900/60">
            你已选择：{state.my_action === "agree" ? "紧急同意" : "要求复核"}（可随时改选）
          </p>
        )}
        {notice && <p className="mt-1 text-[11px] text-rose-800">{notice}</p>}
      </div>
    </section>
  );
}
