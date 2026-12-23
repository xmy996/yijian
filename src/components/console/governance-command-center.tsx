"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { CommandCard, CommandReply, GovernanceBriefing } from "@/lib/governance-command";
import { XiaoyiFace } from "@/components/room/xiaoyi-mascot";

interface CommandPayload {
  briefing: GovernanceBriefing;
  greeting: string;
  cards: CommandCard[];
  suggestions: string[];
  display_name: string;
}

interface ThreadItem {
  id: string;
  role: "user" | "assistant";
  text: string;
  cards?: CommandCard[];
  suggestions?: string[];
}

const TONE_STYLE: Record<CommandCard["tone"], { border: string; chip: string; icon: string }> = {
  urgent: { border: "border-rose-200", chip: "bg-rose-50 text-rose-800", icon: "bg-rose-50" },
  review: { border: "border-amber-200", chip: "bg-amber-50 text-amber-800", icon: "bg-amber-50" },
  calm: { border: "border-teal-200", chip: "bg-teal-50 text-teal-800", icon: "bg-teal-50" },
  info: { border: "border-sky-200", chip: "bg-sky-50 text-sky-800", icon: "bg-sky-50" },
  action: { border: "border-orange-200", chip: "bg-orange-50 text-orange-800", icon: "bg-orange-50" },
};

