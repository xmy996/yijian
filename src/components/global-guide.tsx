"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { usePathname, useRouter } from "next/navigation";
import { XiaoyiFace, XiaoyiMascotFigure } from "@/components/room/xiaoyi-mascot";
import { useKeyboardOffset } from "@/lib/use-keyboard-offset";

/**
 * 第六十五阶段：同一视口只允许存在一个可交互的悬浮小议入口。
 * - 议题页 /issue/* 与统一消息工作区 /messages 内已有自己的悬浮小议或输入框旁“小议”胶囊
 * - 治理台、登录页与打印页不需要全局向导
 */
export function shouldShowGlobalGuide(pathname: string): boolean {
  if (!pathname) return false;
  if (
    pathname.startsWith("/issue/") ||
    pathname.startsWith("/messages") ||
    pathname.startsWith("/console") ||
    pathname.startsWith("/login")
  ) {
    return false;
  }
  if (/(poster|minutes|covenant|report)/.test(pathname)) return false;
  return true;
}

interface GuideCta {
  label: string;
  href?: string;
  event?: string;
}

interface GuideAnswer {
  text: string;
  ctas: GuideCta[];
}

interface GuideBubble {
  id: string;
  text: string;
  ctaLabel: string;
  href?: string;
  ask?: string;
}

interface GuideSnapshot {
  pathname: string;
  pending: number;
  tasks: number;
  loggedIn: boolean;
  location: string | null;
  /** 管理端角色会多出一个治理台悬浮入口，小议需要向上让开 */
  management: boolean;
  ready: boolean;
}

const SUGGESTIONS = ["怎么发起投票？", "议事怎么才能达成共识？", "咱们小区以前修过哪里？"];

function contextLineOf(pathname: string, location: string | null): string {
  if (pathname === "/") {
    return location ? `你在${location}的首页。想去哪，我可以直接带你过去。` : "你在首页。想去哪，我可以直接带你过去。";
  }
  if (pathname === "/issues") return "你在议题广场。要发起新议题，还是先看看邻居们在议什么？";
  if (pathname === "/kb") return "你在议见智库。政策、案例、议事规则，我都能帮你找源头。";
  if (pathname.startsWith("/me")) return "这里是你自己的议见分身。想让我更懂你，可以先把偏好设好。";
  if (pathname.startsWith("/community")) return "你在社区动态。看完公告，有想法就可以去广场开个议题。";
  return "不管在哪个页面，我都能告诉你下一步点哪里。";
}

