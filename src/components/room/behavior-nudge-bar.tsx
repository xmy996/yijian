"use client";

import { useCallback, useEffect, useState } from "react";

interface BehaviorNudge {
  kind: "repeat_loop" | "emotion_escalation" | "off_topic" | "long_silence";
  severity: "low" | "medium" | "high";
  title: string;
  detail: string;
  suggested_line: string;
  evidence: string[];
}

/**
 * 第六十三阶段：议见厅里的行为智能主动介入条。
 * 检测重复争论 / 情绪升级 / 偏题 / 沉默过久 → 小议先给台阶话术，主持人确认后才会发进聊天流。
 */
export function BehaviorNudgeBar({ issueId }: { issueId: string }) {
  const [nudges, setNudges] = useState<BehaviorNudge[]>([]);
  const [collapsed, setCollapsed] = useState(false);
  const [busyKind, setBusyKind] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);

  const load = useCallback(async () => {
    try {
      const response = await fetch(`/api/issues/${issueId}/behavior`, { cache: "no-store" });
      if (!response.ok) return;
      const payload = (await response.json()) as { nudges?: BehaviorNudge[] };
      setNudges(payload.nudges ?? []);
    } catch {
      // 行为智能不可用时静默降级，不影响聊天
    } finally {
      setLoaded(true);
    }
  }, [issueId]);

  useEffect(() => {
    void load();
  }, [load]);

  async function apply(nudge: BehaviorNudge) {
    if (busyKind) return;
    setBusyKind(nudge.kind);
    setNotice(null);
    try {
      const response = await fetch(`/api/issues/${issueId}/behavior`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind: nudge.kind }),
      });
      const payload = (await response.json()) as { ok?: boolean; message?: string; error?: string };
      if (!response.ok) throw new Error(payload.message ?? payload.error ?? "发送失败");
      setNudges((prev) => prev.filter((item) => item.kind !== nudge.kind));
      setNotice("小议已经把这句话发到群里了。");
    } catch (reason) {
      setNotice(reason instanceof Error ? reason.message : "发送失败");
    } finally {
      setBusyKind(null);
    }
  }

  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setNotice("话术已复制，你可以自己改一改再发。");
    } catch {
      setNotice("复制失败，请长按选择文字复制。");
    }
  }

  if (!loaded || nudges.length === 0) return null;
  // 打扰预算：主动介入只给一张“下一步卡”，不一次甩多个面板
  const nextStep = nudges[0];

  return (
    <section
      data-testid="behavior-nudge-bar"
      className="my-3 rounded-2xl border border-amber-200 bg-amber-50/70 p-3 shadow-sm"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1.5">
          <span className="rounded-full bg-white px-2 py-0.5 text-[10px] font-medium text-amber-800 ring-1 ring-amber-100">
            行为智能 · 下一步卡
          </span>
          <span className="text-[10px] text-amber-700/70">小议想给个台阶 · 需你确认后才会发出</span>
        </div>
        <button
          type="button"
          onClick={() => setCollapsed((prev) => !prev)}
          className="shrink-0 text-[11px] text-amber-700/80 hover:text-amber-900"
        >
          {collapsed ? "展开" : "收起"}
        </button>
      </div>

      {!collapsed && (
        <div className="mt-2 space-y-2">
          <div key={nextStep.kind} className="rounded-xl bg-white/90 p-2.5 ring-1 ring-amber-100">
            <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
              <span
                className={`rounded-full px-2 py-0.5 ${
                  nextStep.severity === "high"
                    ? "bg-rose-100 text-rose-800"
                    : nextStep.severity === "medium"
                      ? "bg-amber-100 text-amber-800"
                      : "bg-stone-100 text-stone-600"
                }`}
              >
                {nextStep.severity === "high" ? "偏重" : nextStep.severity === "medium" ? "留意" : "轻微"}
              </span>
              <span className="font-medium text-stone-800">{nextStep.title}</span>
            </div>
            <p className="mt-1 text-[11px] leading-5 text-stone-500">{nextStep.detail}</p>
            {nextStep.evidence.length > 0 && (
              <p className="mt-1 line-clamp-2 text-[10px] leading-4 text-stone-400">
                依据原话：{nextStep.evidence.map((item) => `「${item}」`).join(" ")}
              </p>
            )}
            <p className="mt-2 rounded-lg bg-amber-50/80 px-2.5 py-1.5 text-[11px] leading-5 text-stone-700">
              {nextStep.suggested_line}
            </p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              <button
                type="button"
                disabled={busyKind === nextStep.kind}
                onClick={() => void apply(nextStep)}
                className="rounded-full bg-amber-600 px-3 py-1 text-[11px] font-medium text-white transition hover:bg-amber-700 disabled:bg-stone-300"
              >
                {busyKind === nextStep.kind ? "发送中…" : "让小议发到群里"}
              </button>
              <button
                type="button"
                onClick={() => void copy(nextStep.suggested_line)}
                className="rounded-full border border-amber-200 bg-white px-3 py-1 text-[11px] text-amber-900 hover:bg-amber-50"
              >
                复制话术
              </button>
            </div>
          </div>
          {notice && <p className="text-[11px] text-amber-800">{notice}</p>}
        </div>
      )}
    </section>
  );
}
