"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { AppNav } from "@/components/app-nav";
import { AgentActionCard } from "@/components/agent/action-card";
import type { ActionCard } from "@/lib/agent-router";
import { AGENT_PROFILES } from "@/lib/agent-router";
import {
  agentEntryEnabled,
  callAgentEntry,
  toLegacyReply,
  type LegacyEntryMeta,
} from "@/lib/agent-entry-client";
import { sourceLabel, type AgentReplySource } from "@/lib/agent-source";
import { XiaoyiFace } from "@/components/room/xiaoyi-mascot";

interface ThreadItem {
  id: string;
  role: "user" | "assistant";
  text: string;
  agent?: ActionCard["agent"];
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
  };
}

function entryMetaLabel(agent: string | undefined, meta: NonNullable<ThreadItem["meta"]>): string {
  const name = AGENT_PROFILES[(agent ?? "director") as keyof typeof AGENT_PROFILES]?.name ?? "主任智能体";
  const route = meta.source === "rule" ? "规则路由" : `模型判定 ${meta.confidence.toFixed(2)}`;
  const latency = typeof meta.latencyMs === "number" ? ` · ${meta.latencyMs}ms` : "";
  return `${name} · ${route}${latency}`;
}

function suggestionStrings(suggestions: Array<string | { question: string; options: string[] }>): string[] {
  return suggestions.flatMap((item) => (typeof item === "string" ? [item] : item.options));
}

const CONSOLE_THREAD_KEY = "yijian.console.thread.v1";

const STAGE_LABEL: Record<string, string> = {
  DRAFT: "发起",
  FRAMING: "塑形",
  POSITIONING: "立场",
  HYBRIDIZING: "方案",
  CONSOLIDATING: "固化",
  PAUSED: "暂停",
  PAUSED_REPORT: "报告",
  CLOSED: "结案",
};

const SUGGESTIONS = [
  "今天有什么要处理的？",
  "哪些议题静默了？",
  "有逾期履约吗？",
  "有红线或待核实的吗？",
];

const TOOL_LINKS: Array<{ label: string; href: string; hint: string }> = [
  { label: "主任指挥中心（旧版）", href: "/console/admin", hint: "原 AI 指挥中心" },
  { label: "议题池", href: "/console/admin?tab=issues", hint: "进行中 / 归档 / 重启" },
  { label: "知识审核", href: "/console/admin?tab=kb", hint: "新知识入库审核" },
  { label: "社区设置", href: "/console/admin?tab=community", hint: "公告 / 简介 / 标签" },
  { label: "积分商城", href: "/console/admin?tab=points", hint: "奖品与核销" },
  { label: "系统设置", href: "/console/admin?tab=settings", hint: "小区 / 模型 / 通知" },
  { label: "成效与战报", href: "/console/admin?tab=effectiveness", hint: "共识率 / 战报长图" },
  { label: "健康巡检", href: "/console/admin?tab=cockpit", hint: "社区健康驾驶舱" },
  { label: "全息大屏", href: "/console/dashboard", hint: "会议室投屏" },
  { label: "关怀雷达", href: "/console/care", hint: "走访清单" },
  { label: "交接报告", href: "/console/handover", hint: "新主任避坑指南" },
  { label: "微年鉴", href: "/console/yearbook", hint: "年度社区记忆" },
  { label: "本小区判例库", href: "/console/precedents", hint: "判例核实" },
  { label: "街道只读", href: "/console/street", hint: "只读视图与授权" },
  { label: "社区报告", href: "/console/report", hint: "导出与汇报" },
];

