"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";

interface DirectPeer {
  id: string;
  display_name: string;
  role: string;
  role_label: string;
  building: string;
}

interface DirectMessage {
  id: string;
  body: string;
  from_id: string;
  from_name: string;
  to_id: string;
  created_at: string;
  mine: boolean;
}

function shortTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit", hour12: false });
}

/**
 * 第六十七阶段：群成员一对一私聊。
 * 只双方可见，不写入大群聊天流；复用 /api/messages/direct 的 audit_logs 存储。
 */
export function DirectChat({
  peerId,
  contextLabel = "社区大群私聊",
  onSent,
}: {
  peerId: string;
  contextLabel?: string;
  onSent?: () => void;
}) {
  const [peer, setPeer] = useState<DirectPeer | null>(null);
  const [askOpen, setAskOpen] = useState(false);
  const [askQuestion, setAskQuestion] = useState("");
  const [asking, setAsking] = useState(false);
  const [askError, setAskError] = useState<string | null>(null);
  const [advice, setAdvice] = useState<{
    text: string;
    peer: { display_name: string; building: string; role_label: string; ownership_label: string };
    context_label: string;
  } | null>(null);
  const [messages, setMessages] = useState<DirectMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const endRef = useRef<HTMLDivElement | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const response = await fetch(`/api/messages/direct?peer=${encodeURIComponent(peerId)}`, { cache: "no-store" });
      const payload = (await response.json()) as {
        peer?: DirectPeer;
        messages?: DirectMessage[];
        message?: string;
        error?: string;
      };
      if (!response.ok || !payload.peer) throw new Error(payload.message ?? payload.error ?? "私聊加载失败");
      setPeer(payload.peer);
      setMessages(payload.messages ?? []);
      setError(null);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "私聊加载失败");
    } finally {
      setLoading(false);
    }
  }, [peerId]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [messages]);

  async function askXiaoyi() {
    if (asking) return;
    setAsking(true);
    setAskError(null);
    try {
      const response = await fetch("/api/messages/direct/advise", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ peer_id: peerId, question: askQuestion.trim(), context_label: contextLabel }),
      });
      const payload = (await response.json()) as {
        advice?: string;
        peer?: { display_name: string; building: string; role_label: string; ownership_label: string };
        context_label?: string;
        message?: string;
        error?: string;
      };
      if (!response.ok || !payload.advice || !payload.peer) {
        throw new Error(payload.message ?? payload.error ?? "议小伴暂时没想好，请稍后再试");
      }
      setAdvice({
        text: payload.advice,
        peer: payload.peer,
        context_label: payload.context_label ?? contextLabel,
      });
    } catch (reason) {
      setAskError(reason instanceof Error ? reason.message : "议小伴暂时没想好，请稍后再试");
    } finally {
      setAsking(false);
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    const text = input.trim();
    if (!text || sending) return;
    setSending(true);
    setError(null);
    try {
      const response = await fetch("/api/messages/direct", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ to_user_id: peerId, body: text }),
      });
      const payload = (await response.json()) as { message?: DirectMessage; error?: string };
      if (!response.ok || !payload.message) {
        throw new Error(payload.error ?? "发送失败");
      }
      setMessages((prev) => [...prev, payload.message!]);
      setInput("");
      onSent?.();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "发送失败，请稍后再试");
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="flex h-full min-h-0 flex-col" data-testid="direct-chat" data-peer-id={peerId}>
      <div className="min-h-0 flex-1 overflow-y-auto px-3 py-4 md:px-6" data-testid="direct-thread">
        <p className="mx-auto mb-4 max-w-md rounded-full bg-stone-100 px-3 py-1 text-center text-[10px] text-stone-500">
          私聊只对 {peer?.display_name ?? "对方"} 和你可见，不会写入 {peer ? "社区大群" : "群聊"}聊天流
        </p>
        {loading && <p className="text-center text-xs text-stone-400">正在打开私聊…</p>}
        {!loading && messages.length === 0 && (
          <p className="mx-auto max-w-sm rounded-2xl border border-dashed border-stone-200 bg-white/70 p-4 text-center text-xs text-stone-400">
            {peer ? `还没有和 ${peer.display_name} 聊过。说第一句话吧，只有你们两个人能看到。` : "开始私聊吧。"}
          </p>
        )}
        <div className="space-y-2.5">
          {messages.map((message) => (
            <div
              key={message.id}
              data-testid="direct-message"
              className={`flex items-end gap-2 ${message.mine ? "justify-end" : "justify-start"}`}
            >
              {!message.mine && (
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-orange-100 text-xs font-medium text-orange-800">
                  {(message.from_name || "邻").slice(0, 1)}
                </span>
              )}
              <div className={`min-w-0 max-w-[78%] ${message.mine ? "order-1" : ""}`}>
                {!message.mine && (
                  <p className="mb-0.5 text-[10px] text-stone-400">
                    {message.from_name} · {shortTime(message.created_at)}
                  </p>
                )}
                <div
                  className={
                    message.mine
                      ? "rounded-2xl rounded-br-sm bg-[#95ec69] px-3 py-2 text-sm leading-6 text-stone-800 shadow-sm"
                      : "rounded-2xl rounded-bl-sm bg-white px-3 py-2 text-sm leading-6 text-stone-700 shadow-sm ring-1 ring-stone-100"
                  }
                >
                  <p className="whitespace-pre-line break-words">{message.body}</p>
                </div>
                {message.mine && <p className="mt-0.5 text-right text-[10px] text-stone-400">{shortTime(message.created_at)}</p>}
              </div>
              {message.mine && (
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-teal-100 text-xs font-medium text-teal-800">
                  我
                </span>
              )}
            </div>
          ))}
        </div>
        <div ref={endRef} />
      </div>

      <div className="shrink-0 border-t border-orange-100 bg-[#fffbf5]/95 px-3 py-2 backdrop-blur">
        {error && <p className="mb-1.5 rounded-xl bg-amber-50 px-3 py-1.5 text-[11px] text-amber-900">{error}</p>}
        {askOpen && (
          <div
            data-testid="direct-advice-panel"
            className="mb-2 rounded-2xl border border-teal-100 bg-teal-50/50 p-2.5"
          >
            <p className="text-[11px] font-medium text-teal-900">
              议小伴 · 私聊话术建议（仅你可见，不会自动发送）
            </p>
            <div className="mt-1.5 flex items-center gap-1.5">
              <input
                value={askQuestion}
                onChange={(event) => setAskQuestion(event.target.value)}
                data-testid="direct-advice-question"
                placeholder="直接说：怎么委婉提醒费用分摊 / 查依据 / 调解话术…"
                className="min-w-0 flex-1 rounded-full border border-teal-200 bg-white px-3 py-1.5 text-[11px] outline-none focus:border-teal-400"
              />
              <button
                type="button"
                data-testid="direct-advice-generate"
                disabled={asking}
                onClick={() => void askXiaoyi()}
                className="shrink-0 rounded-full bg-teal-700 px-3 py-1.5 text-[11px] font-medium text-white disabled:bg-stone-300"
              >
                {asking ? "接住中…" : "让小议接住"}
              </button>
            </div>
            {askError && <p className="mt-1 text-[10px] text-amber-800">{askError}</p>}
            {advice && (
              <div className="mt-2 rounded-xl bg-white p-2.5 ring-1 ring-teal-100">
                <p className="text-[10px] text-stone-400">
                  对方公开身份：{advice.peer.display_name} · {advice.peer.building || "楼栋未绑定"} · {advice.peer.role_label}
                  {advice.peer.ownership_label ? ` · ${advice.peer.ownership_label}` : ""} · 上下文：{advice.context_label}
                </p>
                <p
                  data-testid="direct-advice-text"
                  className="mt-1 whitespace-pre-line break-words rounded-lg bg-teal-50/60 px-2 py-1.5 text-[11px] leading-5 text-stone-700"
                >
                  {advice.text}
                </p>
                <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    data-testid="direct-advice-fill"
                    onClick={() => setInput(advice.text)}
                    className="rounded-full bg-orange-600 px-3 py-1 text-[10px] font-medium text-white"
                  >
                    填入输入框（还需你确认发送）
                  </button>
                  <button
                    type="button"
                    onClick={() => setAdvice(null)}
                    className="rounded-full border border-stone-200 bg-white px-2.5 py-1 text-[10px] text-stone-500"
                  >
                    重新想
                  </button>
                  <span data-testid="direct-advice-not-sent" className="text-[10px] text-stone-400">
                    未自动发送
                  </span>
                </div>
              </div>
            )}
          </div>
        )}
        <form onSubmit={submit} className="flex items-center gap-2">
          <button
            type="button"
            data-testid="direct-ask-xiaoyi"
            onClick={() => setAskOpen((value) => !value)}
            className="shrink-0 rounded-full border border-teal-200 bg-teal-50 px-2.5 py-2 text-[11px] font-medium text-teal-800 transition hover:bg-teal-100"
          >
            问小议
          </button>
          <input
            value={input}
            onChange={(event) => setInput(event.target.value)}
            maxLength={500}
            data-testid="direct-input"
            placeholder={peer ? `私下对 ${peer.display_name} 说…` : "输入私信…"}
            className="min-w-0 flex-1 rounded-2xl border border-orange-200 bg-white px-3.5 py-2.5 text-sm outline-none placeholder:text-stone-400 focus:border-orange-400"
          />
          <button
            type="submit"
            disabled={sending || !input.trim()}
            data-testid="direct-send"
            className="shrink-0 rounded-2xl bg-[#0D9488] px-4 py-2.5 text-sm font-medium text-white transition hover:bg-teal-700 disabled:bg-stone-300"
          >
            {sending ? "发送中…" : "发送"}
          </button>
        </form>
      </div>
    </div>
  );
}