export function GovernanceCommandCenter({
  onNavigate,
}: {
  onNavigate: (tab: string) => void;
}) {
  const [payload, setPayload] = useState<CommandPayload | null>(null);
  const [thread, setThread] = useState<ThreadItem[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [nudging, setNudging] = useState(false);
  const [nudgeResult, setNudgeResult] = useState<string | null>(null);
  const threadRef = useRef<HTMLDivElement | null>(null);

  const load = useCallback(async () => {
    try {
      const response = await fetch("/api/admin/command", { cache: "no-store" });
      const data = (await response.json()) as CommandPayload & { error?: string; message?: string };
      if (!response.ok) throw new Error(data.message ?? data.error ?? "主任助手加载失败");
      setPayload(data);
      setThread([
        {
          id: "greeting",
          role: "assistant",
          text: data.greeting,
          suggestions: data.suggestions,
        },
      ]);
      setError(null);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "主任助手加载失败");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    threadRef.current?.scrollTo({ top: threadRef.current.scrollHeight, behavior: "smooth" });
  }, [thread]);

  async function send(message: string) {
    const text = message.trim();
    if (!text || busy) return;
    setBusy(true);
    setInput("");
    setThread((prev) => [...prev, { id: `u-${Date.now()}`, role: "user", text }]);
    try {
      const response = await fetch("/api/admin/command", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: text }),
      });
      const data = (await response.json()) as {
        reply?: CommandReply;
        briefing?: GovernanceBriefing;
        error?: string;
        message?: string;
      };
      if (!response.ok || !data.reply) throw new Error(data.message ?? data.error ?? "主任助手没听清");
      if (data.briefing) setPayload((prev) => (prev ? { ...prev, briefing: data.briefing as GovernanceBriefing } : prev));
      setThread((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: "assistant",
          text: data.reply!.text,
          cards: data.reply!.cards,
          suggestions: data.reply!.suggestions,
        },
      ]);
    } catch (reason) {
      setThread((prev) => [
        ...prev,
        {
          id: `e-${Date.now()}`,
          role: "assistant",
          text: reason instanceof Error ? reason.message : "主任助手暂时连不上，请稍后再试。",
        },
      ]);
    } finally {
      setBusy(false);
    }
  }

  async function runAction(card: CommandCard, action: NonNullable<CommandCard["primary"]>) {
    if (action.action === "navigate") {
      onNavigate(action.target);
      return;
    }
    if (action.action === "link") {
      window.location.href = action.target;
      return;
    }
    if (action.action === "nudge_dying") {
      if (nudging) return;
      setNudging(true);
      setNudgeResult(null);
      try {
        const ids = action.issue_ids ?? [];
        let ok = 0;
        for (const issueId of ids.slice(0, 6)) {
          const response = await fetch(`/api/issues/${issueId}/nudge`, { method: "POST" });
          if (response.ok) ok += 1;
        }
        setNudgeResult(`已向 ${ok} 个议题发出温和提醒。小议只提醒，不替任何人表态。`);
        setThread((prev) => [
          ...prev,
          {
            id: `n-${Date.now()}`,
            role: "assistant",
            text: `已向 ${ok} 个静默议题发出提醒。接下来 24 小时我会继续观察有没有人回应。`,
          },
        ]);
        await load();
      } catch {
        setNudgeResult("催办没有全部成功，请稍后在议题池里逐个处理。");
      } finally {
        setNudging(false);
      }
    }
  }

  const cards = payload?.cards ?? [];

  return (
    <section data-testid="governance-command" className="mt-4 overflow-hidden rounded-3xl border border-orange-100 bg-gradient-to-b from-white via-[#fffdfb] to-[#fff6ef] shadow-[0_30px_80px_-60px_rgba(255,122,69,0.55)]">
      <div className="border-b border-orange-100/70 bg-[radial-gradient(circle_at_top_left,rgba(255,122,69,0.10),transparent_55%)] px-5 pb-4 pt-5 sm:px-7">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <XiaoyiFace size={36} state="idle" />
            <div>
              <h1 className="text-sm font-semibold text-stone-900">小议 · 主任台</h1>
              <p className="text-[10px] text-stone-400">说一句人话，剩下的我来找入口</p>
            </div>
          </div>
          {payload && (
            <div className="flex flex-col items-end gap-1">
              <span className="rounded-full bg-white/80 px-3 py-1 text-[10px] text-stone-500 ring-1 ring-stone-200">
                {payload.briefing.community_name} · {payload.display_name}
              </span>
              <span data-testid="stats-scope" className="text-[10px] text-stone-400">
                {payload.briefing.scope_label ?? `统计范围：${payload.briefing.community_name} · 累计（全部历史）`}
              </span>
            </div>
          )}
        </div>

        <div className="mt-4 flex items-center gap-2 rounded-2xl border border-orange-200 bg-white p-2 shadow-sm focus-within:border-orange-400">
          <input
            data-testid="command-input"
            value={input}
            onChange={(event) => setInput(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey) {
                event.preventDefault();
                void send(input);
              }
            }}
            placeholder="例如：今天有什么要我处理的？ / 哪些议题快沉了？"
            className="min-w-0 flex-1 bg-transparent px-3 py-2.5 text-sm outline-none placeholder:text-stone-300"
          />
          <button
            type="button"
            data-testid="command-send"
            onClick={() => void send(input)}
            disabled={busy || !input.trim()}
            className="shrink-0 rounded-xl bg-[#FF7A45] px-4 py-2.5 text-xs font-medium text-white transition hover:bg-[#ff8a5c] disabled:bg-stone-200"
          >
            {busy ? "接住中…" : "帮我处理"}
          </button>
        </div>

        <div className="mt-2 flex flex-wrap gap-1.5">
          {(payload?.suggestions ?? ["今天有什么要我处理的？", "哪些议题快沉了？", "帮我准备交接报告"]).map((suggestion) => (
            <button
              key={suggestion}
              type="button"
              onClick={() => void send(suggestion)}
              className="rounded-full border border-orange-200 bg-white px-3 py-1 text-[11px] text-stone-600 transition hover:border-orange-400 hover:text-orange-800"
            >
              {suggestion}
            </button>
          ))}
        </div>
      </div>

      {error && <p className="px-5 pt-4 text-xs text-rose-600">{error}</p>}

      <div className="grid gap-4 p-5 sm:p-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div
          ref={threadRef}
          data-testid="command-thread"
          className="max-h-[520px] min-w-0 space-y-3 overflow-y-auto pr-1"
        >
          {thread.map((item) => (
            <div key={item.id} className={item.role === "user" ? "flex justify-end" : "flex justify-start"}>
              <div
                className={`min-w-0 max-w-[92%] rounded-2xl px-4 py-3 text-xs leading-6 ${
                  item.role === "user"
                    ? "bg-[#123f3b] text-white"
                    : "border border-stone-100 bg-white text-stone-700 shadow-sm"
                }`}
              >
                {item.role === "assistant" && (
                  <p className="mb-1 flex items-center gap-1 text-[10px] text-orange-700">
                    <XiaoyiFace size={18} state="idle" />小议
                  </p>
                )}
                <p className="whitespace-pre-line">{item.text}</p>
                {item.cards && item.cards.length > 0 && (
                  <div className="mt-2 space-y-2">
                    {item.cards.map((card) => (
                      <ActionCard
                        key={card.id}
                        card={card}
                        busy={nudging}
                        onAction={(action) => void runAction(card, action)}
                      />
                    ))}
                  </div>
                )}
                {item.suggestions && item.suggestions.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {item.suggestions.map((suggestion) => (
                      <button
                        key={suggestion}
                        type="button"
                        onClick={() => void send(suggestion)}
                        className="rounded-full bg-stone-50 px-2.5 py-1 text-[10px] text-stone-500 hover:text-orange-700"
                      >
                        {suggestion}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ))}
          {busy && (
            <div className="flex items-center gap-2 rounded-2xl border border-dashed border-orange-200 bg-white px-4 py-3 text-[11px] text-stone-400">
              <span className="animate-pulse">📖</span>主任助手正在翻台账、核对数字…
            </div>
          )}
        </div>

        <aside className="min-w-0 space-y-2.5">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-semibold text-stone-800">今天建议先处理</h2>
            <span className="text-[10px] text-stone-400">{cards.length} 张卡片</span>
          </div>
          {nudgeResult && (
            <p className="rounded-xl bg-teal-50 px-3 py-2 text-[11px] leading-5 text-teal-900">{nudgeResult}</p>
          )}
          {cards.map((card) => (
            <ActionCard
              key={card.id}
              card={card}
              busy={nudging}
              onAction={(action) => void runAction(card, action)}
            />
          ))}
          {cards.length === 0 && !error && (
            <p className="rounded-2xl border border-dashed border-stone-200 bg-white p-4 text-[11px] text-stone-400">
              今天没有紧急待办。可以问我「这个月共识率怎么样」或「帮我准备交接报告」。
            </p>
          )}
          <button
            type="button"
            onClick={() => onNavigate("settings")}
            className="w-full rounded-2xl border border-stone-200 bg-white px-3 py-2 text-[11px] text-stone-500 transition hover:border-stone-400"
          >
            ⚙️ 系统设置（基础配置）
          </button>
        </aside>
      </div>
    </section>
  );
}

function ActionCard({
  card,
  busy,
  onAction,
}: {
  card: CommandCard;
  busy: boolean;
  onAction: (action: NonNullable<CommandCard["primary"]>) => void;
}) {
  const style = TONE_STYLE[card.tone] ?? TONE_STYLE.info;
  return (
    <div
      data-testid="command-card"
      data-card-id={card.id}
      className={`rounded-2xl border bg-white p-3 ${style.border}`}
    >
      <div className="flex items-start gap-2">
        <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-sm ${style.icon}`}>
          {card.icon}
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[11px] font-medium leading-5 text-stone-800">{card.title}</p>
          <p className="mt-0.5 text-[10px] leading-5 text-stone-500">{card.detail}</p>
        </div>
      </div>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {card.primary && (
          <button
            type="button"
            data-testid={`command-action-${card.id}`}
            disabled={busy && card.primary.action === "nudge_dying"}
            onClick={() => onAction(card.primary!)}
            className={`rounded-full px-3 py-1.5 text-[10px] font-medium text-white ${
              card.tone === "urgent" ? "bg-rose-600 hover:bg-rose-700" : "bg-[#123f3b] hover:bg-[#155a52]"
            } disabled:bg-stone-300`}
          >
            {busy && card.primary.action === "nudge_dying" ? "正在催办…" : card.primary.label}
          </button>
        )}
        {card.secondary && (
          <button
            type="button"
            onClick={() => onAction(card.secondary!)}
            className="rounded-full border border-stone-200 px-3 py-1.5 text-[10px] text-stone-500 hover:border-stone-400"
          >
            {card.secondary.label}
          </button>
        )}
      </div>
    </div>
  );
}
