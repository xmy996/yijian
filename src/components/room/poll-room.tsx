"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import type { PollState } from "@/lib/poll";

interface PollDissent {
  memo: {
    title: string;
    summary: string;
    dissenters: Array<{ user_id: string; reason: string }>;
  };
  granted: boolean;
  reconsideration: {
    votes: number;
    required: number;
    participant_count: number;
    threshold_ratio: number;
    open: boolean;
    deadline: string | null;
    my_vote: boolean;
    passed: boolean;
  };
}

/** 极简表决专用房间：替代标准议见厅流程，单选/多选 + 数据驱动结果柱状图，投完即结案。 */
export function PollRoom({ issueId }: { issueId: string }) {
  const [poll, setPoll] = useState<PollState | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<number[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [dissent, setDissent] = useState<PollDissent | null>(null);
  const [dissentNotice, setDissentNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/issues/${issueId}/poll`);
      const payload = (await res.json()) as { poll?: PollState; error?: string };
      if (!res.ok || !payload.poll) throw new Error(payload.error ?? "加载失败");
      setPoll(payload.poll);
      setError(null);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "加载失败");
    } finally {
      setLoading(false);
    }
  }, [issueId]);

  useEffect(() => {
    void load();
    const timer = setInterval(() => {
      void load();
    }, 5000);
    return () => clearInterval(timer);
  }, [load]);

  const loadDissent = useCallback(async () => {
    try {
      const res = await fetch(`/api/issues/${issueId}/dissent`);
      if (!res.ok) return;
      setDissent((await res.json()) as PollDissent);
    } catch {
      // 备忘录不可用时不影响表决主体
    }
  }, [issueId]);

  useEffect(() => {
    if (!poll?.closed) return;
    void loadDissent();
  }, [poll?.closed, loadDissent]);

  async function requestReconsideration() {
    setBusy(true);
    setError(null);
    setDissentNotice(null);
    try {
      const res = await fetch(`/api/issues/${issueId}/dissent`, { method: "POST" });
      const payload = (await res.json()) as { message?: string; error?: string };
      if (!res.ok) throw new Error(payload.message ?? payload.error ?? "复议失败");
      setDissentNotice(payload.message ?? "复议联署已记录。");
      await Promise.all([load(), loadDissent()]);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "复议失败");
    } finally {
      setBusy(false);
    }
  }

  async function act(body: Record<string, unknown>) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/issues/${issueId}/poll`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const payload = (await res.json()) as { poll?: PollState; error?: string };
      if (!res.ok || !payload.poll) throw new Error(payload.error ?? "操作失败");
      setPoll(payload.poll);
      setPending([]);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "操作失败");
    } finally {
      setBusy(false);
    }
  }

  if (loading) {
    return (
      <main className="mx-auto max-w-2xl px-4 py-10 text-sm text-black/50">正在加载表决…</main>
    );
  }
  if (!poll || !poll.definition) {
    return (
      <main className="mx-auto max-w-2xl px-4 py-10">
        <p className="text-sm text-black/60">该议题不是极简表决，或暂未配置。</p>
        <Link href="/" className="mt-4 inline-block text-xs text-orange-700 hover:underline">
          ← 返回首页
        </Link>
      </main>
    );
  }

  const def = poll.definition;
  const maxCount = Math.max(1, ...poll.results.map((r) => r.count));
  const canVote = poll.is_member && !poll.closed;
  const consensusShare =
    poll.winner_index !== null && poll.total_voters > 0
      ? (poll.results.find((r) => r.index === poll.winner_index)?.count ?? 0) / poll.total_voters
      : 0;

  return (
    <main className="mx-auto max-w-2xl px-4 pb-16 pt-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Link href="/" className="text-xs text-black/45 hover:text-black">
          ← 返回首页
        </Link>
        <Link
          href={`/issue/${issueId}/poster`}
          target="_blank"
          className="rounded-full border border-orange-200 bg-white px-3 py-1.5 text-xs text-orange-700 hover:bg-orange-50"
        >
          打印线下海报 →
        </Link>
      </div>

      <header className="mt-5 rounded-3xl border border-teal-100 bg-gradient-to-br from-[#f0fdfa] via-white to-[#fff7ed] p-6 shadow-sm">
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded-full bg-teal-100 px-2.5 py-0.5 text-[11px] text-teal-700">极简表决</span>
          <span
            className={`rounded-full px-2.5 py-0.5 text-[11px] ${
              poll.closed
                ? poll.closure_type === "closed_with_consensus"
                  ? "bg-emerald-100 text-emerald-700"
                  : "bg-stone-100 text-stone-600"
                : "bg-amber-100 text-amber-700"
            }`}
          >
            {poll.closed
              ? poll.closure_type === "closed_with_consensus"
                ? "已结案 · 达成共识"
                : "已结案 · 未达成共识"
              : "表决进行中"}
          </span>
        </div>
        <h1 className="mt-3 text-2xl font-bold leading-snug text-stone-800">{poll.title}</h1>
        <p className="mt-2 text-sm text-black/65">{def.question}</p>
        <p className="mt-2 text-xs text-black/45">
          {def.multi ? "多选题" : "单选题"} · 已投 {poll.total_voters}/{poll.member_count} 人 · 共识线{" "}
          {Math.round(poll.consensus_threshold * 100)}%
        </p>
      </header>

      {dissent?.granted && (
        <div className="mt-4 rounded-2xl border-2 border-rose-300 bg-rose-50 p-3">
          <p className="text-xs font-medium text-rose-900">📌 异议保护备忘录（已置顶）</p>
          <p className="mt-1 text-xs leading-5 text-rose-900/80">{dissent.memo.summary}</p>
          <p className="mt-1 text-[11px] text-rose-800/70">
            复议已通过，表决回到重新协商状态；请先回应未采纳的少数意见。
          </p>
        </div>
      )}

      {!poll.is_member && !poll.closed && (
        <div className="mt-4 flex items-center justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4">
          <p className="text-xs text-amber-800">你还没加入这场表决，加入后即可投票。</p>
          <button
            type="button"
            disabled={busy}
            onClick={() => void act({ action: "join" })}
            className="shrink-0 rounded-full bg-amber-600 px-4 py-2 text-xs font-medium text-white disabled:opacity-50"
          >
            {busy ? "加入中…" : "加入并投票"}
          </button>
        </div>
      )}

      <section className="mt-4 space-y-3">
        {poll.results.map((row) => {
          const selected = poll.my_votes.includes(row.index) || pending.includes(row.index);
          const isWinner = poll.closed && poll.winner_index === row.index;
          const pct = poll.total_voters > 0 ? (row.count / poll.total_voters) * 100 : 0;
          return (
            <button
              key={row.index}
              type="button"
              disabled={!canVote}
              onClick={() => {
                if (!canVote) return;
                if (def.multi) {
                  setPending((prev) =>
                    prev.includes(row.index) ? prev.filter((i) => i !== row.index) : [...prev, row.index]
                  );
                } else {
                  void act({ option_indices: [row.index] });
                }
              }}
              className={`w-full overflow-hidden rounded-2xl border p-4 text-left transition ${
                selected
                  ? "border-teal-400 bg-teal-50 ring-1 ring-teal-300"
                  : "border-stone-200 bg-white hover:border-teal-300"
              } ${!canVote ? "cursor-default" : "cursor-pointer"}`}
            >
              <div className="flex items-center justify-between gap-3">
                <span className="flex items-center gap-2 text-sm font-medium text-stone-800">
                  <span
                    className={`flex h-5 w-5 items-center justify-center rounded-full border text-[10px] ${
                      selected ? "border-teal-500 bg-teal-500 text-white" : "border-stone-300 text-transparent"
                    }`}
                  >
                    ✓
                  </span>
                  {row.option}
                  {isWinner && <span className="text-xs text-emerald-600">· 最高票</span>}
                </span>
                <span className="shrink-0 text-xs text-black/55">
                  {row.count} 票 · {pct.toFixed(0)}%
                </span>
              </div>
              <div className="mt-2 h-2 overflow-hidden rounded-full bg-stone-100">
                <div
                  className={`h-full rounded-full ${
                    isWinner ? "bg-emerald-500" : selected ? "bg-teal-500" : "bg-stone-400"
                  }`}
                  style={{ width: `${(row.count / maxCount) * 100}%` }}
                />
              </div>
            </button>
          );
        })}
      </section>

      <p className="mt-2 text-center text-[11px] text-black/40">
        柱状图宽度按真实票数比例计算（最高 {maxCount} 票为满格）
      </p>

      {def.multi && canVote && (
        <div className="mt-4 flex items-center justify-between gap-3 rounded-2xl border border-teal-100 bg-teal-50/60 p-4">
          <p className="text-xs text-teal-800">已选 {pending.length} 项，确认后提交投票（可改投）。</p>
          <button
            type="button"
            disabled={busy || pending.length === 0}
            onClick={() => void act({ option_indices: pending })}
            className="shrink-0 rounded-full bg-teal-600 px-4 py-2 text-xs font-medium text-white disabled:opacity-50"
          >
            {busy ? "提交中…" : "提交投票"}
          </button>
        </div>
      )}

      {!poll.closed && poll.is_host && (
        <div className="mt-4 rounded-2xl border border-stone-200 bg-white p-4">
          <p className="text-xs text-black/55">
            主持人可随时结束投票。系统会按最高票是否达到 {Math.round(poll.consensus_threshold * 100)}% 判定是否达成共识。
          </p>
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              if (confirm("确定结束投票并结案吗？结案后不可再投。")) void act({ action: "close" });
            }}
            className="mt-2 rounded-full bg-orange-600 px-4 py-2 text-xs font-medium text-white disabled:opacity-50"
          >
            {busy ? "处理中…" : "结束投票并结案"}
          </button>
        </div>
      )}

      {poll.closed && (
        <div
          className={`mt-4 rounded-2xl border p-4 text-sm ${
            poll.closure_type === "closed_with_consensus"
              ? "border-emerald-200 bg-emerald-50 text-emerald-800"
              : "border-stone-200 bg-stone-50 text-stone-700"
          }`}
        >
          {poll.closure_type === "closed_with_consensus"
            ? `已达成共识：最高票选项得票率 ${(consensusShare * 100).toFixed(0)}%，达到 ${Math.round(
                poll.consensus_threshold * 100
              )}% 共识线。`
            : `未达成共识：最高票得票率 ${(consensusShare * 100).toFixed(0)}%，未达到 ${Math.round(
                poll.consensus_threshold * 100
              )}% 共识线。`}
        </div>
      )}

      {poll.closed && dissent && (
        <section
          data-testid="poll-dissent-panel"
          className="mt-4 rounded-2xl border border-rose-200 bg-rose-50/60 p-4"
        >
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-sm font-medium text-rose-900">🛡 异议保护备忘录</h2>
            <span className="rounded-full bg-white px-2 py-0.5 text-[10px] text-rose-800">
              {dissent.memo.dissenters.length} 位明确反对
            </span>
            {dissent.reconsideration.passed && (
              <span className="rounded-full bg-rose-600 px-2 py-0.5 text-[10px] text-white">复议已通过</span>
            )}
          </div>
          <p className="mt-1 text-xs leading-5 text-rose-900/80">{dissent.memo.summary}</p>
          {dissent.memo.dissenters.length > 0 && (
            <ul className="mt-1.5 space-y-0.5 rounded-xl bg-white/80 p-2 text-[11px] leading-5 text-rose-900">
              {dissent.memo.dissenters.map((item, index) => (
                <li key={`${item.user_id}-${index}`}>· {item.reason}</li>
              ))}
            </ul>
          )}
          <p className="mt-2 text-[11px] leading-5 text-stone-600">
            复议联署：{dissent.reconsideration.votes} / {dissent.reconsideration.required} 人（参与人{" "}
            {dissent.reconsideration.participant_count}，门槛{" "}
            {Math.round(dissent.reconsideration.threshold_ratio * 100)}%）
            {dissent.reconsideration.deadline
              ? `；截止 ${new Date(dissent.reconsideration.deadline).toLocaleString("zh-CN", { hour12: false })}`
              : ""}
          </p>
          {dissent.reconsideration.open ? (
            <button
              type="button"
              data-testid="poll-reconsider-button"
              onClick={requestReconsideration}
              disabled={busy || dissent.reconsideration.my_vote}
              className="mt-2 w-full rounded-xl bg-rose-700 px-3 py-2 text-xs font-medium text-white disabled:opacity-50"
            >
              {dissent.reconsideration.my_vote
                ? "你已联署，等待其他参与人"
                : `发起复议（还差 ${Math.max(
                    0,
                    dissent.reconsideration.required - dissent.reconsideration.votes
                  )} 人）`}
            </button>
          ) : (
            <p className="mt-2 rounded-xl bg-stone-100 px-3 py-2 text-[11px] text-stone-500">
              7 天复议窗口已关闭。
            </p>
          )}
          {dissentNotice && <p className="mt-2 text-[11px] text-rose-800">{dissentNotice}</p>}
        </section>
      )}

      {error && <p className="mt-4 text-center text-xs text-red-600">{error}</p>}
    </main>
  );
}
