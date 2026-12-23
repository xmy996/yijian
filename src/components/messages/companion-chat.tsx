"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { XiaoyiFace } from "@/components/room/xiaoyi-mascot";
import { AgentActionCard } from "@/components/agent/action-card";
import { PointsToolCard } from "@/components/agent/points-tool";
import type { ActionCard, AgentId } from "@/lib/agent-router";
import { AGENT_PROFILES } from "@/lib/agent-router";
import {
  agentEntryEnabled,
  callAgentEntry,
  toLegacyReply,
  type LegacyEntryMeta,
} from "@/lib/agent-entry-client";
import { detectPersonalStruggle } from "@/lib/behavior-intel";
import { sourceLabel, type AgentReplySource } from "@/lib/agent-source";
import {
  NO_CONTEXT,
  crossTopicReply,
  detectCrossTopic,
  type CompanionContext,
  type ContextOption,
} from "@/lib/companion-context";

interface ThreadMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  agent?: AgentId;
  cards?: ActionCard[];
  suggestions?: string[];
  source?: AgentReplySource;
  provider?: string;
  notice?: string | null;
  retryable?: boolean;
  retryText?: string;
  meta?: LegacyEntryMeta & { source: "rule" | "ai"; latencyMs?: number };
  clarifyQuestion?: string | null;
  routing?: {
    intent_label?: string;
    community_name?: string | null;
    context?: string;
    source_label?: string;
    agent?: string;
  };
}

interface ProactiveReminderState {
  id: string;
  key: string;
  kind: string;
  title: string;
  text: string;
  card: ActionCard;
  source_label: string;
  cooldown_minutes?: number;
}

const TOOL_PROMPTS: Record<string, { label: string; prompt: string }> = {
  kb: { label: "查依据", prompt: "帮我查一下政策依据：加装电梯需要什么程序？" },
  precedent: { label: "看判例", prompt: "看一个本小区的相似判例" },
  fidelity: { label: "我的承诺", prompt: "我的承诺履约情况怎么样？" },
  compliance: { label: "合规自查", prompt: "合规证据要核对哪些程序？" },
  points: { label: "积分", prompt: "我的积分和承诺情况怎么样？" },
};

const QUICK_CHIPS = [
  { label: "不知道怎么开口", prompt: "我不知道怎么开口跟邻居说这件事" },
  { label: "被怼了怎么回", prompt: "对方说“你懂什么，别乱说”，我不知道怎么回" },
  { label: "查依据", prompt: "帮我查一下政策依据：加装电梯需要什么程序？" },
  { label: "看判例", prompt: "看一个本小区的相似判例" },
  { label: "我的履约", prompt: "我的承诺履约情况怎么样？" },
  { label: "合规自查", prompt: "合规证据要核对哪些程序？" },
];

const AGENT_LABEL: Record<string, string> = {
  knowledge: "小议",
  fidelity: "小议",
  compliance: "小议",
  xiaoyi: "小议",
  director: "小议",
  companion: "小议 · 私聊",
};

function entryMetaLabel(agent: AgentId | undefined, meta: NonNullable<ThreadMessage["meta"]>): string {
  const name = AGENT_PROFILES[agent ?? "companion"]?.name ?? "议小伴";
  const route = meta.source === "rule" ? "规则路由" : `模型判定 ${meta.confidence.toFixed(2)}`;
  const latency = typeof meta.latencyMs === "number" ? ` · ${meta.latencyMs}ms` : "";
  return `${name} · ${route}${latency}`;
}

function suggestionStrings(suggestions: Array<string | { question: string; options: string[] }>): string[] {
  return suggestions.flatMap((item) => (typeof item === "string" ? [item] : item.options));
}

const COMPANION_THREAD_KEY = "yijian.companion.thread.v1";