/** 纯规则问答：不调用大模型，保证任何页面都能秒回且不编造 */
function answerFor(question: string, snapshot: GuideSnapshot): GuideAnswer {
  const q = question.trim();
  const createCta: GuideCta =
    snapshot.pathname === "/issues"
      ? { label: "马上发起议题", event: "yijian:open-create" }
      : { label: "去发起议题", href: "/issues?new=1" };

  if (/发起|创建|开个会|开会|提议题|新增|业主大会/.test(q)) {
    return {
      text: "发起一场议题只要三步：\n① 选模板（加装电梯、停车、噪音、公共空间……）\n② 写清你看到的事实、你的诉求和能接受的底线\n③ 确认后进入议题塑形，我帮你把分歧拆开，但不替你下结论。",
      ctas: [createCta, { label: "先看看广场", href: "/issues" }],
    };
  }
  if (/共识|谈拢|怎么才能|流程|阶段|谈不成|吵|推进/.test(q)) {
    return {
      text: "谈拢不是多数压少数，要走过四阶：梳理分歧 → 各自亮底线 → 组合方案 → 逐条确认。默认门槛是相关方 ≥70% 表示“可接受或可继续谈”，且没有人绝对反对；未采纳的少数意见必须写进谈拢卡。",
      ctas: [
        { label: "去广场看真实议题", href: "/issues" },
        { label: "查议事规则", href: "/kb" },
      ],
    };
  }
  if (/以前|历史|修过|案例|查依据|政策|规定|公约|依据/.test(q)) {
    return {
      text: "这类问题我会优先翻本小区的规约和历史归档，找不到可溯源条目就直接说“建议人工核实”，绝不编造。你可以按「规范 / 案例 / 程序」三层筛。",
      ctas: [
        { label: "去议见智库查", href: "/kb" },
        { label: "看结案议题", href: "/issues?filter=closed" },
      ],
    };
  }
  if (/表态|投票|待办|任务|该干嘛|做什么/.test(q)) {
    const total = snapshot.pending + snapshot.tasks;
    return {
      text:
        total > 0
          ? `你现在有 ${snapshot.pending} 个议题等你表态、${snapshot.tasks} 个任务待处理。先去把表态做完，别让邻居等你。`
          : "你现在没有待办。想推动小区改变，最快的方式是自己发起一个议题。",
      ctas:
        total > 0
          ? [
              { label: "去表态", href: "/issues?filter=pending" },
              { label: "去处理任务", href: "/me" },
            ]
          : [createCta],
    };
  }
  if (/小区|切换|地址|住哪|定位/.test(q)) {
    return {
      text: "点右上角「切换小区」，选你所在的小区和楼栋。我才能把你们楼里的事、用过的钱和以前修过的地方找给你。",
      ctas: [{ label: "打开切换小区", event: "yijian:open-location" }],
    };
  }
  if (/登录|注册|账号/.test(q)) {
    return {
      text: "登录后我才能帮你记待办、盯议题、保存你的议见分身设置。用手机号快速注册就行。",
      ctas: [{ label: "去登录 / 注册", href: "/login" }],
    };
  }
  if (/分身|设置|偏好|画像|代理/.test(q)) {
    return {
      text: "到「我的」页面，选 3—5 个价值偏好和关注领域，我会按你的表达风格帮你把话捋顺。弱信号代理默认关闭，必须你手动开启才会生效。",
      ctas: [{ label: "去设置议见分身", href: "/me" }],
    };
  }
  if (/你是谁|能做什么|怎么用|帮助|介绍/.test(q)) {
    return {
      text: "我是议见里的全局向导小议。四件事找我：① 找议题、带你发起；② 讲清当前阶段该干嘛；③ 查政策、案例和历史归档；④ 把你想说的话整理成可直接发出去的草稿。我不替你投票，也不判断谁对谁错。",
      ctas: [
        { label: "去议题广场", href: "/issues" },
        { label: "查依据", href: "/kb" },
      ],
    };
  }
  return {
    text: "这个问题我暂时没有现成答案。你可以换个说法，或者直接告诉我想做哪件事：发起议题、看别人在议什么、查依据、还是整理一段发言。",
    ctas: [
      { label: "去议题广场", href: "/issues" },
      { label: "去议见智库", href: "/kb" },
      { label: "去我的", href: "/me" },
    ],
  };
}

function proactiveBubbleOf(snapshot: GuideSnapshot): GuideBubble {
  const total = snapshot.pending + snapshot.tasks;
  if (snapshot.pathname === "/") {
    if (!snapshot.loggedIn) {
      return {
        id: "home-guest",
        text: "登录后我才能帮你整理待办、盯着议题。要现在去吗？",
        ctaLabel: "去登录",
        href: "/login",
      };
    }
    if (total > 0) {
      return {
        id: "home-todo",
        text:
          snapshot.pending > 0
            ? `你有 ${snapshot.pending} 个表态还没做，点这里我带你直接去。`
            : `你有 ${snapshot.tasks} 个任务待处理，点这里我带你直接去。`,
        ctaLabel: "带我去",
        href: snapshot.pending > 0 ? "/issues?filter=pending" : "/me",
      };
    }
    return {
      id: "home-square",
      text: "今天没有要处理的议题，要去【议题广场】逛逛吗？",
      ctaLabel: "去广场",
      href: "/issues",
    };
  }
  if (snapshot.pathname === "/issues") {
    return {
      id: "plaza-create",
      text: "想发起第一场业主大会？点这里，我一步步教你。",
      ctaLabel: "教我发起",
      ask: "怎么发起投票？",
    };
  }
  if (snapshot.pathname === "/kb") {
    return {
      id: "kb-memory",
      text: "想查咱们小区以前修过哪里？我带你翻历史归档。",
      ctaLabel: "教我查",
      ask: "咱们小区以前修过哪里？",
    };
  }
  if (snapshot.pathname.startsWith("/me")) {
    return {
      id: "me-persona",
      text: "把议见分身设置好，我才能按你的风格帮你说话。",
      ctaLabel: "看看怎么设",
      ask: "议见分身怎么设置？",
    };
  }
  return {
    id: "default-help",
    text: "不知道下一步点哪里？点我问问。",
    ctaLabel: "问问小议",
    ask: "议事怎么才能达成共识？",
  };
}

