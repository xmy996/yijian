"use client";

import { useCallback, useEffect, useState } from "react";
import {
  statusLabel,
  type RedemptionRecord,
  type RewardItem,
} from "@/lib/points-mall";

interface PointsState {
  rewards: Array<RewardItem & { remaining_stock: number }>;
  all_redemptions: RedemptionRecord[];
  balance: number;
  points_total: number;
}

const EMPTY_FORM = { title: "", cost: "100", stock: "20", description: "" };

/** 治理台 · 积分商城配置：上架微心愿、核销兑换码、取消未领取的兑换。 */
export function PointsMallPanel() {
  const [state, setState] = useState<PointsState | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [verifyResult, setVerifyResult] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const response = await fetch("/api/points", { cache: "no-store" });
      const payload = (await response.json()) as PointsState & { error?: string; message?: string };
      if (!response.ok) throw new Error(payload.message ?? payload.error ?? "加载失败");
      setState(payload);
    } catch (reason) {
      setNotice(reason instanceof Error ? reason.message : "加载失败");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function submitCreate() {
    if (busy) return;
    setBusy(true);
    setNotice(null);
    try {
      const response = await fetch("/api/points", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "create_reward",
          title: form.title,
          cost: Number(form.cost),
          stock: Number(form.stock),
          description: form.description,
        }),
      });
      const payload = (await response.json()) as { error?: string; message?: string };
      if (!response.ok) throw new Error(payload.message ?? payload.error ?? "上架失败");
      setForm(EMPTY_FORM);
      setNotice("奖品已上架，居民端「积分兑换」立即可见。");
      await load();
    } catch (reason) {
      setNotice(reason instanceof Error ? reason.message : "上架失败");
    } finally {
      setBusy(false);
    }
  }

  async function toggleReward(reward: RewardItem & { remaining_stock: number }) {
    if (busy) return;
    setBusy(true);
    setNotice(null);
    try {
      const response = await fetch("/api/points", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "toggle_reward", reward_id: reward.id, active: !reward.active }),
      });
      const payload = (await response.json()) as { error?: string; message?: string };
      if (!response.ok) throw new Error(payload.message ?? payload.error ?? "操作失败");
      await load();
    } catch (reason) {
      setNotice(reason instanceof Error ? reason.message : "操作失败");
    } finally {
      setBusy(false);
    }
  }

  async function verifyCode() {
    if (busy || !code.trim()) return;
    setBusy(true);
    setVerifyResult(null);
    try {
      const response = await fetch("/api/points", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "verify", code: code.trim() }),
      });
      const payload = (await response.json()) as {
        redemption?: RedemptionRecord;
        error?: string;
        message?: string;
      };
      if (!response.ok || !payload.redemption) {
        throw new Error(payload.message ?? payload.error ?? "核销失败");
      }
      setVerifyResult(`✓ 已核销：${payload.redemption.user_name} · ${payload.redemption.reward_title}`);
      setCode("");
      await load();
    } catch (reason) {
      setVerifyResult(reason instanceof Error ? reason.message : "核销失败");
    } finally {
      setBusy(false);
    }
  }

  async function cancelRedemption(redemption: RedemptionRecord) {
    if (busy) return;
    setBusy(true);
    setNotice(null);
    try {
      const response = await fetch("/api/points", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "cancel_redemption", redemption_id: redemption.id }),
      });
      const payload = (await response.json()) as { error?: string; message?: string };
      if (!response.ok) throw new Error(payload.message ?? payload.error ?? "取消失败");
      setNotice(`已取消兑换，${redemption.cost} 积分已退回居民账户。`);
      await load();
    } catch (reason) {
      setNotice(reason instanceof Error ? reason.message : "取消失败");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section data-testid="points-mall-panel" className="mt-4 space-y-4">
      <div className="rounded-2xl border border-orange-100 bg-white/95 p-4 shadow-sm">
        <h2 className="text-sm font-medium text-stone-900">上架一个微心愿</h2>
        <p className="mt-1 text-[11px] leading-5 text-stone-500">
          奖品和积分由本小区居委会自行配置。居民兑换后生成核销码，工作人员在本页核销即可。
        </p>
        <div className="mt-3 grid gap-2 sm:grid-cols-2">
          <input
            data-testid="reward-title"
            value={form.title}
            onChange={(event) => setForm((prev) => ({ ...prev, title: event.target.value.slice(0, 40) }))}
            placeholder="奖品名称，例如：一桶洗洁精"
            className="rounded-xl border border-stone-200 px-3 py-2 text-sm outline-none focus:border-orange-400"
          />
          <div className="grid grid-cols-2 gap-2">
            <input
              data-testid="reward-cost"
              inputMode="numeric"
              value={form.cost}
              onChange={(event) => setForm((prev) => ({ ...prev, cost: event.target.value.replace(/[^\d]/g, "") }))}
              placeholder="所需积分"
              className="rounded-xl border border-stone-200 px-3 py-2 text-sm outline-none focus:border-orange-400"
            />
            <input
              data-testid="reward-stock"
              inputMode="numeric"
              value={form.stock}
              onChange={(event) => setForm((prev) => ({ ...prev, stock: event.target.value.replace(/[^\d]/g, "") }))}
              placeholder="库存"
              className="rounded-xl border border-stone-200 px-3 py-2 text-sm outline-none focus:border-orange-400"
            />
          </div>
          <input
            value={form.description}
            onChange={(event) =>
              setForm((prev) => ({ ...prev, description: event.target.value.slice(0, 120) }))
            }
            placeholder="一句话说明，例如：居委会办公室自取"
            className="rounded-xl border border-stone-200 px-3 py-2 text-sm outline-none focus:border-orange-400 sm:col-span-2"
          />
        </div>
        <button
          type="button"
          data-testid="reward-create"
          onClick={() => void submitCreate()}
          disabled={busy || !form.title.trim()}
          className="mt-3 rounded-full bg-[#FF7A45] px-4 py-2 text-xs font-medium text-white disabled:bg-stone-300"
        >
          {busy ? "处理中…" : "上架奖品"}
        </button>
      </div>

      <div className="rounded-2xl border border-teal-200 bg-teal-50/50 p-4">
        <h2 className="text-sm font-medium text-teal-900">核销兑换码</h2>
        <div className="mt-2 flex flex-col gap-2 sm:flex-row">
          <input
            data-testid="reward-verify-input"
            value={code}
            onChange={(event) => setCode(event.target.value.toUpperCase().slice(0, 10))}
            placeholder="输入居民出示的核销码，例如 YJ3F9A2C"
            className="min-w-0 flex-1 rounded-xl border border-teal-200 bg-white px-3 py-2 font-mono text-sm outline-none focus:border-teal-500"
          />
          <button
            type="button"
            data-testid="reward-verify"
            onClick={() => void verifyCode()}
            disabled={busy || !code.trim()}
            className="rounded-xl bg-teal-800 px-4 py-2 text-xs font-medium text-white disabled:bg-stone-300"
          >
            核销
          </button>
        </div>
        {verifyResult && <p className="mt-2 text-[11px] text-teal-900">{verifyResult}</p>}
      </div>

      {notice && (
        <p className="rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-900">{notice}</p>
      )}

      {loading ? (
        <p className="text-xs text-stone-400">正在读取积分商城……</p>
      ) : (
        <>
          <div className="rounded-2xl border border-stone-200 bg-white p-4">
            <h2 className="text-sm font-medium text-stone-900">已上架奖品（{state?.rewards.length ?? 0}）</h2>
            {(state?.rewards.length ?? 0) === 0 ? (
              <p className="mt-2 text-xs text-stone-500">还没有奖品，先上架一个试试。</p>
            ) : (
              <ul className="mt-2 space-y-2">
                {state?.rewards.map((reward) => (
                  <li
                    key={reward.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-stone-100 px-3 py-2"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-xs font-medium text-stone-800">
                        {reward.title}
                        <span className="ml-2 font-normal text-orange-700">{reward.cost} 分</span>
                      </p>
                      <p className="text-[10px] text-black/40">
                        剩余 {reward.remaining_stock} / {reward.stock} 份
                        {reward.description ? ` · ${reward.description}` : ""}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void toggleReward(reward)}
                      className="shrink-0 rounded-full border border-stone-200 px-3 py-1 text-[11px] text-stone-600 hover:border-stone-400"
                    >
                      {reward.active ? "下架" : "重新上架"}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="rounded-2xl border border-stone-200 bg-white p-4">
            <h2 className="text-sm font-medium text-stone-900">兑换记录</h2>
            {(state?.all_redemptions.length ?? 0) === 0 ? (
              <p className="mt-2 text-xs text-stone-500">还没有居民兑换。</p>
            ) : (
              <ul className="mt-2 space-y-2">
                {state?.all_redemptions.map((record) => (
                  <li
                    key={record.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-stone-100 px-3 py-2"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-xs text-stone-800">
                        {record.user_name} · {record.reward_title}
                        <span className="ml-2 font-mono text-[10px] text-teal-800">{record.code}</span>
                      </p>
                      <p className="text-[10px] text-black/40">
                        {new Date(record.created_at).toLocaleString("zh-CN")} · {record.cost} 分 ·{" "}
                        {statusLabel(record.status)}
                      </p>
                    </div>
                    {record.status === "pending" && (
                      <button
                        type="button"
                        onClick={() => void cancelRedemption(record)}
                        className="shrink-0 rounded-full border border-rose-200 px-3 py-1 text-[11px] text-rose-700"
                      >
                        取消并退分
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </>
      )}
    </section>
  );
}
