"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { XiaoyiFace } from "@/components/room/xiaoyi-mascot";
import { AgentActionCard } from "@/components/agent/action-card";
import { useKeyboardOffset } from "@/lib/use-keyboard-offset";
import { useSpeech } from "@/lib/use-speech";
import { useHoldToTalk } from "@/lib/use-hold-to-talk";
import { callAgentEntry } from "@/lib/agent-entry-client";
import { receiveGuest, type GuestReply } from "@/lib/guest-reception";
import { CaseTicket } from "@/components/service/case-ticket";
import { HandoffTicket } from "@/components/service/handoff-ticket";
import type { ActionCard } from "@/lib/agent-router";
import { createGuestCase, readGuestCase, saveResumeCase, type GuestCase } from "@/lib/service-case";
import {
  getWaiterProfile,
  greetingForScene,
  sceneForLocation,
  sceneLabel,
  serviceWaiterFor,
  shouldShowServiceDock,
  type WaiterId,
} from "@/lib/agent-persona";
import { restateHandoff, type ServiceHandoff } from "@/lib/service-relay";
import {
  NUDGE_IDLE_MS,
  createNudgeState,
  markNudged,
  nudgeLine,
  shouldNudge,
  type NudgeState,
  type NudgeTrigger,
} from "@/lib/service-nudge";
import { pickRevisit, type RevisitHint } from "@/lib/service-revisit";
import { voiceInputHint } from "@/lib/voice-fallback";
import { browserUiActionEnv, runUiAction } from "@/lib/ui-actions";

interface Turn {
  id: string;
  role: "guest" | "waiter";
  text: string;
  reply?: GuestReply;
  /** 兼容旧持久化：只有卡片标题 */
  cards?: string[];
  cardsData?: ActionCard[];
  /** 实际说话的服务员（与当前服务员不同则标注） */
  waiter?: WaiterId;
  /** 旧版本持久化字段 */
  handledBy?: WaiterId;
  /** 是否为交接后的复述 */
  handoff?: boolean;
}

interface Completion {
  kind: "done" | "confirmed";
  label: string;
  detail: string;
  href?: string;
}

const MANAGEMENT_ROLES = new Set(["admin", "facilitator", "committee"]);

const GUEST_QUICK = ["先看看公开议题", "我住在本小区", "先体验一下"];
const MEMBER_QUICK = ["今天有什么要处理的？", "我想发起议题", "查依据"];
const TURNS_KEY = "yijian.service.turns.v1";

const CONFIRM_TARGET = "service-confirm-card";

/**
 * 全局服务窗：任何页面都能出现的当前服务员。
 *
 * - 与 GlobalGuide 去重：GlobalGuide 已不在根布局渲染，全站只保留这一个悬浮入口；
 * - /issue/* 点击后直达议题页现有小议抽屉，不另造第三套对话；
 * - 未登录只走本地接待规则与公开链接；登录后走 callAgentEntry（source=service），
 *   按真实场景换岗并显示交接票；所有写入仍停在确认卡，权限以服务端为准。
 */
