  "use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { AppNav } from "@/components/app-nav";
import {
  computePointsBalance,
  formatCost,
  statusLabel,
  type RedemptionRecord,
  type RewardItem,
} from "@/lib/points-mall";

interface PointsPayload {
  balance: number;
  points_total: number;
  rewards: Array<RewardItem & { remaining_stock: number }>;
  my_redemptions: RedemptionRecord[];
  display_name: string;
}

export default function PointsMallPage() {
  const [data, setData] = useState<PointsPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<(RewardItem & { remaining_stock: number }) | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [latestCode, setLatestCode] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const response = await fetch("/api/points", { cache: "no-store" });
      const payload = (await response.json()) as PointsPayload & { error?: string; message?: string };
      if (!response.ok) throw new Error(payload.message ?? payload.error ?? "积分商城加载失败");
      setData(payload);
      setError(null);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "积分商城加载失败");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function redeem(reward: RewardItem) {
    if (busy) return;
    setBusy(true);
    setNotice(null);
    try {
      const response = await fetch("/api/points", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "redeem", reward_id: reward.id }),
      });
      const payload = (await response.json()) as {
        redemption?: RedemptionRecord;
        balance?: number;
        error?: string;
        message?: string;
      };
      if (!response.ok || !payload.redemption) {
        throw new Error(payload.message ?? payload.error ?? "兑换失败");
      }
      setLatestCode(payload.redemption.code);
      setSelected(null);
      await load();
    } catch (reason) {
      setNotice(reason instanceof Error ? reason.message : "兑换失败");
    } finally {
      setBusy(false);
    }
  }

  const balance = data ? computePointsBalance(data.points_total, data.my_redemptions) : 0;

  return (
    <>
      <AppNav mobileHidden={false} />
      <main className="mx-auto max-w-3xl px-4 pb-24 pt-6">
        <div className="flex items-center justify-between">
          <Link href="/me" className="text-xs text-black/45 hover:text-black">
            ← 返回我的
          </Link>
          <span className="text-[10px] text-black/35">积分商城 · 微心愿</span>
        </div>

        <section className="mt-3 overflow-hidden rounded-3xl bg-gradient-to-br from-[#FF7A45] via-[#ff9159] to-[#f5b26b] p-6 text-white shadow-[0_24px_60px_-40px_rgba(255,122,69,0.9)]">
          <p className="text-[10px] tracking-[0.35em] text-white/80">我的社区贡献值</p>
          <div className="mt-2 flex items-end gap-2">
            <span data-testid="points-balance" className="text-4xl font-bold tabular-nums">
              {balance}
            </span>
            <span className="pb-1.5 text-xs text-white/80">可用积分</span>
          </div>
          <p className="mt-2 text-[11px] leading-5 text-white/85">
            累计贡献 {data?.points_total ?? 0} 分。发起议题、发布立场卡、参与盲评都会累积；
            兑换后积分自动扣减，取消兑换原路退回。
          </p>
        </section>

        {latestCode && (
          <div data-testid="points-code" className="mt-4 rounded-3xl border-2 border-dashed border-teal-300 bg-teal-50 p-5 text-center">
            <p className="text-xs text-teal-900">兑换成功，凭核销码到居委会领取</p>
            <p className="mt-2 font-mono text-2xl font-bold tracking-[0.2em] text-teal-900">{latestCode}</p>
            <p className="mt-1 text-[11px] text-teal-800/70">请出示给工作人员核销；核销后不可重复使用。</p>
            <button
              type="button"
              onClick={() => setLatestCode(null)}
              className="mt-3 rounded-full bg-teal-800 px-4 py-1.5 text-[11px] text-white"
            >
              我知道了
            </button>
          </div>
        )}

        {notice && (
          <p className="mt-3 rounded-xl bg-rose-50 px-3 py-2 text-xs text-rose-800">{notice}</p>
        )}

        <section className="mt-5">
          <h1 className="text-base font-semibold text-stone-900">可兑换的微心愿</h1>
          <p className="mt-1 text-[11px] leading-5 text-stone-500">
            奖品由本小区居委会配置，数量有限，先兑先得。
          </p>

          {loading && <p className="mt-4 text-sm text-stone-400">小议正在清点积分与库存……</p>}
          {error && <p className="mt-4 text-sm text-rose-600">{error}</p>}

          {!loading && !error && (data?.rewards.length ?? 0) === 0 && (
            <p className="mt-4 rounded-2xl border border-dashed border-stone-200 p-5 text-center text-sm text-stone-500">
              居委会还没有上架奖品。等第一份微心愿上架后，你的积分就能换到一袋米、一桶油。
            </p>
          )}

          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            {data?.rewards.map((reward) => {
              const affordable = balance >= reward.cost;
              const soldOut = reward.remaining_stock <= 0;
              return (
                <article
                  key={reward.id}
                  data-testid="reward-card"
                  className={`flex min-w-0 flex-col rounded-2xl border bg-white p-4 ${
                    reward.active ? "border-orange-100" : "border-stone-200 opacity-60"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <h2 className="min-w-0 text-sm font-medium leading-5 text-stone-900">{reward.title}</h2>
                    <span className="shrink-0 rounded-full bg-orange-50 px-2 py-0.5 text-[11px] font-medium text-orange-800">
                      {formatCost(reward.cost)}
                    </span>
                  </div>
                  {reward.description && (
                    <p className="mt-1 text-[11px] leading-5 text-stone-500">{reward.description}</p>
                  )}
                  <div className="mt-2 flex items-center justify-between gap-2 text-[10px] text-stone-400">
                    <span>剩余 {reward.remaining_stock} 份</span>
                    {!reward.active && <span>已下架</span>}
                  </div>
                  <button
                    type="button"
                    data-testid="reward-redeem"
                    disabled={!reward.active || soldOut || !affordable || busy}
                    onClick={() => setSelected(reward)}
                    className="mt-3 rounded-full bg-[#FF7A45] px-4 py-2 text-xs font-medium text-white transition hover:bg-[#ff8a5c] disabled:cursor-not-allowed disabled:bg-stone-300"
                  >
                    {soldOut
                      ? "已兑完"
                      : !reward.active
                        ? "已下架"
                        : !affordable
                          ? `还差 ${reward.cost - balance} 分`
                          : "兑换"}
                  </button>
                </article>
              );
            })}
          </div>
        </section>

        <section className="mt-7">
          <h2 className="text-sm font-semibold text-stone-900">我的兑换记录</h2>
          {(data?.my_redemptions.length ?? 0) === 0 ? (
            <p className="mt-2 text-[11px] text-stone-500">还没有兑换记录。</p>
          ) : (
            <ul className="mt-2 space-y-2">
              {data?.my_redemptions.map((record) => (
                <li
                  key={record.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-stone-100 bg-white px-3 py-2"
                >
                  <div className="min-w-0">
                    <p className="truncate text-xs text-stone-800">{record.reward_title}</p>
                    <p className="text-[10px] text-black/40">
                      {new Date(record.created_at).toLocaleString("zh-CN")} · {formatCost(record.cost)}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    {record.status === "pending" && (
                      <span className="rounded bg-teal-50 px-2 py-0.5 font-mono text-[11px] text-teal-900">
                        {record.code}
                      </span>
                    )}
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] ${
                        record.status === "verified"
                          ? "bg-stone-100 text-stone-500"
                          : record.status === "cancelled"
                            ? "bg-rose-50 text-rose-700"
                            : "bg-amber-50 text-amber-800"
                      }`}
                    >
                      {statusLabel(record.status)}
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        {selected && (
          <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-3 sm:items-center">
            <div className="w-full max-w-sm rounded-3xl bg-white p-5 shadow-xl">
              <h2 className="text-sm font-semibold text-stone-900">确认兑换</h2>
              <p className="mt-2 text-xs leading-6 text-stone-600">
                用 <span className="font-semibold text-orange-700">{formatCost(selected.cost)}</span> 兑换「
                {selected.title}」。兑换后会生成核销码，请到居委会出示领取。
              </p>
              <p className="mt-2 text-[11px] text-stone-400">
                兑换后积分立即扣减；如领取前需要取消，可联系居委会在后台取消并退回积分。
              </p>
              <div className="mt-4 flex gap-2">
                <button
                  type="button"
                  onClick={() => setSelected(null)}
                  className="flex-1 rounded-full border border-stone-200 px-4 py-2 text-xs text-stone-600"
                >
                  再想想
                </button>
                <button
                  type="button"
                  data-testid="reward-confirm"
                  disabled={busy}
                  onClick={() => void redeem(selected)}
                  className="flex-1 rounded-full bg-[#FF7A45] px-4 py-2 text-xs font-medium text-white disabled:bg-stone-300"
                >
                  {busy ? "兑换中…" : "确认兑换"}
                </button>
              </div>
            </div>
          </div>
        )}
      </main>
    </>
  );
}