export function GlobalGuide() {
  const pathname = usePathname() ?? "/";
  const router = useRouter();
  const keyboardOffset = useKeyboardOffset();
  const visible = shouldShowGlobalGuide(pathname);

  const [snapshot, setSnapshot] = useState<GuideSnapshot>({
    pathname,
    pending: 0,
    tasks: 0,
    loggedIn: false,
    location: null,
    management: false,
    ready: false,
  });
  const [panelOpen, setPanelOpen] = useState(false);
  const [bubble, setBubble] = useState<GuideBubble | null>(null);
  const [answer, setAnswer] = useState<GuideAnswer | null>(null);
  const [input, setInput] = useState("");

  const guideRef = useRef<HTMLDivElement | null>(null);
  const lastActionRef = useRef(Date.now());
  const autoBubbleRef = useRef<string | null>(null);

  // 页面切换：收起气泡与面板，重新计时
  useEffect(() => {
    setBubble(null);
    setPanelOpen(false);
    setAnswer(null);
    setSnapshot((prev) => ({ ...prev, ready: false }));
    autoBubbleRef.current = null;
    lastActionRef.current = Date.now();
  }, [pathname]);

  // 读取登录态、待表态数、待办数，用于主动气泡和问答
  useEffect(() => {
    if (!visible) return;
    let active = true;
    const load = async () => {
      const [sessionRes, issuesRes, tasksRes] = await Promise.allSettled([
        fetch("/api/session", { cache: "no-store" }),
        fetch("/api/issues", { cache: "no-store" }),
        fetch("/api/me/tasks", { cache: "no-store" }),
      ]);
      if (!active) return;

      let loggedIn = false;
      let management = false;
      if (sessionRes.status === "fulfilled" && sessionRes.value.ok) {
        const payload = (await sessionRes.value.json().catch(() => null)) as {
          logged_in?: boolean;
          user?: { role?: string };
        } | null;
        loggedIn = Boolean(payload?.logged_in);
        management = ["admin", "facilitator", "committee"].includes(payload?.user?.role ?? "");
      }

      let pending = 0;
      let location: string | null = null;
      if (issuesRes.status === "fulfilled" && issuesRes.value.ok) {
        const payload = (await issuesRes.value.json().catch(() => null)) as {
          issues?: Array<{ current_stage?: string; template_type?: string; archived?: boolean }>;
          location_short?: string;
          community_name?: string;
        } | null;
        pending = (payload?.issues ?? []).filter(
          (issue) =>
            !issue.archived &&
            (issue.current_stage === "POSITIONING" ||
              (issue.template_type === "quick_poll" && issue.current_stage !== "CLOSED"))
        ).length;
        location = payload?.location_short ?? payload?.community_name ?? null;
      }

      let tasks = 0;
      if (tasksRes.status === "fulfilled" && tasksRes.value.ok) {
        const payload = (await tasksRes.value.json().catch(() => null)) as {
          tasks?: Array<{ status?: string }>;
        } | null;
        tasks = (payload?.tasks ?? []).filter((task) => task.status !== "done").length;
      }

      if (active) setSnapshot({ pathname, pending, tasks, loggedIn, location, management, ready: true });
    };
    void load();
    return () => {
      active = false;
    };
  }, [visible, pathname]);

  // 5 秒无操作：主动冒气泡（同一路径只主动一次，避免骚扰）
  useEffect(() => {
    if (!visible || panelOpen || !snapshot.ready) return;
    const timer = window.setInterval(() => {
      if (document.body.classList.contains("yj-tour-active")) return;
      if (Date.now() - lastActionRef.current < 5000) return;
      if (autoBubbleRef.current === pathname) return;
      autoBubbleRef.current = pathname;
      setBubble(proactiveBubbleOf({ ...snapshot, pathname }));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [visible, panelOpen, pathname, snapshot]);

  // 用户一有操作就重新计时；点空白处收起气泡 / 面板
  useEffect(() => {
    if (!visible) return;
    const bump = () => {
      lastActionRef.current = Date.now();
    };
    const onPointerDown = (event: PointerEvent) => {
      bump();
      const target = event.target as Node | null;
      if (target && guideRef.current?.contains(target)) return;
      setBubble(null);
      setPanelOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setBubble(null);
        setPanelOpen(false);
      }
      bump();
    };
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("scroll", bump, { passive: true });
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("scroll", bump);
    };
  }, [visible]);

  const openPanel = useCallback(
    (question?: string) => {
      lastActionRef.current = Date.now();
      autoBubbleRef.current = pathname;
      setBubble(null);
      setPanelOpen(true);
      setAnswer(question ? answerFor(question, { ...snapshot, pathname }) : null);
      setInput("");
    },
    [pathname, snapshot]
  );

  const closePanel = useCallback(() => {
    setPanelOpen(false);
    setAnswer(null);
    setInput("");
    lastActionRef.current = Date.now();
  }, []);

  function handleCta(cta: GuideCta) {
    if (cta.href) {
      closePanel();
      router.push(cta.href);
      return;
    }
    if (cta.event) {
      closePanel();
      window.dispatchEvent(new CustomEvent(cta.event));
    }
  }

  function submitQuestion(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const question = input.trim();
    if (!question) return;
    setAnswer(answerFor(question, { ...snapshot, pathname }));
    setInput("");
  }

  if (!visible) return null;

  return (
    <div ref={guideRef} data-testid="global-guide" data-open={panelOpen ? "1" : "0"}>
      {!panelOpen && (
        <div
          className={`fixed right-3 z-40 ${
            keyboardOffset > 0 ? "hidden" : ""
          } ${
            snapshot.management
              ? "bottom-[calc(var(--yj-tabbar-h)+env(safe-area-inset-bottom)+4.25rem)]"
              : "bottom-[calc(var(--yj-tabbar-h)+env(safe-area-inset-bottom)+0.75rem)]"
          } sm:bottom-6 sm:right-6`}
        >
          {bubble && (
            <div
              data-testid="global-guide-bubble"
              className="yj-bubble-in absolute bottom-full right-0 mb-3 w-[min(82vw,286px)] rounded-2xl rounded-br-md bg-white p-3 shadow-[0_18px_40px_-22px_rgba(120,70,20,0.55)] ring-1 ring-orange-100"
            >
              <div className="flex items-start gap-2">
                <XiaoyiFace size={26} />
                <div className="min-w-0 flex-1">
                  <p className="text-[11px] font-semibold text-orange-700">小议</p>
                  <p className="mt-1 text-[13px] leading-5 text-stone-700">{bubble.text}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setBubble(null)}
                  aria-label="收起小议气泡"
                  className="shrink-0 rounded-full px-1 text-sm text-stone-300 transition hover:text-stone-500"
                >
                  ×
                </button>
              </div>
              <div className="mt-2 flex items-center gap-2">
                <button
                  type="button"
                  data-testid="global-guide-bubble-cta"
                  onClick={() => {
                    if (bubble.href) {
                      setBubble(null);
                      router.push(bubble.href);
                      return;
                    }
                    openPanel(bubble.ask);
                  }}
                  className="yj-press rounded-full bg-[#FF7A45] px-3 py-1.5 text-[11px] font-medium text-white transition hover:bg-[#ff8a5c]"
                >
                  {bubble.ctaLabel} →
                </button>
                <button
                  type="button"
                  onClick={() => setBubble(null)}
                  className="rounded-full px-2 py-1 text-[11px] text-stone-400 transition hover:text-stone-600"
                >
                  先不用
                </button>
              </div>
              <span className="absolute -bottom-1.5 right-5 h-3 w-3 rotate-45 bg-white ring-1 ring-orange-100" />
            </div>
          )}

          <button
            type="button"
            data-testid="global-guide-ball"
            onClick={() => openPanel()}
            aria-label="唤出社区助手小议"
            className="group relative flex h-[78px] w-[70px] items-end justify-center rounded-[26px] bg-gradient-to-b from-orange-50 via-white to-white pb-1 shadow-[0_16px_32px_-20px_rgba(120,70,20,0.55)] ring-1 ring-orange-100 transition hover:-translate-y-1 hover:shadow-[0_22px_38px_-18px_rgba(120,70,20,0.45)]"
          >
            <span className="yj-guide-halo pointer-events-none absolute bottom-2 left-1/2 h-11 w-11 -translate-x-1/2 rounded-full bg-orange-300/45 blur-[6px]" />
            <span className="yj-guide-breathe relative">
              <XiaoyiMascotFigure width={64} />
            </span>
            <span className="pointer-events-none absolute -top-2 right-1.5 rounded-full bg-white/90 px-1.5 py-0.5 text-[9px] font-medium text-orange-700 shadow-sm ring-1 ring-orange-100">
              小议
            </span>
          </button>
        </div>
      )}

      {panelOpen && (
        <>
          <div className="fixed inset-0 z-40 bg-stone-900/25 sm:hidden" onClick={closePanel} aria-hidden />
          <div
            data-testid="global-guide-panel"
            className="yj-sheet-in fixed inset-x-3 bottom-[calc(var(--yj-tabbar-h)+env(safe-area-inset-bottom)+0.75rem)] z-50 overflow-hidden rounded-3xl bg-white shadow-[0_28px_60px_-24px_rgba(60,40,20,0.55)] ring-1 ring-orange-100 sm:inset-x-auto sm:bottom-6 sm:right-6 sm:w-[380px]"
            style={keyboardOffset > 0 ? { bottom: keyboardOffset + 12 } : undefined}
          >
            <div className="relative bg-gradient-to-br from-[#FF7A45] via-[#fb7c3c] to-[#f97316] px-4 pb-4 pt-4 text-white">
              <div className="flex items-start gap-3">
                <span className="shrink-0 rounded-2xl bg-white/25 p-1">
                  <XiaoyiFace size={42} />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-[10px] uppercase tracking-[0.18em] text-white/75">议见 · 全局向导</p>
                  <p className="mt-0.5 text-[15px] font-semibold leading-5">你好，我是你的社区助手小议</p>
                  <p className="mt-1 text-[11px] leading-5 text-white/85">
                    你可以问我：“怎么发起投票？”、“议事怎么才能达成共识？”、“咱们小区以前修过哪里？”
                  </p>
                </div>
                <button
                  type="button"
                  onClick={closePanel}
                  aria-label="收起小议面板"
                  className="shrink-0 rounded-full bg-white/20 px-2 py-0.5 text-sm leading-5 text-white/90 transition hover:bg-white/30"
                >
                  ×
                </button>
              </div>
            </div>

            <div className="max-h-[62vh] overflow-y-auto px-4 py-3">
              <p className="rounded-xl bg-orange-50/70 px-3 py-2 text-[11px] leading-5 text-orange-900">
                {contextLineOf(pathname, snapshot.location)}
              </p>

              <div className="mt-3 flex flex-wrap gap-1.5">
                {SUGGESTIONS.map((question) => (
                  <button
                    key={question}
                    type="button"
                    data-testid="global-guide-suggestion"
                    onClick={() => setAnswer(answerFor(question, { ...snapshot, pathname }))}
                    className="rounded-full border border-orange-200 bg-white px-2.5 py-1 text-[11px] text-orange-800 transition hover:border-orange-400 hover:bg-orange-50"
                  >
                    {question}
                  </button>
                ))}
              </div>

              <div aria-live="polite">
                {answer ? (
                  <div
                    data-testid="global-guide-answer"
                    className="yj-bubble-in mt-3 rounded-2xl bg-gray-50 p-3 ring-1 ring-stone-100"
                  >
                    <p className="whitespace-pre-line text-[13px] leading-6 text-stone-700">{answer.text}</p>
                    {answer.ctas.length > 0 && (
                      <div className="mt-2.5 flex flex-wrap gap-1.5">
                        {answer.ctas.map((cta) => (
                          <button
                            key={cta.label}
                            type="button"
                            onClick={() => handleCta(cta)}
                            className="yj-press rounded-full bg-[#0D9488] px-3 py-1.5 text-[11px] font-medium text-white transition hover:bg-teal-700"
                          >
                            {cta.label} →
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                ) : (
                  <p className="mt-3 text-[11px] leading-5 text-stone-400">
                    点上面的问题，或者直接输入你想问的。我只做引导和整理，不替你投票、不判断谁对谁错。
                  </p>
                )}
              </div>
            </div>

            <form onSubmit={submitQuestion} className="flex items-center gap-2 border-t border-stone-100 px-3 py-2.5">
              <input
                value={input}
                onChange={(event) => setInput(event.target.value)}
                placeholder="问小议：怎么发起投票？"
                data-testid="global-guide-input"
                className="min-w-0 flex-1 rounded-full border border-stone-200 bg-gray-50 px-3 py-2 text-[13px] outline-none transition focus:border-orange-300 focus:bg-white"
              />
              <button
                type="submit"
                disabled={!input.trim()}
                className="shrink-0 rounded-full bg-[#FF7A45] px-3.5 py-2 text-[12px] font-medium text-white transition hover:bg-[#ff8a5c] disabled:opacity-40"
              >
                问
              </button>
            </form>
          </div>
        </>
      )}
    </div>
  );
}
