"use client";

import { useCallback, useEffect, useState } from "react";
import { formatCost, statusLabel, type RedemptionRecord, type RewardItem } from "@/lib/points-mall";

interface PointsPayload {
  balance: number;
  points_total: number;
  rewards: Array<RewardItem & { remaining_stock: number }>;
  my_redemptions: RedemptionRecord[];
  display_name: string;
}

function formatRecordTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return `${date.getMonth() + 1}月${date.getDate()}日 ${String(date.getHours()).padStart(2, "0")}:${String(
    date.getMinutes()
  ).padStart(2, "0")}`;
}

/**
 * 第六十七阶段：完整积分商城面板（我的页弹窗与议小伴能力层共用同一个组件）。
 * 余额、奖品、库存、兑换记录全部真实读取 GET /api/points，不编造任何数字。
 */
export function PointsMallPanel({ onClose }: { onClose?: () => void }) {
  const [data, setData] = useState<PointsPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [lastCode, setLastCode] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const response = await fetch("/api/points", { cache: "no-store" });
      const payload = (await response.json()) as PointsPayload & { message?: string; error?: string };
      if (!response.ok) throw new Error(payload.message ?? payload.error ?? "积分加载失败");
      setData(payload);
      setError(null);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "积分加载失败");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function redeem(reward: RewardItem & { remaining_stock: number }) {
    if (busyId) return;
    setBusyId(reward.id);
    setNotice(null);
    setError(null);
    try {
      const response = await fetch("/api/points", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "redeem", reward_id: reward.id }),
      });
      const payload = (await response.json()) as {
        redemption?: { code?: string; reward_title?: string };
        balance?: number;
        message?: string;
        error?: string;
      };
      if (!response.ok) throw new Error(payload.message ?? payload.error ?? "兑换失败");
      setLastCode(payload.redemption?.code ?? null);
      setNotice(`兑换成功：${payload.redemption?.reward_title ?? reward.title}，核销码 ${payload.redemption?.code ?? "已生成"}`);
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "兑换失败");
    } finally {
      setBusyId(null);
    }
  }

  const balance = data?.balance ?? 0;
  const rewards = (data?.rewards ?? []).filter((reward) => reward.active);
  const records = data?.my_redemptions ?? [];

  return (
    <section
      data-testid="points-mall-panel"
      className="flex max-h-[82vh] min-h-0 flex-col overflow-hidden rounded-3xl border border-orange-100 bg-white shadow-2xl"
    >
      <header className="flex shrink-0 items-start justify-between gap-2 border-b border-orange-100 bg-orange-50/60 px-4 py-3">
        <div className="min-w-0">
          <p className="text-[10px] tracking-wide text-orange-700">我的贡献与权利 · 真实积分</p>
          <h2 className="mt-0.5 text-base font-semibold text-stone-900">积分商城</h2>
          {data && (
            <p className="mt-0.5 text-lg font-black tabular-nums text-orange-700" data-testid="points-mall-balance">
              {balance} <span className="text-xs font-medium text-stone-400">可用积分</span>
              <span className="ml-2 text-[10px] font-normal text-stone-400">累计贡献 {data.points_total} 分</span>
            </p>
          )}
        </div>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            data-testid="points-mall-close"
            aria-label="关闭积分商城"
            className="shrink-0 rounded-full border border-orange-200 bg-white px-2.5 py-1 text-xs text-stone-500 hover:bg-orange-50"
          >
            关闭 ×
          </button>
        )}
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
        {loading && <p className="text-xs text-stone-400">正在读取积分余额与奖品…</p>}
        {error && (
          <p className="mb-2 rounded-xl bg-rose-50 px-3 py-2 text-[11px] text-rose-700" data-testid="points-mall-error">
            {error}
          </p>
        )}
        {notice && (
          <div
            data-testid="points-mall-notice"
            className="mb-3 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-[11px] leading-5 text-emerald-900"
          >
            <p>{notice}</p>
            {lastCode && (
              <p className="mt-1 font-mono text-base font-bold tracking-[0.2em] text-emerald-800" data-testid="points-mall-code">
                核销码：{lastCode}
              </p>
            )}
            <p className="mt-0.5 text-[10px] text-emerald-800/70">到居委会 / 物业出示核销码，核销后积分正式扣除；待核销期间也可在我的兑换记录里查看。</p>
          </div>
        )}

        <section className="mt-1">
          <h3 className="text-xs font-semibold text-stone-700">可兑换奖品</h3>
          {!loading && rewards.length === 0 && (
            <p className="mt-2 rounded-xl bg-stone-50 px-3 py-3 text-xs text-stone-400">
              居委会还没有上架可兑换的奖品，等后台配置后会在这里实时出现。
            </p>
          )}
          <ul className="mt-2 space-y-2">
            {rewards.map((reward) => {
              const outOfStock = reward.remaining_stock <= 0;
              const insufficient = balance < reward.cost;
              const disabled = outOfStock || insufficient || busyId === reward.id;
              return (
                <li
                  key={reward.id}
                  data-testid="points-reward"
                  className="rounded-2xl border border-orange-100 bg-orange-50/30 px-3 py-2.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-stone-800">{reward.title}</p>
                      <p className="mt-0.5 text-[11px] text-orange-700">
                        {formatCost(reward.cost)} · 库存剩余 {reward.remaining_stock} / {reward.stock}
                      </p>
                      {reward.description && (
                        <p className="mt-0.5 text-[11px] leading-4 text-stone-500">{reward.description}</p>
                      )}
                    </div>
                    <button
                      type="button"
                      data-testid="points-redeem-button"
                      disabled={disabled}
                      onClick={() => void redeem(reward)}
                      className="shrink-0 rounded-full bg-[#FF7A45] px-3 py-1.5 text-[11px] font-medium text-white transition hover:bg-[#ff8a5c] disabled:cursor-not-allowed disabled:bg-stone-300"
                    >
                      {busyId === reward.id
                        ? "兑换中…"
                        : outOfStock
                          ? "已兑完"
                          : insufficient
                            ? `积分不足 · 还差 ${reward.cost - balance} 分`
                            : "立即兑换"}
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        </section>

        <section className="mt-4">
          <h3 className="text-xs font-semibold text-stone-700">我的兑换记录 / 核销码</h3>
          {records.length === 0 ? (
            <p className="mt-2 rounded-xl bg-stone-50 px-3 py-3 text-xs text-stone-400">还没有兑换记录。</p>
          ) : (
            <ul data-testid="points-redemption-records" className="mt-2 space-y-1.5">
              {records.map((record) => (
                <li key={record.id} className="rounded-xl bg-stone-50 px-3 py-2">
                  <div className="flex flex-wrap items-center justify-between gap-1">
                    <span className="text-xs font-medium text-stone-800">{record.reward_title}</span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] ${
                        record.status === "pending"
                          ? "bg-amber-100 text-amber-800"
                          : record.status === "verified"
                            ? "bg-emerald-100 text-emerald-800"
                            : "bg-stone-200 text-stone-500"
                      }`}
                    >
                      {statusLabel(record.status)}
                    </span>
                  </div>
                  <p className="mt-0.5 flex flex-wrap items-center gap-2 text-[10px] text-stone-400">
                    <span>{formatCost(record.cost)}</span>
                    <span>{formatRecordTime(record.created_at)}</span>
                    <span className="font-mono text-stone-600">核销码 {record.code}</span>
                  </p>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </section>
  );
}