export function AgentServiceLayer() {
  const pathname = usePathname() ?? "/";
  const keyboardOffset = useKeyboardOffset();
  const speech = useSpeech();

  // /kb 会重定向到 /messages?tool=kb，这里读出 tool 才能让服务员跟着「正在办的事」走
  const [tool, setTool] = useState<string | null>(null);
  useEffect(() => {
    try {
      setTool(new URLSearchParams(window.location.search).get("tool"));
    } catch {
      setTool(null);
    }
  }, [pathname]);

  const scene = sceneForLocation(pathname, tool);
  const dockVisible = shouldShowServiceDock(pathname);

  const [sessionReady, setSessionReady] = useState(false);
  const [loggedIn, setLoggedIn] = useState(false);
  const [management, setManagement] = useState(false);
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [caseInfo, setCaseInfo] = useState<GuestCase | null>(null);
  // 本次会话的交接票与换岗后的服务员
  const [relay, setRelay] = useState<ServiceHandoff | null>(null);
  const [relayWaiter, setRelayWaiter] = useState<WaiterId | null>(null);
  const [nudge, setNudge] = useState<string | null>(null);
  const [completed, setCompleted] = useState<Completion | null>(null);
  const [revisit, setRevisit] = useState<RevisitHint | null>(null);
  const [revisitClosed, setRevisitClosed] = useState(false);
  const [cardBusy, setCardBusy] = useState<string | null>(null);
  const router = useRouter();
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const counterRef = useRef(0);
  const nudgeStateRef = useRef<NudgeState>(createNudgeState());
  const lastActionRef = useRef(Date.now());

  // 刷新后保留对话（服务连续性），不保留展开态，避免一进页面就挡住内容
  useEffect(() => {
    try {
      const raw = window.sessionStorage.getItem(TURNS_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as Turn[];
      if (Array.isArray(parsed)) {
        setTurns(parsed.slice(-12));
        counterRef.current = parsed.length;
      }
    } catch {
      // 忽略存储异常
    }
  }, []);

  useEffect(() => {
    if (turns.length === 0) return;
    try {
      window.sessionStorage.setItem(TURNS_KEY, JSON.stringify(turns.slice(-12)));
    } catch {
      // 忽略存储失败
    }
  }, [turns]);

  // 读登录态：路由切换、窗口回到前台、打开服务窗时都重新确认一次
  const refreshSession = useCallback(async () => {
    try {
      const response = await fetch("/api/session", { cache: "no-store" });
      if (!response.ok) return;
      const payload = (await response.json()) as { logged_in?: boolean; user?: { role?: string } };
      setLoggedIn(Boolean(payload.logged_in));
      setManagement(MANAGEMENT_ROLES.has(payload.user?.role ?? ""));
    } catch {
      // 网络异常保持上一次登录态，不把已登录用户降级成访客
    } finally {
      setSessionReady(true);
    }
  }, []);

  useEffect(() => {
    void refreshSession();
  }, [pathname, refreshSession]);

  // 登录/登出后窗口重新可见时补一次，避免刚登录时残留访客身份
  useEffect(() => {
    const onFocus = () => void refreshSession();
    const onVisible = () => {
      if (document.visibilityState === "visible") void refreshSession();
    };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [refreshSession]);

  useEffect(() => {
    setCaseInfo(readGuestCase());
  }, []);

  // 换页时换回该场景常驻服务员；交接票保留，作为这单事的接力记录
  useEffect(() => {
    setRelayWaiter(null);
    setNudge(null);
    setRevisitClosed(false);
  }, [pathname]);

  useEffect(() => {
    if (!loggedIn) setNotice(null);
  }, [loggedIn]);

  useEffect(() => {
    if (!open) return;
    const node = bodyRef.current;
    if (node) node.scrollTop = node.scrollHeight;
  }, [open, turns, relay]);

  // 未登录固定议管家；已登录按场景换岗（/kb 资料员、/me 议小伴、议事类页面小议）
  const waiterBase: WaiterId = serviceWaiterFor(pathname, loggedIn, tool);
  const waiterId: WaiterId = relayWaiter ?? waiterBase;
  const waiter = getWaiterProfile(waiterId);
  const contextLine = greetingForScene(scene);

  const pushTurn = useCallback((turn: Omit<Turn, "id">): string => {
    counterRef.current += 1;
    const id = `t-${counterRef.current}`;
    setTurns((prev) => [...prev, { ...turn, id }].slice(-12));
    return id;
  }, []);

  const markActive = useCallback(() => {
    lastActionRef.current = Date.now();
  }, []);

  const waiterNameRef = useRef(waiter.name);
  waiterNameRef.current = waiter.name;

  const tryNudge = useCallback((trigger: NudgeTrigger) => {
    const now = Date.now();
    if (!shouldNudge(nudgeStateRef.current, trigger, now)) return;
    nudgeStateRef.current = markNudged(nudgeStateRef.current, trigger, now);
    setNudge(nudgeLine(trigger, { name: waiterNameRef.current }));
  }, []);

  const sendGuest = useCallback(
    (raw: string) => {
      const text = raw.trim();
      if (!text) return;
      const reply = receiveGuest(text);
      pushTurn({ role: "guest", text });
      pushTurn({ role: "waiter", text: reply.reply, reply, waiter: "concierge" });
      // 访客接待同步写一张本机委托单，登录后交给小议接着办
      setCaseInfo(createGuestCase({ title: text, intent: reply.intent, lastWaiter: "concierge" }));
      setInput("");
      markActive();
    },
    [markActive, pushTurn]
  );

  const goRegister = useCallback(() => {
    const current = caseInfo ?? readGuestCase();
    if (current) saveResumeCase(current);
    setOpen(false);
    router.push("/login?redirectTo=%2Fmessages");
  }, [caseInfo, router]);

  const sendMember = useCallback(
    async (raw: string) => {
      const text = raw.trim();
      if (!text) return;
      pushTurn({ role: "guest", text });
      setInput("");
      setBusy(true);
      setNotice(null);
      setCompleted(null);
      markActive();
      try {
        const res = await callAgentEntry({
          surface: "resident",
          source: "service",
          text,
          waiter_id: waiterId,
        });
        if (!res) {
          pushTurn({
            role: "waiter",
            text: `${getWaiterProfile(waiterId).name}这会儿没接上，可能还没确认你所在的小区。可以先去议事厅选好小区，再回来跟我说一遍。`,
            waiter: waiterId,
          });
          setNotice("接口未响应：已回退为本地提示，页面不受影响。");
          tryNudge("form_error");
          return;
        }
        const replyText = (res.reply ?? "").trim() || "我记下了，接着往下一步走。";
        const cards = Array.isArray(res.cards)
          ? res.cards.map((card) => card.title).filter(Boolean).slice(0, 3)
          : [];
        const speaker = res.agent as WaiterId;
        // 真实换岗：显示交接票，并让下一位服务员先说一句复述，不让用户再说一遍
        const handoff: ServiceHandoff | null = res.handoff
          ? { ...res.handoff, matter: res.handoff.matter ?? "" }
          : null;
        if (handoff) {
          setRelay(handoff);
          setRelayWaiter(handoff.to);
          if (handoff.to === speaker) {
            const restateText = restateHandoff(handoff);
            const restateId = pushTurn({
              role: "waiter",
              text: restateText,
              waiter: handoff.to,
              handoff: true,
            });
            if (speech.autoPlay) speech.speak(restateText, restateId);
          }
        }
        const replyId = pushTurn({
          role: "waiter",
          text: replyText,
          cards,
          cardsData: res.cards ?? [],
          waiter: speaker,
          handledBy: speaker !== waiterId ? speaker : undefined,
        });
        if (speech.autoPlay) speech.speak(replyText, replyId);
        if (handoff && handoff.to !== speaker) {
          const restateText = restateHandoff(handoff);
          const restateId = pushTurn({
            role: "waiter",
            text: restateText,
            waiter: handoff.to,
            handoff: true,
          });
          if (speech.autoPlay) speech.speak(restateText, restateId);
        }
      } catch {
        pushTurn({
          role: "waiter",
          text: "刚才没连上，你可以先去议事厅看看，或者稍后再问我一次。",
          waiter: waiterId,
        });
        setNotice("网络不太稳，已本地兜底。");
        tryNudge("form_error");
      } finally {
        setBusy(false);
      }
    },
    [markActive, pushTurn, speech, tryNudge, waiterId]
  );

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const text = input.trim();
    if (!text || busy) return;
    if (loggedIn) void sendMember(text);
    else sendGuest(text);
  }

  const onQuick = (label: string) => {
    markActive();
    if (loggedIn) void sendMember(label);
    else sendGuest(label);
  };

  // 按住说话：识别结果直接当作一次输入；不支持时只提示并保留文字输入
  const hold = useHoldToTalk((text) => {
    markActive();
    if (loggedIn) void sendMember(text);
    else sendGuest(text);
  });

  const voiceHint = voiceInputHint({ supported: hold.supported, live: hold.live, notice: hold.notice });

  // 停在确认卡上、服务窗收起时，轻声提醒一次，不自动展开
  const pendingConfirm = useMemo<ActionCard | null>(() => {
    for (let index = turns.length - 1; index >= 0; index -= 1) {
      const card = (turns[index].cardsData ?? []).find((item) => item.requires_confirmation);
      if (card) return card;
    }
    return null;
  }, [turns]);

  useEffect(() => {
    if (open || !pendingConfirm) return;
    tryNudge("pending_confirm");
  }, [open, pendingConfirm, tryNudge]);

  // 停留 15 秒 / 空状态：只在服务窗内轻声说一句
  useEffect(() => {
    if (!open) return;
    const timer = window.setInterval(() => {
      if (busy || hold.listening) return;
      if (Date.now() - lastActionRef.current < NUDGE_IDLE_MS) return;
      tryNudge(turns.length === 0 ? "empty" : "idle");
    }, 5000);
    return () => window.clearInterval(timer);
  }, [open, busy, hold.listening, turns.length, tryNudge]);

  // 回访：只读真实议题档案与任务，没有记录就不显示
  const loadRevisit = useCallback(async () => {
    try {
      const [meResponse, taskResponse] = await Promise.all([
        fetch("/api/me", { cache: "no-store" }).catch(() => null),
        fetch("/api/me/tasks", { cache: "no-store" }).catch(() => null),
      ]);
      const me = meResponse && meResponse.ok ? ((await meResponse.json().catch(() => null)) as {
        archive?: { consensus?: unknown; paused?: unknown; watching?: unknown };
      } | null) : null;
      const tasksPayload = taskResponse && taskResponse.ok
        ? ((await taskResponse.json().catch(() => null)) as { tasks?: unknown } | null)
        : null;
      const hint = pickRevisit({
        archive: (me?.archive ?? null) as Parameters<typeof pickRevisit>[0]["archive"],
        tasks: (tasksPayload?.tasks ?? null) as Parameters<typeof pickRevisit>[0]["tasks"],
      });
      setRevisit(hint);
    } catch {
      setRevisit(null);
    }
  }, []);

  useEffect(() => {
    if (!open || !loggedIn) return;
    void loadRevisit();
  }, [open, loggedIn, loadRevisit]);

  const confirmCard = useCallback(
    async (card: ActionCard) => {
      if (cardBusy) return;
      if (card.primary?.href && !card.primary?.action) {
        router.push(card.primary.href);
        setOpen(false);
        return;
      }
      setCardBusy(card.id);
      setNotice(null);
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
        const payload = (await response.json().catch(() => ({}))) as {
          ok?: boolean;
          issue?: { id?: string; title?: string };
          error?: string;
          message?: string;
        };
        if (!response.ok) {
          setNotice(payload.message ?? payload.error ?? "这一步没成功，确认卡还在，可以再试一次。");
          tryNudge("form_error");
          return;
        }
        // 只有服务端真的返回了议题，才盖“办结”；普通确认只写“已确认”，不假装办成了
        if (payload.issue?.id) {
          setCompleted({
            kind: "done",
            label: "议题已发布",
            detail: payload.issue.title ?? "新议题已进入议事厅",
            href: `/issue/${payload.issue.id}/room`,
          });
        } else {
          setCompleted({ kind: "confirmed", label: "已确认", detail: "只记录你的确认，没有对外发送任何内容。" });
        }
        setTurns((prev) =>
          prev.map((turn) =>
            turn.cardsData ? { ...turn, cardsData: turn.cardsData.filter((item) => item.id !== card.id) } : turn
          )
        );
        markActive();
      } catch {
        setNotice("网络不太稳，确认卡还在，稍后再试一次。");
        tryNudge("form_error");
      } finally {
        setCardBusy(null);
      }
    },
    [cardBusy, markActive, router, tryNudge]
  );

  // 交接票上的“草稿”动作：只预填到本服务窗输入框，绝不自动发送
  const prefillDraft = () => {
    if (!relay) return;
    const matter = (relay.matter ?? "").trim() || "这件事";
    runUiAction(
      { kind: "prefill", target: "agent-service-input", value: `关于「${matter}」，我还想补充：` },
      browserUiActionEnv()
    );
    markActive();
  };

  const openConfirmCard = () => {
    runUiAction({ kind: "open_confirm", target: CONFIRM_TARGET }, browserUiActionEnv());
  };

  // 治理台只给管理角色出现；这里已被 shouldShowServiceDock 排除，额外再兜一层
  if (!dockVisible) return null;
  if (pathname.startsWith("/console") && sessionReady && !management) return null;

  const avatar = waiterId === "concierge" || waiterId === "xiaoyi" ? (
    <XiaoyiFace size={26} state={busy ? "thinking" : open ? "listening" : "idle"} />
  ) : (
    <span className="text-base leading-6" aria-hidden>
      {waiter.emoji}
    </span>
  );

  const nudgeBubble = nudge ? (
    <div
      data-testid="agent-service-nudge"
      className="mb-1.5 flex max-w-[min(84vw,300px)] items-start gap-1.5 rounded-2xl rounded-br-md border border-teal-100 bg-white/95 px-2.5 py-1.5 text-[11px] leading-4 text-stone-700 shadow-sm backdrop-blur"
    >
      <span className="min-w-0 flex-1">{nudge}</span>
      {pendingConfirm && !open && (
        <button
          type="button"
          data-testid="agent-service-nudge-open"
          onClick={() => {
            setOpen(true);
            window.setTimeout(openConfirmCard, 60);
          }}
          className="shrink-0 rounded-full bg-teal-700 px-2 py-0.5 text-[9px] font-medium text-white"
        >
          看确认卡
        </button>
      )}
      <button
        type="button"
        aria-label="关闭提示"
        data-testid="agent-service-nudge-close"
        onClick={() => setNudge(null)}
        className="shrink-0 text-[11px] leading-4 text-stone-400 hover:text-stone-600"
      >
        ×
      </button>
    </div>
  ) : null;

  return (
    <div data-testid="agent-service-layer" data-waiter={waiterId} data-scene={scene}>
      {!open && (
        <div
          className={`fixed right-3 z-40 ${keyboardOffset > 0 ? "hidden" : ""} ${
            pathname.startsWith("/messages")
              ? "bottom-[calc(var(--yj-tabbar-h)+env(safe-area-inset-bottom)+4.5rem)] sm:bottom-24"
              : "bottom-[calc(var(--yj-tabbar-h)+env(safe-area-inset-bottom)+0.75rem)] sm:bottom-6"
          } sm:right-6`}
        >
          {nudgeBubble}
          <button
            type="button"
            data-testid="agent-service-dock"
            onClick={() => {
              markActive();
              if (scene === "issue") {
                // 议题页不另造对话：直接打开现有的小议抽屉
                window.dispatchEvent(
                  new CustomEvent("yijian:open-room-drawer", {
                    detail: { issueId: pathname.split("/")[2] ?? "" },
                  })
                );
                return;
              }
              setOpen(true);
              void refreshSession();
            }}
            aria-label={`展开${waiter.name}服务窗`}
            className="group flex max-w-[min(84vw,300px)] items-center gap-2 rounded-full border border-orange-200 bg-white/95 py-1.5 pl-2 pr-3 text-left shadow-[0_16px_32px_-20px_rgba(120,70,20,0.55)] backdrop-blur transition hover:-translate-y-0.5 hover:shadow-[0_22px_38px_-18px_rgba(120,70,20,0.45)]"
          >
            <span className="shrink-0 rounded-full bg-orange-50 p-0.5 ring-1 ring-orange-100">{avatar}</span>
            <span className="min-w-0">
              <span className="block text-[10px] font-medium text-orange-700">
                {waiter.name} · {sceneLabel(scene)}
              </span>
              <span className="block truncate text-[11px] leading-4 text-stone-600">
                {!loggedIn && caseInfo ? `委托：${caseInfo.title}` : contextLine}
              </span>
            </span>
          </button>
        </div>
      )}

      {open && (
        <>
          <div
            className="fixed inset-0 z-40 bg-stone-900/25 sm:hidden"
            onClick={() => setOpen(false)}
            aria-hidden
          />
          <div
            data-testid="agent-service-sheet"
            className="yj-sheet-in fixed inset-x-3 bottom-[calc(var(--yj-tabbar-h)+env(safe-area-inset-bottom)+0.75rem)] z-50 overflow-hidden rounded-3xl bg-white shadow-[0_28px_60px_-24px_rgba(60,40,20,0.55)] ring-1 ring-orange-100 sm:inset-x-auto sm:bottom-6 sm:right-6 sm:w-[380px]"
            style={keyboardOffset > 0 ? { bottom: keyboardOffset + 12 } : undefined}
          >
            <div className="bg-gradient-to-br from-[#FF7A45] via-[#fb7c3c] to-[#f97316] px-4 pb-3.5 pt-3.5 text-white">
              <div className="flex items-start gap-2.5">
                <span className="shrink-0 rounded-2xl bg-white/25 p-1">
                  {waiterId === "concierge" || waiterId === "xiaoyi" ? (
                    <XiaoyiFace size={40} state="listening" />
                  ) : (
                    <span className="flex h-10 w-10 items-center justify-center text-xl">{waiter.emoji}</span>
                  )}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-[10px] uppercase tracking-[0.16em] text-white/75">议见 · {sceneLabel(scene)}</p>
                  <p data-testid="agent-service-waiter" className="mt-0.5 text-[15px] font-semibold leading-5">
                    {waiter.name}
                    <span className="ml-1.5 rounded-full bg-white/20 px-1.5 py-0.5 text-[9px] font-normal">
                      {waiter.post}
                    </span>
                  </p>
                  <p className="mt-1 text-[11px] leading-5 text-white/85">{contextLine}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  aria-label="收起服务窗"
                  className="shrink-0 rounded-full bg-white/20 px-2 py-0.5 text-sm leading-5 text-white/90 transition hover:bg-white/30"
                >
                  ×
                </button>
              </div>
            </div>

            <div ref={bodyRef} className="max-h-[46vh] overflow-y-auto px-3.5 py-3">
              {!loggedIn && caseInfo && (
                <div className="mb-2">
                  <CaseTicket
                    caseInfo={caseInfo}
                    compact
                    trail={["议管家", "小议"]}
                    nextLabel="去登记，继续这件事"
                    onNext={goRegister}
                  />
                </div>
              )}

              {relay && (
                <div className="mb-2" data-testid="agent-service-handoff">
                  <HandoffTicket relay={relay} />
                  <button
                    type="button"
                    onClick={prefillDraft}
                    data-testid="agent-service-draft"
                    className="mt-1.5 rounded-full border border-teal-200 bg-white px-2.5 py-1 text-[10px] text-teal-800 transition hover:bg-teal-50"
                  >
                    把草稿放进输入框
                  </button>
                </div>
              )}

              {revisit && !revisitClosed && (
                <div
                  data-testid="agent-service-revisit"
                  className="mb-2 flex items-start gap-2 rounded-2xl border border-sky-200 bg-sky-50/70 px-2.5 py-2"
                >
                  <div className="min-w-0 flex-1">
                    <p className="text-[10px] font-medium text-sky-800">回访 · 上次那件事</p>
                    <p className="mt-0.5 text-[11px] leading-5 text-stone-700">{revisit.line}</p>
                    <Link
                      href={revisit.href}
                      onClick={() => setOpen(false)}
                      className="mt-1 inline-flex rounded-full bg-sky-700 px-2.5 py-1 text-[10px] font-medium text-white hover:bg-sky-800"
                    >
                      接着看 →
                    </Link>
                  </div>
                  <button
                    type="button"
                    aria-label="关闭回访"
                    onClick={() => setRevisitClosed(true)}
                    className="shrink-0 text-[11px] leading-4 text-stone-400 hover:text-stone-600"
                  >
                    ×
                  </button>
                </div>
              )}

              {completed && (
                <div
                  data-testid="service-completion"
                  data-kind={completed.kind}
                  className={`mb-2 rounded-2xl border px-3 py-2 ${
                    completed.kind === "done"
                      ? "border-rose-300 bg-rose-50/70"
                      : "border-stone-200 bg-stone-50"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <p
                      className={`text-[11px] font-semibold ${
                        completed.kind === "done" ? "text-rose-700" : "text-stone-700"
                      }`}
                    >
                      {completed.kind === "done" ? "办结章 · " : ""}
                      {completed.label}
                    </p>
                    <button
                      type="button"
                      aria-label="关闭结果"
                      onClick={() => setCompleted(null)}
                      className="shrink-0 text-[11px] leading-4 text-stone-400 hover:text-stone-600"
                    >
                      ×
                    </button>
                  </div>
                  <p className="mt-0.5 text-[11px] leading-5 text-stone-600">{completed.detail}</p>
                  {completed.href && (
                    <Link
                      href={completed.href}
                      onClick={() => setOpen(false)}
                      className="mt-1 inline-flex rounded-full bg-rose-700 px-2.5 py-1 text-[10px] font-medium text-white hover:bg-rose-800"
                    >
                      去看看 →
                    </Link>
                  )}
                </div>
              )}

              {nudge && (
                <div
                  data-testid="agent-service-nudge-inline"
                  className="mb-2 flex items-start gap-1.5 rounded-xl bg-teal-50/80 px-2.5 py-1.5 text-[11px] leading-4 text-teal-900"
                >
                  <span className="min-w-0 flex-1">{nudge}</span>
                  {pendingConfirm && (
                    <button
                      type="button"
                      onClick={openConfirmCard}
                      data-testid="agent-service-nudge-open-inline"
                      className="shrink-0 rounded-full bg-teal-700 px-2 py-0.5 text-[9px] font-medium text-white"
                    >
                      打开确认卡
                    </button>
                  )}
                  <button
                    type="button"
                    aria-label="关闭提示"
                    onClick={() => setNudge(null)}
                    className="shrink-0 text-[11px] leading-4 text-teal-700/60 hover:text-teal-900"
                  >
                    ×
                  </button>
                </div>
              )}

              {turns.length === 0 ? (
                <p className="rounded-xl bg-orange-50/70 px-3 py-2 text-[11px] leading-5 text-orange-900">
                  {loggedIn
                    ? `我是${waiter.name}。${waiter.dutyLine} 需要我做什么，直接说一句。`
                    : `${waiter.opening}`}
                </p>
              ) : (
                <div className="space-y-2">
                  {turns.map((turn) => {
                    const speaker = turn.waiter ?? turn.handledBy;
                    const speakerProfile = speaker ? getWaiterProfile(speaker) : null;
                    const showSpeaker = Boolean(speakerProfile && speaker !== waiterId);
                    return (
                      <div key={turn.id}>
                        <div
                          className={
                            turn.role === "guest"
                              ? "ml-auto max-w-[86%] rounded-2xl rounded-br-md bg-orange-600 px-3 py-2 text-[12px] leading-5 text-white"
                              : turn.handoff
                                ? "max-w-[92%] rounded-2xl rounded-tl-md bg-teal-50 px-3 py-2 text-[12px] leading-5 text-stone-700 ring-1 ring-teal-100"
                                : "max-w-[92%] rounded-2xl rounded-tl-md bg-gray-50 px-3 py-2 text-[12px] leading-5 text-stone-700 ring-1 ring-stone-100"
                          }
                        >
                          {showSpeaker && speakerProfile && (
                            <p className="mb-0.5 text-[10px] text-stone-400">
                              {turn.handoff ? "接手复述" : "回复人"}：{speakerProfile.name}
                            </p>
                          )}
                          {turn.text}
                          {turn.cards && turn.cards.length > 0 && (
                            <div className="mt-1.5 space-y-1">
                              {turn.cards.map((title) => (
                                <p
                                  key={title}
                                  data-testid="agent-service-card-title"
                                  className="rounded-lg bg-white px-2 py-1 text-[10px] text-stone-600 ring-1 ring-orange-100"
                                >
                                  卡片：{title}
                                </p>
                              ))}
                            </div>
                          )}
                          {turn.reply?.nextAction?.href && (
                            <Link
                              href={turn.reply.nextAction.href}
                              onClick={() => setOpen(false)}
                              data-testid="agent-service-next-action"
                              className="mt-1.5 inline-flex rounded-full bg-[#0D9488] px-2.5 py-1 text-[10px] font-medium text-white hover:bg-teal-700"
                            >
                              {turn.reply.nextAction.label} →
                            </Link>
                          )}
                        </div>
                        {turn.cardsData && turn.cardsData.length > 0 && (
                          <div className="mt-1.5 space-y-1.5">
                            {turn.cardsData.map((card, index) => (
                              <div
                                key={card.id}
                                {...(card.requires_confirmation && index === 0
                                  ? { "data-agent-target": CONFIRM_TARGET }
                                  : {})}
                              >
                                <AgentActionCard
                                  card={card}
                                  compact
                                  busy={cardBusy === card.id}
                                  onConfirm={confirmCard}
                                />
                              </div>
                            ))}
                          </div>
                        )}
                        {turn.role === "waiter" && speech.supported && (
                          <button
                            type="button"
                            onClick={() => speech.speak(turn.text, turn.id)}
                            className="mt-0.5 text-[10px] text-stone-400 transition hover:text-orange-700"
                          >
                            {speech.speakingId === turn.id ? "正在播报…" : "听一下"}
                          </button>
                        )}
                      </div>
                    );
                  })}
                  {busy && <p className="text-[10px] text-stone-400">{waiter.name}正在想…</p>}
                  {notice && (
                    <p data-testid="agent-service-notice" className="rounded-lg bg-amber-50 px-2 py-1 text-[10px] leading-4 text-amber-900">
                      {notice}
                    </p>
                  )}
                </div>
              )}

              <div className="mt-2.5 flex flex-wrap gap-1.5">
                {(loggedIn ? MEMBER_QUICK : GUEST_QUICK).map((label) => (
                  <button
                    key={label}
                    type="button"
                    data-testid="agent-service-quick"
                    onClick={() => onQuick(label)}
                    className="rounded-full border border-orange-200 bg-white px-2.5 py-1 text-[10px] text-orange-800 transition hover:border-orange-400 hover:bg-orange-50"
                  >
                    {label}
                  </button>
                ))}
              </div>

              {!loggedIn && (
                <p className="mt-2 text-[10px] leading-4 text-stone-400">
                  未登录时我只做指路：创建议题、表态这些要登记后才能办，我不会替你做。
                </p>
              )}
            </div>

            <form onSubmit={submit} className="border-t border-stone-100 px-3 py-2.5">
              <div className="flex items-center gap-1.5">
                <input
                  value={input}
                  onChange={(event) => {
                    markActive();
                    setInput(event.target.value);
                  }}
                  onFocus={markActive}
                  maxLength={300}
                  data-testid="agent-service-input"
                  data-agent-target="agent-service-input"
                  placeholder={loggedIn ? `跟${waiter.name}说一句` : "说一句就好，我带你走"}
                  className="min-w-0 flex-1 rounded-full border border-stone-200 bg-gray-50 px-3 py-2 text-[12px] outline-none transition focus:border-orange-300 focus:bg-white"
                />
                <button
                  type="button"
                  data-testid="agent-service-hold"
                  onPointerDown={hold.start}
                  onPointerUp={hold.stop}
                  onPointerLeave={hold.stop}
                  className={`shrink-0 rounded-full px-2.5 py-2 text-[10px] font-medium transition ${
                    hold.listening ? "bg-[#FF7A45] text-white" : "border border-stone-200 bg-white text-stone-600"
                  }`}
                >
                  {hold.listening ? "松手" : "按住说"}
                </button>
                <button
                  type="submit"
                  disabled={!input.trim() || busy}
                  data-testid="agent-service-send"
                  className="shrink-0 rounded-full bg-[#FF7A45] px-3.5 py-2 text-[11px] font-medium text-white transition hover:bg-[#ff8a5c] disabled:opacity-40"
                >
                  说
                </button>
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-1.5">
                {speech.supported && (
                  <button
                    type="button"
                    data-testid="agent-service-speech-toggle"
                    onClick={speech.toggleAutoPlay}
                    className="rounded-full border border-stone-200 bg-white px-2 py-0.5 text-[10px] text-stone-600 transition hover:border-orange-300"
                  >
                    {speech.autoPlay ? "自动播报：开" : "自动播报：关"}
                  </button>
                )}
                {(hold.listening || hold.live) && (
                  <span data-testid="agent-service-voice-live" className="text-[10px] text-amber-800">
                    {hold.live || "正在听…"}
                  </span>
                )}
              </div>
              {voiceHint && (
                <p data-testid="agent-service-voice-hint" className="mt-1 text-[10px] leading-4 text-stone-400">
                  {voiceHint}
                </p>
              )}
            </form>
          </div>
        </>
      )}
    </div>
  );
}