export default function ConsoleHomePage() {
  const [access, setAccess] = useState<"checking" | "ok" | "denied">("checking");
  const [communityGate, setCommunityGate] = useState<{
    status: string;
    needs_community: boolean;
    community_name: string | null;
  } | null>(null);
  const [cards, setCards] = useState<ActionCard[]>([]);
  const [cardsLoading, setCardsLoading] = useState(true);
  const [communityEmpty, setCommunityEmpty] = useState(false);
  const [thread, setThread] = useState<ThreadItem[]>([]);
  const [threadHydrated, setThreadHydrated] = useState(false);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [cardBusy, setCardBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [silent, setSilent] = useState<{
    total: number;
    reminder: string;
    buildings: Array<{ building: string; count: number }>;
  } | null>(null);
  const [recentIssues, setRecentIssues] = useState<
    Array<{ id: string; title: string; current_stage?: string | null; updated_at?: string | null }>
  >([]);
  const [recentIssuesLoading, setRecentIssuesLoading] = useState(true);
  const endRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let active = true;
    Promise.all([
      fetch("/api/session", { cache: "no-store" })
        .then(async (response) => (response.ok ? await response.json() : null))
        .catch(() => null),
      fetch("/api/community/membership", { cache: "no-store" })
        .then(async (response) => (response.ok ? await response.json() : null))
        .catch(() => null),
    ])
      .then(([session, membership]) => {
        if (!active) return;
        const role = session?.logged_in ? (session.user?.role as string | undefined) : undefined;
        const management = role === "admin" || role === "facilitator" || role === "committee";
        setAccess(management ? "ok" : "denied");
        if (membership) {
          setCommunityGate({
            status: typeof membership.status === "string" ? membership.status : "none",
            needs_community: Boolean(membership.needs_community),
            community_name: typeof membership.community_name === "string" ? membership.community_name : null,
          });
        }
      })
      .catch(() => {
        if (active) setAccess("denied");
      });
    return () => {
      active = false;
    };
  }, []);

  const loadCards = useCallback(async () => {
    setCardsLoading(true);
    try {
      const response = await fetch("/api/agent?side=management", { cache: "no-store" });
      const payload = (await response.json()) as {
        cards?: ActionCard[];
        empty?: boolean;
        error?: string;
        message?: string;
      };
      if (!response.ok) throw new Error(payload.message ?? payload.error ?? "行动卡片加载失败");
      setCards(payload.cards ?? []);
      setCommunityEmpty(Boolean(payload.empty));
    } catch (reason) {
      setNotice(reason instanceof Error ? reason.message : "行动卡片加载失败");
    } finally {
      setCardsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (access === "ok") void loadCards();
  }, [access, loadCards]);

  // 第七十二阶段：首屏只留“此刻需要你做什么 + 最近动态”
  useEffect(() => {
    if (access !== "ok") return;
    let active = true;
    fetch("/api/issues", { cache: "no-store" })
      .then(async (response) => (response.ok ? await response.json() : null))
      .then((payload) => {
        if (!active || !payload) return;
        const list = Array.isArray(payload.issues) ? payload.issues : [];
        setRecentIssues(
          list
            .slice()
            .sort((a: { updated_at?: string | null }, b: { updated_at?: string | null }) =>
              new Date(b.updated_at ?? 0).getTime() - new Date(a.updated_at ?? 0).getTime()
            )
            .slice(0, 3)
        );
      })
      .catch(() => null)
      .finally(() => {
        if (active) setRecentIssuesLoading(false);
      });
    return () => {
      active = false;
    };
  }, [access]);

  // T3 沉默者代表：只在主任台提醒人数，不公开点名
  useEffect(() => {
    if (access !== "ok") return;
    let active = true;
    fetch("/api/console/silent-members", { cache: "no-store" })
      .then(async (response) => (response.ok ? await response.json() : null))
      .then((payload) => {
        if (active && payload) {
          setSilent({
            total: Number(payload.total) || 0,
            reminder: String(payload.reminder ?? ""),
            buildings: Array.isArray(payload.buildings) ? payload.buildings : [],
          });
        }
      })
      .catch(() => null);
    return () => {
      active = false;
    };
  }, [access]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [thread, busy]);

  // 刷新后恢复本次会话的主任台对话（仅当前标签页）
  useEffect(() => {
    try {
      const raw = window.sessionStorage.getItem(CONSOLE_THREAD_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as unknown;
        if (Array.isArray(parsed)) {
          const restored = parsed.filter(
            (item): item is ThreadItem =>
              Boolean(item) &&
              typeof item === "object" &&
              typeof (item as ThreadItem).id === "string" &&
              ((item as ThreadItem).role === "user" || (item as ThreadItem).role === "assistant") &&
              typeof (item as ThreadItem).text === "string"
          );
          if (restored.length > 0) setThread(restored.slice(-60));
        }
      }
    } catch {
      // 忽略存储异常
    }
    setThreadHydrated(true);
  }, []);

  useEffect(() => {
    if (!threadHydrated) return;
    try {
      window.sessionStorage.setItem(CONSOLE_THREAD_KEY, JSON.stringify(thread.slice(-60)));
    } catch {
      // 忽略存储配额/隐私模式异常
    }
  }, [thread, threadHydrated]);

  async function send(text: string) {
    const message = text.trim();
    if (!message || busy) return;
    setBusy(true);
    setInput("");
    setNotice(null);
    setThread((prev) => [...prev, { id: `u-${Date.now()}`, role: "user", text: message }]);
    try {
      if (agentEntryEnabled()) {
        const startedAt = Date.now();
        const entry = await callAgentEntry({ surface: "management", source: "console", text: message });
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
          side: "management",
          context: { kind: "community", id: "community", label: "主任台" },
        }),
      });
      const payload = (await response.json()) as {
        reply?: {
          text: string;
          cards?: ActionCard[];
          suggestions?: string[];
          source?: AgentReplySource;
          provider?: string;
          notice?: string | null;
          retryable?: boolean;
        };
        routing?: ThreadItem["routing"];
        error?: string;
        message?: string;
      };
      if (!response.ok || !payload.reply) {
        throw new Error(payload.message ?? payload.error ?? "主任智能体没听清，请稍后再试");
      }
      setThread((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: "assistant",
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
      const failureText = reason instanceof Error ? reason.message : "主任智能体暂时连不上，请稍后再试。";
      setThread((prev) => [
        ...prev,
        {
          id: `e-${Date.now()}`,
          role: "assistant",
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

  function submit(event: FormEvent) {
    event.preventDefault();
    void send(input);
  }

  async function confirmCard(card: ActionCard) {
    if (cardBusy) return;
    // 链接型确认卡：确认后跳转到对应工具页
    if (card.primary?.href) {
      window.location.href = card.primary.href;
      return;
    }
    setCardBusy(card.id);
    setNotice(null);
    try {
      const action = card.primary?.action ?? "acknowledge";
      const response = await fetch("/api/agent/action", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action,
          payload: {
            ...(card.primary?.payload ?? {}),
            card_id: card.id,
            agent: card.agent,
            kind: card.kind,
          },
        }),
      });
      const payload = (await response.json()) as { ok?: boolean; error?: string; message?: string };
      if (!response.ok) throw new Error(payload.message ?? payload.error ?? "确认失败");
      setNotice(
        action === "confirm_nudge"
          ? "已确认并发出提醒：以“小议”身份进入对应议题，居民会收到通知。"
          : "已确认。"
      );
      setCards((prev) => prev.filter((item) => item.id !== card.id));
      setThread((prev) =>
        prev.map((item) => ({
          ...item,
          cards: item.cards?.filter((child) => child.id !== card.id),
        }))
      );
      if (action === "confirm_nudge") void loadCards();
    } catch (reason) {
      setNotice(reason instanceof Error ? reason.message : "确认失败");
    } finally {
      setCardBusy(null);
    }
  }

  // 第六十四阶段：只突出最优先 1 张行动卡，其余折叠为“今日另外 N 项待处理，展开查看”
  const [topCard, ...moreCards] = cards;

  // 第七十一阶段：未选小区 / 待审批的新用户，先给出明确引导与可点击入口
  if (communityGate && (communityGate.needs_community || communityGate.status !== "joined")) {
    const pending = communityGate.status === "pending";
    return (
      <>
        <AppNav mobileHidden={false} />
        <main className="mx-auto max-w-md px-4 py-16 text-center" data-testid="console-community-gate">
          <h1 className="text-xl font-semibold text-stone-900">
            {pending ? "申请待管理员审批" : "先选择 / 申请加入小区"}
          </h1>
          <p className="mt-2 text-sm leading-6 text-stone-500">
            {pending
              ? `你申请加入的「${communityGate.community_name || "小区"}」还在等管理员审批，通过后才能使用主任台与全息大屏。`
              : "你还没有选择小区。先搜索并申请加入小区（或申请创建新小区），通过审批后才能使用主任台、行动卡与大屏。"}
          </p>
          <div className="mt-5 flex justify-center gap-2">
            <Link
              href="/messages?c=community"
              data-testid="console-gate-link"
              className="rounded-full bg-orange-600 px-4 py-2 text-sm text-white"
            >
              {pending ? "查看审批状态 →" : "去选择 / 申请加入小区 →"}
            </Link>
            <Link href="/messages?c=companion" className="rounded-full border border-orange-200 bg-white px-4 py-2 text-sm text-orange-800">
              问议小伴
            </Link>
          </div>
        </main>
      </>
    );
  }

  if (access === "denied") {
    return (
      <>
        <AppNav mobileHidden={false} />
        <main className="mx-auto max-w-md px-4 py-16 text-center" data-testid="console-denied">
          <h1 className="text-xl font-semibold text-stone-900">这里是居委会 / 主持人的主任台</h1>
          <p className="mt-2 text-sm leading-6 text-stone-500">
            你的账号是居民身份。回到会话列表，或去议小伴那里问问题、查依据。
          </p>
          <div className="mt-5 flex justify-center gap-2">
            <Link href="/messages" className="rounded-full bg-orange-600 px-4 py-2 text-sm text-white">
              回会话列表
            </Link>
            <Link href="/messages?c=companion" className="rounded-full border border-orange-200 bg-white px-4 py-2 text-sm text-orange-800">
              问议小伴
            </Link>
          </div>
        </main>
      </>
    );
  }

  return (
    <>
      <AppNav mobileHidden={false} />
      <main className="mx-auto w-full max-w-5xl px-3 pb-16 pt-4 md:px-4 md:pt-6">
        {/* 页面顶部只保留：一句话输入框 + 最优先行动卡；旧四格统计与旧 Tab 条不再重复出现 */}
        <header className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <XiaoyiFace size={30} state="idle" />
              <h1 className="text-lg font-bold text-stone-900 md:text-xl">主任台</h1>
            </div>
            <p className="text-[11px] text-stone-500">T1 主任台助手 · 一句话吩咐 · 今日只突出最优先 1 张行动卡 · 动作必须经你确认</p>
            <p data-testid="stats-scope" className="mt-0.5 text-[10px] text-stone-400">
              统计范围：{communityGate?.community_name ?? "当前小区"} · 累计（全部历史）
            </p>
          </div>
          <Link
            href="/console/dashboard"
            className="shrink-0 rounded-full border border-teal-200 bg-white px-3 py-1.5 text-[11px] font-medium text-teal-800 transition hover:bg-teal-50"
          >
            全息大屏 →
          </Link>
        </header>

        {/* 主任一句话输入 */}
        <section className="mt-4 rounded-3xl border border-orange-100 bg-white p-3 shadow-sm md:p-5" data-testid="director-input">
          <form onSubmit={submit} className="flex items-center gap-2">
            <input
              value={input}
              onChange={(event) => setInput(event.target.value)}
              maxLength={300}
              data-testid="director-input-field"
              placeholder="直接说人话：催办 / 审红线 / 查依据 / 问判例 / 调解话术 / 沉默者关怀…"
              className="min-w-0 flex-1 rounded-full border border-orange-200 bg-[#fffbf5] px-3.5 py-2.5 text-sm outline-none placeholder:text-stone-400 focus:border-orange-400"
            />
            <button
              type="submit"
              disabled={busy || !input.trim()}
              data-testid="director-send"
              className="shrink-0 whitespace-nowrap rounded-full bg-[#FF7A45] px-4 py-2.5 text-sm font-medium text-white transition hover:bg-[#ff8a5c] disabled:bg-stone-300"
            >
              {busy ? "处理中…" : "帮我处理"}
            </button>
          </form>
          <details className="mt-2" data-testid="director-capabilities">
            <summary className="inline-flex cursor-pointer list-none items-center rounded-full border border-orange-200 bg-orange-50/60 px-2.5 py-1 text-[11px] text-orange-800">
              展开小议能力层（常用说法）▾
            </summary>
            <div className="mt-1.5 flex gap-1.5 overflow-x-auto pb-0.5">
              {SUGGESTIONS.map((item) => (
                <button
                  key={item}
                  type="button"
                  onClick={() => void send(item)}
                  className="shrink-0 rounded-full border border-orange-200 bg-white px-2.5 py-1 text-[11px] text-orange-800 transition hover:bg-orange-100"
                >
                  {item}
                </button>
              ))}
            </div>
          </details>
        </section>

        {notice && (
          <p className="mt-3 rounded-xl bg-teal-50 px-3 py-2 text-xs text-teal-900" data-testid="director-notice">
            {notice}
          </p>
        )}

        {silent && (
          <section
            data-testid="console-silent-card"
            className="mt-3 rounded-2xl border border-amber-100 bg-amber-50/50 px-3 py-2.5"
          >
            <p className="text-[11px] font-medium text-amber-900">
              沉默者代表（T3） · {silent.reminder}
            </p>
            {silent.buildings.length > 0 && (
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {silent.buildings.map((item) => (
                  <span key={item.building} className="rounded-full bg-white px-2 py-0.5 text-[10px] text-amber-900 ring-1 ring-amber-100">
                    {item.building} {item.count} 位未发声
                  </span>
                ))}
              </div>
            )}
            <p className="mt-1 text-[10px] text-stone-400">只在主任台显示人数，不公开点名；如需关心请私下走访。</p>
          </section>
        )}

        {thread.length > 0 && (
          <section className="mt-4 space-y-2.5" data-testid="director-thread">
            {thread.map((item) => (
              <div key={item.id} className={item.role === "user" ? "flex justify-end" : "flex justify-start gap-2"}>
                {item.role === "assistant" && <XiaoyiFace size={26} state="idle" className="mt-4" />}
                <div className="min-w-0 max-w-[94%]">
                  <div
                    className={
                      item.role === "user"
                        ? "rounded-2xl rounded-br-sm bg-[#123f3b] px-3.5 py-2.5 text-sm leading-6 text-white"
                        : "rounded-2xl rounded-bl-sm border border-orange-100 bg-white px-3.5 py-2.5 text-sm leading-6 text-stone-700 shadow-sm"
                    }
                  >
                    <p className="whitespace-pre-line break-words">{item.text}</p>
                  </div>
                  {item.role === "assistant" && item.source && (
                    <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[10px]">
                      <span
                        data-testid="director-reply-source"
                        className={item.source === "rule_fallback" ? "text-amber-700" : "text-stone-400"}
                      >
                        {sourceLabel(item.source, item.provider)}
                        {item.notice ? ` · ${item.notice}` : ""}
                      </span>
                      {item.retryable && item.retryText && (
                        <button
                          type="button"
                          data-testid="director-reply-retry"
                          onClick={() => void send(item.retryText ?? "")}
                          className="rounded-full border border-amber-300 bg-amber-50 px-2 py-0.5 text-[10px] font-medium text-amber-800 hover:bg-amber-100"
                        >
                          重试
                        </button>
                      )}
                    </div>
                  )}
                  {item.role === "assistant" && item.routing && (
                    <p data-testid="director-routing" className="mt-1 flex flex-wrap gap-x-1.5 text-[10px] leading-4 text-stone-400">
                      {item.routing.intent_label && <span>意图：{item.routing.intent_label}</span>}
                      {item.routing.community_name && <span>· {item.routing.community_name}</span>}
                      {item.routing.context && <span>· 上下文：{item.routing.context}</span>}
                    </p>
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
                  {item.suggestions && item.suggestions.length > 0 && (
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {item.clarifyQuestion && (
                        <p className="w-full text-[11px] leading-4 text-stone-500">{item.clarifyQuestion}</p>
                      )}
                      {item.suggestions.map((suggestion) => (
                        <button
                          key={suggestion}
                          type="button"
                          onClick={() => void send(suggestion)}
                          className="rounded-full border border-orange-200 bg-white px-2.5 py-1 text-[11px] text-orange-800 hover:bg-orange-50"
                        >
                          {suggestion}
                        </button>
                      ))}
                    </div>
                  )}
                  {item.role === "assistant" && item.meta && (
                    <p
                      data-testid="director-entry-meta"
                      title={item.meta.steps.map((step) => step.summary).join("\n")}
                      className="mt-1 text-[11px] text-black/40"
                    >
                      {entryMetaLabel(item.agent, item.meta)}
                    </p>
                  )}
                </div>
              </div>
            ))}
            <div ref={endRef} />
          </section>
        )}

        {/* 今日行动卡片 */}
        <section className="mt-5" data-testid="director-cards">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-stone-900 md:text-base">今日行动卡片</h2>
              <p className="text-[11px] text-stone-500">逾期履约、静默议题、红线合规、待核实与谈拢卡确认，按紧急程度排序。</p>
            </div>
            <button
              type="button"
              onClick={() => void loadCards()}
              disabled={cardsLoading}
              className="shrink-0 rounded-full border border-orange-200 bg-white px-3 py-1.5 text-[11px] text-orange-800 hover:bg-orange-50 disabled:opacity-50"
            >
              {cardsLoading ? "刷新中…" : "刷新"}
            </button>
          </div>

          {cardsLoading && cards.length === 0 && (
            <p className="mt-3 text-xs text-stone-400">主任智能体正在巡一遍社区…</p>
          )}
          {!cardsLoading && cards.length === 0 && communityEmpty && (
            <div
              data-testid="director-empty-community"
              className="mt-3 rounded-2xl border border-dashed border-orange-200 bg-orange-50/40 p-4 text-xs leading-5 text-stone-600"
            >
              <p className="font-medium text-stone-800">本小区还没有数据，先建立社区信息 / 发起第一个议题。</p>
              <div className="mt-2 flex flex-wrap gap-2">
                <Link
                  href="/console/admin?tab=community"
                  className="rounded-full bg-orange-600 px-3 py-1 text-[11px] font-medium text-white"
                >
                  建立社区信息
                </Link>
                <Link
                  href="/messages?c=community"
                  className="rounded-full border border-orange-200 bg-white px-3 py-1 text-[11px] text-orange-800"
                >
                  去大群发起第一个议题
                </Link>
              </div>
            </div>
          )}
          {!cardsLoading && cards.length === 0 && !communityEmpty && (
            <p className="mt-3 rounded-2xl border border-dashed border-stone-200 bg-white p-4 text-xs leading-5 text-stone-500">
              今天没有需要处理的行动卡，社区运行平稳。有新情况主任智能体会第一时间推给您。
            </p>
          )}
          {topCard && (
            <div
              data-testid="director-top-card"
              className="mt-3 rounded-3xl bg-gradient-to-br from-orange-50/70 via-white to-teal-50/40 p-1.5 ring-1 ring-orange-200/80"
            >
              <p className="px-2 pb-1 pt-1 text-[10px] font-medium tracking-wide text-orange-700">
                最优先 · 先处理这一张
              </p>
              <AgentActionCard
                card={topCard}
                busy={cardBusy === topCard.id}
                onConfirm={confirmCard}
                onAcknowledge={confirmCard}
              />
            </div>
          )}
          {moreCards.length > 0 && (
            <details
              data-testid="director-more-cards"
              className="mt-3 rounded-3xl border border-stone-200 bg-white/85 p-3 shadow-sm"
            >
              <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-xs font-medium text-stone-700">
                <span>今日另外 {moreCards.length} 项待处理，展开查看</span>
                <span className="text-[10px] text-stone-400">默认折叠</span>
              </summary>
              <div className="mt-3 grid gap-3 md:grid-cols-2">
                {moreCards.map((card) => (
                  <AgentActionCard
                    key={card.id}
                    card={card}
                    busy={cardBusy === card.id}
                    onConfirm={confirmCard}
                    onAcknowledge={confirmCard}
                  />
                ))}
              </div>
            </details>
          )}
        </section>

        {/* 最近动态：首屏只留“此刻需要你做什么 + 最近动态” */}
        <section className="mt-5 rounded-3xl border border-stone-200 bg-white/85 p-3 shadow-sm" data-testid="director-recent">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-stone-900">最近动态</h2>
            <Link href="/console/admin?tab=issues" className="text-[11px] font-medium text-orange-700 hover:underline">
              看全部议题 →
            </Link>
          </div>
          {recentIssuesLoading ? (
            <p
              data-testid="director-recent-loading"
              className="mt-2 rounded-xl bg-stone-50 px-2.5 py-2 text-[11px] text-stone-400"
            >
              正在加载最近动态…
            </p>
          ) : recentIssues.length === 0 ? (
            <p className="mt-2 rounded-xl bg-stone-50 px-2.5 py-2 text-[11px] text-stone-400">最近还没有议题动态。</p>
          ) : (
            <ul className="mt-2 space-y-1.5">
              {recentIssues.map((issue) => (
                <li key={issue.id}>
                  <Link
                    href={`/messages?c=${issue.id}`}
                    className="flex items-center justify-between gap-2 rounded-xl bg-orange-50/40 px-2.5 py-2 transition hover:bg-orange-50"
                  >
                    <span className="min-w-0 flex-1 truncate text-[11px] font-medium text-stone-800">{issue.title}</span>
                    <span className="shrink-0 rounded-full bg-white px-2 py-0.5 text-[10px] text-orange-700 ring-1 ring-orange-100">
                      {STAGE_LABEL[issue.current_stage ?? ""] ?? "进行中"}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* 工具层：默认折叠为一行按钮，点开后才展示旧 Tab 与治理工具 */}
        <details className="mt-6" data-testid="console-tools">
          <summary className="inline-flex w-fit cursor-pointer list-none items-center gap-2 rounded-full border border-stone-200 bg-white px-4 py-2 text-xs font-medium text-stone-700 shadow-sm transition hover:border-orange-300 hover:bg-orange-50/40">
            <span>工具层 · 旧 Tab 与治理工具</span>
            <span className="text-[10px] text-stone-400">点开查看全部 {TOOL_LINKS.length} 个工具</span>
          </summary>
          <div className="mt-3 rounded-3xl border border-stone-200 bg-white/85 p-4 shadow-sm">
            <p className="text-[11px] leading-5 text-stone-500">
              前台不再堆功能入口，这些工具都保留为后台能力；日常请优先用一句话输入和行动卡片。
            </p>
            <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {TOOL_LINKS.map((tool) => (
                <Link
                  key={tool.href}
                  href={tool.href}
                  className="rounded-2xl border border-stone-200 bg-white px-3 py-2 transition hover:border-orange-300 hover:bg-orange-50/40"
                >
                  <span className="block truncate text-xs font-medium text-stone-800">{tool.label}</span>
                  <span className="block truncate text-[10px] text-stone-400">{tool.hint}</span>
                </Link>
              ))}
            </div>
          </div>
        </details>
      </main>
    </>
  );
}
