"use client";

import { useState } from "react";
import { AgentActionCard } from "@/components/agent/action-card";
import type { ActionCard, AgentId } from "@/lib/agent-router";

const QUICK_COMMANDS = [{ label: "发起议题", text: "@小议 帮我把这件事发成议题：加装电梯" }];

interface GroupReply {
  text: string;
  agent: AgentId;
  cards: ActionCard[];
}

/**
 * 第六十三阶段：Web 端的「一个群聊入口 + 智能体内联卡片」。
 * 与微信群机器人 / 小程序 / 企微侧边栏共用同一套 wechat-embed 协议：
 * 群内唤起议见 → 自动建议题、抽分歧、拉立场、推共识，写入前必须停在确认卡。
 */
export function GroupAgentEntry() {
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [replies, setReplies] = useState<GroupReply[]>([]);

  async function ask(text: string) {
    const message = text.trim();
    if (!message || busy) return;
    setBusy(true);
    setNotice(null);
    if (!text.startsWith("@小议")) setInput("");
    try {
      const response = await fetch("/api/agent", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message, side: "resident", scene: "wechat_group" }),
      });
      const payload = (await response.json()) as {
        reply?: { agent: AgentId; text: string; cards?: ActionCard[] };
        error?: string;
        message?: string;
      };
      if (!response.ok || !payload.reply) {
        throw new Error(payload.message ?? payload.error ?? "小议暂时没接住，请稍后再试");
      }
      setReplies((prev) => [
        ...prev.slice(-3),
        {
          agent: payload.reply!.agent,
          text: payload.reply!.text,
          cards: payload.reply!.cards ?? [],
        },
      ]);
    } catch (reason) {
      setNotice(reason instanceof Error ? reason.message : "小议暂时没接住，请稍后再试");
    } finally {
      setBusy(false);
    }
  }

  async function confirmCard(card: ActionCard) {
    if (card.primary?.href) {
      window.location.href = card.primary.href;
      return;
    }
    try {
      await fetch("/api/agent/action", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "acknowledge",
          payload: { card_id: card.id, agent: card.agent, kind: card.kind },
        }),
      });
      setNotice("已确认。");
    } catch {
      // 忽略网络错误
    }
  }

  return (
    <section
      data-testid="group-agent-entry"
      className="rounded-3xl border border-teal-100 bg-gradient-to-br from-white via-teal-50/50 to-orange-50/40 p-3 shadow-sm md:p-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-[10px] tracking-wide text-teal-700">群聊入口 · 小议在群里</p>
          <h2 className="mt-0.5 text-sm font-semibold text-stone-900 md:text-base">把群里那句话带进来，小议帮你接住</h2>
          <p className="mt-0.5 text-[11px] leading-5 text-stone-500">
            不用翻知识库或案例库。大群里 @小议 只做“发起议题”，写入前会停在确认卡；抽分歧、拉立场、推共识请进议题群。
          </p>
        </div>
        <span className="shrink-0 rounded-full bg-white px-2 py-0.5 text-[10px] text-teal-700 ring-1 ring-teal-100">
          微信协议已预留
        </span>
      </div>

      <div className="mt-2 flex gap-1.5 overflow-x-auto pb-0.5">
        {QUICK_COMMANDS.map((item) => (
          <button
            key={item.label}
            type="button"
            disabled={busy}
            onClick={() => void ask(item.text)}
            className="shrink-0 rounded-full border border-teal-200 bg-white px-2.5 py-1 text-[11px] text-teal-800 transition hover:bg-teal-50 disabled:opacity-50"
          >
            {item.label}
          </button>
        ))}
      </div>

      <form
        onSubmit={(event) => {
          event.preventDefault();
          void ask(input);
        }}
        className="mt-2 flex items-center gap-2"
      >
        <input
          value={input}
          onChange={(event) => setInput(event.target.value)}
          maxLength={300}
          data-testid="group-agent-input"
          placeholder="粘贴群里的一句话，或输入 @小议 发起议题…"
          className="min-w-0 flex-1 rounded-full border border-teal-200 bg-white px-3.5 py-2 text-xs outline-none placeholder:text-stone-400 focus:border-teal-400 md:text-sm"
        />
        <button
          type="submit"
          disabled={busy || !input.trim()}
          data-testid="group-agent-send"
          className="shrink-0 rounded-full bg-[#0D9488] px-3.5 py-2 text-xs font-medium text-white transition hover:bg-teal-700 disabled:bg-stone-300"
        >
          {busy ? "接住中…" : "让小议接住"}
        </button>
      </form>

      {notice && <p className="mt-2 rounded-xl bg-amber-50 px-3 py-1.5 text-[11px] text-amber-900">{notice}</p>}

      {replies.length > 0 && (
        <div className="mt-3 space-y-2">
          {replies.map((reply, index) => (
            <div key={index} className="rounded-2xl bg-white/80 p-2.5 ring-1 ring-teal-100/70">
              <p className="whitespace-pre-line break-words text-xs leading-5 text-stone-700">{reply.text}</p>
              {reply.cards.length > 0 && (
                <div className="mt-2 space-y-2">
                  {reply.cards.map((card) => (
                    <AgentActionCard key={card.id} card={card} compact onConfirm={confirmCard} onAcknowledge={confirmCard} />
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