/** 我的议小伴私聊：只对当前用户可见，话术只填进输入框，绝不自动发送 */
export function CompanionChat({
  tool = null,
  context = NO_CONTEXT,
  contextOptions = [],
  onContextChange,
}: {
  tool?: string | null;
  context?: CompanionContext;
  contextOptions?: ContextOption[];
  onContextChange?: (next: CompanionContext) => void;
}) {
  const [thread, setThread] = useState<ThreadMessage[]>([
    {
      id: "greeting",
      role: "assistant",
      agent: "companion",
      text: "我是议小伴，只对你一个人说话，不会自动发送任何内容。不知道怎么开口、被人怼了、想查依据或看看判例，都可以直接问我——我给你的话术只会填进输入框，由你确认后再发。",
      suggestions: ["我不知道怎么开口", "帮我查一下政策依据", "看一个本小区的相似判例"],
    },
  ]);
  const [threadHydrated, setThreadHydrated] = useState(false);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [cardBusy, setCardBusy] = useState<string | null>(null);
  const [toolNotice, setToolNotice] = useState<string | null>(null);
  const [showPoints, setShowPoints] = useState(false);
  const [capabilitiesOpen, setCapabilitiesOpen] = useState(false);
  const [proactive, setProactive] = useState<ProactiveReminderState | null>(null);
  const [proactiveBusy, setProactiveBusy] = useState(false);
  const initialisedRef = useRef(false);
  const endRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [thread, busy]);

  // 刷新后恢复本次会话的聊天记录（仅当前标签页，不跨用户共享）
  useEffect(() => {
    try {
      const raw = window.sessionStorage.getItem(COMPANION_THREAD_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as unknown;
        if (Array.isArray(parsed)) {
          const restored = parsed.filter(
            (item): item is ThreadMessage =>
              Boolean(item) &&
              typeof item === "object" &&
              typeof (item as ThreadMessage).id === "string" &&
              ((item as ThreadMessage).role === "user" || (item as ThreadMessage).role === "assistant") &&
              typeof (item as ThreadMessage).text === "string"
          );
          if (restored.length > 0) setThread(restored);
        }
      }
    } catch {
      // 忽略存储异常，保持默认欢迎语
    }
    setThreadHydrated(true);
  }, []);

  useEffect(() => {
    if (!threadHydrated) return;
    try {
      window.sessionStorage.setItem(COMPANION_THREAD_KEY, JSON.stringify(thread.slice(-60)));
    } catch {
      // 忽略存储配额/隐私模式异常
    }
  }, [thread, threadHydrated]);

  // 第七十二阶段：主动接住只在关键节点私下提醒最多一次（带冷却），只停在确认卡
  useEffect(() => {
    let active = true;
    fetch("/api/agent/proactive", { cache: "no-store" })
      .then(async (response) => (response.ok ? await response.json() : null))
      .then((payload) => {
        if (!active) return;
        const reminder = payload?.reminder as ProactiveReminderState | null | undefined;
        if (reminder?.card) setProactive(reminder);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  async function handleProactive(action: "dismiss" | "acknowledge") {
    if (!proactive || proactiveBusy) return;
    setProactiveBusy(true);
    try {
      const payload = proactive.card.primary?.payload ?? {};
      await fetch("/api/agent/proactive", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          key: proactive.key,
          action,
          kind: proactive.kind,
          issue_id: typeof payload.issue_id === "string" ? payload.issue_id : undefined,
        }),
      });
      setProactive(null);
      setToolNotice(action === "dismiss" ? "已关闭这条提醒，之后不会重复打扰。" : "已确认。你可以继续在这里处理，小议不会自动对外发送。");
    } catch {
      // 本地失败也不自动重试推送
    } finally {
      setProactiveBusy(false);
    }
  }

  const whisper = useMemo(() => detectPersonalStruggle(draft, []), [draft]);

  async function send(text: string, fromTool = false) {
    const message = text.trim();
    if (!message || busy) return;
    const switchMatch = /^切到「(.+)」$/.exec(message);
    if (switchMatch) {
      const target = contextOptions.find((option) => option.label === switchMatch[1]);
      if (target) {
        onContextChange?.({ ...target });
        setDraft("");
        setThread((prev) => [
          ...prev,
          { id: `u-${Date.now()}`, role: "user", text: message },
          {
            id: `a-${Date.now() + 1}`,
            role: "assistant",
            agent: "companion",
            text: `【当前上下文：${target.label}】\n已切到「${target.label}」。接下来我只在这个上下文里帮你，不会混进别的议题，答案也需要你确认后再行动。`,
          },
        ]);
        return;
      }
    }
    // 第六十八阶段：同一时刻只回答当前上下文；命中别的议题时必须先问要不要切过去
    const crossTarget = detectCrossTopic(message, context, contextOptions);
    if (crossTarget) {
      setDraft("");
      if (!fromTool) setToolNotice(null);
      setThread((prev) => [
        ...prev,
        { id: `u-${Date.now()}`, role: "user", text: message },
        {
          id: `a-${Date.now() + 1}`,
          role: "assistant",
          agent: "companion",
          text: crossTopicReply(crossTarget, context),
          suggestions: [`切到「${crossTarget.label}」`],
        },
      ]);
      return;
    }
    setBusy(true);
    setDraft("");
    if (!fromTool) setToolNotice(null);
    setThread((prev) => [...prev, { id: `u-${Date.now()}`, role: "user", text: message }]);
    try {
      if (agentEntryEnabled()) {
        const startedAt = Date.now();
        const entry = await callAgentEntry({
          surface: "resident",
          source: "companion",
          text: message,
          context: { kind: context.kind, id: context.id, label: context.label },
        });
        const latencyMs = Date.now() - startedAt;
        if (entry) {
          const legacy = toLegacyReply(entry);
          setThread((prev) => [
            ...prev,
            {
              id: `a-${Date.now()}`,
              role: "assistant",
              agent: legacy.agent,
              text: legacy.text,
              cards: legacy.cards,
              suggestions: suggestionStrings(legacy.suggestions),
              clarifyQuestion: entry.clarify?.question ?? null,
              meta: { ...legacy.meta, source: legacy.source, latencyMs },
              retryText: message,
            },
          ]);
          return;
        }
      }
      const response = await fetch("/api/agent", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message,
          side: "resident",
          scene: "companion",
          context: { kind: context.kind, id: context.id, label: context.label },
        }),
      });
      const payload = (await response.json()) as {
        reply?: {
          agent: AgentId;
          text: string;
          cards?: ActionCard[];
          suggestions?: string[];
          source?: AgentReplySource;
          provider?: string;
          notice?: string | null;
          retryable?: boolean;
        };
        routing?: ThreadMessage["routing"];
        error?: string;
        message?: string;
      };
      if (!response.ok || !payload.reply) {
        throw new Error(payload.message ?? payload.error ?? "议小伴暂时没听清，稍后再试");
      }
      setThread((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: "assistant",
          agent: payload.reply!.agent,
          text: payload.reply!.text,
          cards: payload.reply!.cards ?? [],
          suggestions: payload.reply!.suggestions ?? [],
          source: payload.reply!.source,
          provider: payload.reply!.provider,
          notice: payload.reply!.notice ?? null,
          retryable: payload.reply!.retryable,
          retryText: message,
          routing: payload.routing,
        },
      ]);
    } catch (reason) {
      const failureText = reason instanceof Error ? reason.message : "议小伴暂时连不上，请稍后再试。";
      setThread((prev) => [
        ...prev,
        {
          id: `e-${Date.now()}`,
          role: "assistant",
          agent: "companion",
          text: failureText,
          source: "rule_fallback",
          notice: failureText,
          retryable: true,
          retryText: message,
        },
      ]);
    } finally {
      setBusy(false);
    }
  }

  // 能力层 tool 调用：案例库/判例库/积分/履约/合规模板都收进议小伴对话
  useEffect(() => {
    if (initialisedRef.current) return;
    initialisedRef.current = true;
    if (tool === "points") {
      setShowPoints(true);
      setToolNotice("积分商城已收进能力层，在下面直接兑换即可。");
      return;
    }
    const preset = tool ? TOOL_PROMPTS[tool] : undefined;
    if (preset) {
      setToolNotice(`小议已经把「${preset.label}」转给对应的智能体，正在查…`);
      void send(preset.prompt, true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tool]);

  function submit(event: FormEvent) {
    event.preventDefault();
    void send(draft);
  }

  async function confirmCard(card: ActionCard) {
    if (cardBusy) return;
    // 模板卡：把骨架填进输入框，等用户改成自己的话再发；绝不自动发送
    if (card.kind === "template" && Array.isArray(card.meta?.templates)) {
      const template = String((card.meta?.templates as unknown[])[0] ?? "");
      if (template) {
        setDraft(template);
        setToolNotice("骨架已经填进输入框，你可以改成自己的话再发送。");
      }
      return;
    }
    if (card.primary?.href && !card.primary?.action) {
      window.location.href = card.primary.href;
      return;
    }
    setCardBusy(card.id);
    try {
      const response = await fetch("/api/agent/action", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: card.primary?.action ?? "acknowledge",
          payload: {
            ...(card.primary?.payload ?? {}),
            card_id: card.id,
            agent: card.agent,
            kind: card.kind,
          },
        }),
      });
      if (response.ok) setToolNotice("已确认。");
    } catch {
      // 忽略网络错误
    } finally {
      setCardBusy(null);
    }
  }

  return (
    <div className="flex h-full min-h-0 flex-col" data-testid="companion-conversation">
      {/* 当前上下文：默认停在上一次上下文，可手动切换 */}
      <div
        data-testid="companion-context-bar"
        className="flex shrink-0 flex-wrap items-center gap-1.5 border-b border-orange-100 bg-orange-50/40 px-3 py-2 md:px-5"
      >
        <span
          data-testid="companion-context-pill"
          className="max-w-[60%] truncate rounded-full bg-white px-2.5 py-1 text-[11px] font-medium text-orange-800 ring-1 ring-orange-200"
        >
          当前上下文：{context.label}
        </span>
        <select
          data-testid="companion-context-select"
          aria-label="切换议小伴当前上下文"
          value={context.key}
          onChange={(event) => {
            const next = contextOptions.find((option) => option.key === event.target.value);
            if (next) onContextChange?.({ ...next });
          }}
          className="min-w-0 max-w-[58%] rounded-full border border-orange-200 bg-white px-2.5 py-1 text-[11px] text-stone-600 outline-none focus:border-orange-400"
        >
          {!contextOptions.some((option) => option.key === context.key) && (
            <option value={context.key}>{context.label}</option>
          )}
          {contextOptions.map((option) => (
            <option key={option.key} value={option.key}>
              {option.label}
            </option>
          ))}
        </select>
        <span className="text-[10px] text-stone-400">只回答当前上下文，不混议题</span>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-3 py-3 md:px-6" data-testid="companion-thread">
        <section className="space-y-3">
          {proactive && (
            <div data-testid="companion-proactive" className="flex items-start gap-2">
              <XiaoyiFace size={28} state="idle" className="mt-4" />
              <div className="min-w-0 max-w-[92%]">
                <div className="mb-1 flex flex-wrap items-center gap-1.5 text-[10px] text-stone-400">
                  <span className="rounded-full bg-orange-100 px-2 py-0.5 font-medium text-orange-800">仅你可见</span>
                  <span>议小伴主动提醒 · 最多一次</span>
                </div>
                <div className="rounded-2xl rounded-bl-sm border border-orange-200 bg-[#fffaf3] px-3.5 py-2.5 text-sm leading-6 text-stone-700 shadow-sm">
                  <p className="whitespace-pre-line break-words">{proactive.text}</p>
                </div>
                <div className="mt-2">
                  <AgentActionCard
                    card={proactive.card}
                    compact
                    busy={proactiveBusy}
                    onConfirm={() => void handleProactive("acknowledge")}
                    onAcknowledge={() => void handleProactive("dismiss")}
                  />
                </div>
                <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[10px] text-stone-400">
                  <span>{proactive.source_label}</span>
                </div>
              </div>
            </div>
          )}
          {thread.map((item) => (
            <div
              key={item.id}
              data-testid={item.id === "greeting" ? "companion-intro" : undefined}
              className={item.role === "user" ? "flex justify-end" : "flex items-start justify-start gap-2"}
            >
              {item.role === "assistant" && (
                <XiaoyiFace size={28} state={busy && item.id === thread[thread.length - 1]?.id ? "thinking" : "idle"} className="mt-4" />
              )}
              <div className={`min-w-0 max-w-[92%] ${item.role === "user" ? "order-1" : ""}`}>
                {item.role === "assistant" && (
                  <div className="mb-1 flex items-center gap-1.5 text-[10px] text-stone-400">
                    <span className="rounded-full bg-orange-50 px-2 py-0.5 font-medium text-orange-700">仅你可见</span>
                    <span>{AGENT_LABEL[item.agent ?? "companion"] ?? "议小伴"}</span>
                  </div>
                )}
                <div
                  className={
                    item.role === "user"
                      ? "rounded-2xl rounded-br-sm bg-[#0D9488] px-3.5 py-2.5 text-sm leading-6 text-white shadow-sm"
                      : "rounded-2xl rounded-bl-sm border border-orange-100 bg-white px-3.5 py-2.5 text-sm leading-6 text-stone-700 shadow-sm"
                  }
                >
                  <p className="whitespace-pre-line break-words">{item.text}</p>
                </div>
                {item.role === "assistant" && item.source && (
                  <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[10px]">
                    <span
                      data-testid="companion-reply-source"
                      className={`min-w-0 break-words leading-4 ${item.source === "rule_fallback" ? "text-amber-700" : "text-stone-400"}`}
                    >
                      {sourceLabel(item.source, item.provider)}
                      {item.notice ? ` · ${item.notice}` : ""}
                    </span>
                    {item.retryable && item.retryText && (
                      <button
                        type="button"
                        data-testid="companion-reply-retry"
                        onClick={() => void send(item.retryText ?? "")}
                        className="rounded-full border border-amber-300 bg-amber-50 px-2 py-0.5 text-[10px] font-medium text-amber-800 hover:bg-amber-100"
                      >
                        重试
                      </button>
                    )}
                  </div>
                )}
                {item.routing && (
                  <div
                    data-testid="companion-routing"
                    className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[10px] leading-4 text-stone-400"
                  >
                    {item.routing.intent_label && <span>意图：{item.routing.intent_label}</span>}
                    {item.routing.community_name && <span>· {item.routing.community_name}</span>}
                    {item.routing.context && <span>· 上下文：{item.routing.context}</span>}
                  </div>
                )}
                {item.cards && item.cards.length > 0 && (
                  <div className="mt-2 space-y-2">
                    {item.cards.map((card) => (
                      <AgentActionCard
                        key={card.id}
                        card={card}
                        compact
                        busy={cardBusy === card.id}
                        onConfirm={confirmCard}
                        onAcknowledge={confirmCard}
                      />
                    ))}
                  </div>
                )}
                {(capabilitiesOpen || item.clarifyQuestion) &&
                  item.suggestions &&
                  item.suggestions.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {item.clarifyQuestion && (
                        <p className="w-full text-[11px] leading-4 text-stone-500">{item.clarifyQuestion}</p>
                      )}
                      {item.suggestions.map((suggestion) => (
                        <button
                          key={suggestion}
                          type="button"
                          onClick={() => void send(suggestion)}
                          className="rounded-full border border-orange-200 bg-orange-50/60 px-2.5 py-1 text-[11px] text-orange-800 transition hover:bg-orange-100"
                        >
                          {suggestion}
                        </button>
                      ))}
                    </div>
                  )}
                {item.role === "assistant" && item.meta && (
                  <p
                    data-testid="companion-entry-meta"
                    title={item.meta.steps.map((step) => step.summary).join("\n")}
                    className="mt-1 text-[11px] text-black/40"
                  >
                    {entryMetaLabel(item.agent, item.meta)}
                  </p>
                )}
              </div>
            </div>
          ))}
          {busy && (
            <div className="flex items-start justify-start gap-2">
              <XiaoyiFace size={28} state="thinking" className="mt-1" />
              <div className="rounded-2xl rounded-bl-sm border border-orange-100 bg-white px-3.5 py-2.5 text-xs text-stone-400 shadow-sm">
                议小伴正在想一想…
              </div>
            </div>
          )}
          <div ref={endRef} />
        </section>

        {showPoints && (
          <div className="mt-4">
            <PointsToolCard />
          </div>
        )}

        {toolNotice && (
          <p className="mt-3 rounded-xl bg-teal-50 px-3 py-2 text-[11px] leading-5 text-teal-900">{toolNotice}</p>
        )}

        {whisper && (
          <section
            data-testid="companion-whisper"
            className="mt-3 rounded-2xl border border-amber-200 bg-amber-50/70 p-3 shadow-sm"
          >
            <div className="flex items-center gap-1.5 text-[10px] text-amber-800">
              <span className="rounded-full bg-white px-2 py-0.5 font-medium">议小伴私下递话</span>
              <span>仅你可见 · 不会自动发送</span>
            </div>
            <p className="mt-1.5 text-sm font-medium text-stone-900">{whisper.title}</p>
            <p className="mt-1 text-[11px] leading-5 text-stone-600">{whisper.whisper}</p>
            <div className="mt-2 space-y-1.5">
              {whisper.templates.map((template, index) => (
                <button
                  key={index}
                  type="button"
                  onClick={() => setDraft(template)}
                  className="block w-full rounded-xl bg-white px-2.5 py-2 text-left text-[11px] leading-5 text-stone-700 ring-1 ring-amber-100 transition hover:bg-amber-50"
                >
                  {template}
                </button>
              ))}
            </div>
          </section>
        )}
      </div>

      <div
        className="shrink-0 border-t border-orange-100 bg-[#fffbf5]/95 px-3 py-2 backdrop-blur"
        data-testid="companion-composer"
      >
        <div className="mb-1.5 flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            data-testid="companion-capabilities-toggle"
            aria-expanded={capabilitiesOpen}
            onClick={() => setCapabilitiesOpen((prev) => !prev)}
            className="rounded-full border border-orange-200 bg-white px-2.5 py-1 text-[11px] text-stone-500 transition hover:border-orange-400 hover:text-orange-700"
          >
            {capabilitiesOpen ? "收起小议能力层 ▴" : "展开小议能力层（查依据 / 看判例 / 我的履约…）▾"}
          </button>
        </div>
        {capabilitiesOpen && (
          <div className="mb-1.5 flex gap-1.5 overflow-x-auto pb-0.5" data-testid="companion-capabilities">
            {QUICK_CHIPS.map((chip) => (
              <button
                key={chip.label}
                type="button"
                onClick={() => void send(chip.prompt)}
                className="shrink-0 rounded-full border border-orange-200 bg-white px-2.5 py-1 text-[11px] text-stone-600 transition hover:border-orange-400 hover:text-orange-700"
              >
                {chip.label}
              </button>
            ))}
          </div>
        )}
        <form onSubmit={submit} className="flex items-end gap-2">
          <input
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            placeholder="直接说事：搬离 / 发起议题 / 查依据 / 问判例 / 调解话术…"
            maxLength={500}
            data-testid="companion-input"
            className="min-w-0 flex-1 rounded-2xl border border-orange-200 bg-white px-3.5 py-2.5 text-sm outline-none placeholder:text-stone-400 focus:border-orange-400"
          />
          <button
            type="submit"
            disabled={busy || !draft.trim()}
            data-testid="companion-send"
            className="shrink-0 whitespace-nowrap rounded-2xl bg-[#0D9488] px-3.5 py-2.5 text-sm font-medium text-white transition hover:bg-teal-700 disabled:bg-stone-300"
          >
            让小议接住
          </button>
        </form>
      </div>
    </div>
  );
}
