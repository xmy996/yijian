"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AppNav } from "@/components/app-nav";
import { XiaoyiFace } from "@/components/room/xiaoyi-mascot";
import { CaseTicket } from "@/components/service/case-ticket";
import { useHoldToTalk } from "@/lib/use-hold-to-talk";
import { receiveGuest, needsLoginToContinue, type GuestReply } from "@/lib/guest-reception";
import { WAITER_ORDER, getWaiterProfile, type WaiterId } from "@/lib/agent-persona";
import { createGuestCase, readGuestCase, clearResumeCase, saveResumeCase, type GuestCase } from "@/lib/service-case";
import { pickRevisit, type RevisitHint } from "@/lib/service-revisit";

interface PublicIssueItem {
  id: string;
  title: string;
  summary: string;
  stage: string;
}

interface Turn {
  id: string;
  role: "guest" | "concierge";
  text: string;
  reply?: GuestReply;
}

const STAGE_LABELS: Record<string, string> = {
  FRAMING: "梳理分歧",
  POSITIONING: "提出主张",
  HYBRIDIZING: "方案盲评",
  CONSOLIDATING: "确认共识",
  CLOSED: "已结案",
  PAUSED: "已暂停",
  PAUSED_REPORT: "阶段报告",
  DRAFT: "草稿",
};

const OPENING =
  "欢迎来到议见。你今天想办哪件事？不用想流程，我带你走。";

/** 议见社区服务大厅：门迎接待 + 三条主动线 + 今日值班服务员 */
export function ServiceLobby() {
  const [loggedIn, setLoggedIn] = useState(false);
  const [issues, setIssues] = useState<PublicIssueItem[]>([]);
  const [issuesFailed, setIssuesFailed] = useState(false);
  const [issuesLoaded, setIssuesLoaded] = useState(false);
  const [input, setInput] = useState("");
  const [turns, setTurns] = useState<Turn[]>([]);
  const [activeWaiter, setActiveWaiter] = useState<WaiterId | null>(null);
  // 每条消息独立自增 key，避免 slice 后 `g-${prev.length}` 撞 key
  const turnSeqRef = useRef(0);
  const router = useRouter();
  const [caseInfo, setCaseInfo] = useState<GuestCase | null>(null);
  const [revisit, setRevisit] = useState<RevisitHint | null>(null);

  const hold = useHoldToTalk((text) => {
    send(text);
  });

  useEffect(() => {
    let active = true;
    void fetch("/api/session", { cache: "no-store" })
      .then(async (response) => (response.ok ? ((await response.json()) as { logged_in?: boolean }) : null))
      .then((payload) => {
        if (active && payload) setLoggedIn(Boolean(payload.logged_in));
      })
      .catch(() => null);
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    void fetch("/api/public/issues", { cache: "no-store" })
      .then(async (response) => (response.ok ? ((await response.json()) as { issues?: PublicIssueItem[] }) : null))
      .then((payload) => {
        if (!active) return;
        if (payload && Array.isArray(payload.issues)) {
          setIssues(payload.issues.slice(0, 6));
          setIssuesFailed(false);
        } else {
          setIssuesFailed(true);
        }
      })
      .catch(() => {
        if (active) setIssuesFailed(true);
      })
      .finally(() => {
        if (active) setIssuesLoaded(true);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    setCaseInfo(readGuestCase());
  }, []);

  // 回访：登录后只读真实议题档案与履约任务，没有记录就不显示
  useEffect(() => {
    if (!loggedIn) {
      setRevisit(null);
      return;
    }
    let active = true;
    void (async () => {
      try {
        const [meResponse, taskResponse] = await Promise.all([
          fetch("/api/me", { cache: "no-store" }).catch(() => null),
          fetch("/api/me/tasks", { cache: "no-store" }).catch(() => null),
        ]);
        if (!active) return;
        const me = meResponse && meResponse.ok
          ? ((await meResponse.json().catch(() => null)) as { archive?: Parameters<typeof pickRevisit>[0]["archive"] } | null)
          : null;
        const tasksPayload = taskResponse && taskResponse.ok
          ? ((await taskResponse.json().catch(() => null)) as { tasks?: Parameters<typeof pickRevisit>[0]["tasks"] } | null)
          : null;
        setRevisit(pickRevisit({ archive: me?.archive ?? null, tasks: tasksPayload?.tasks ?? null }));
      } catch {
        if (active) setRevisit(null);
      }
    })();
    return () => {
      active = false;
    };
  }, [loggedIn]);

  function send(raw: string) {
    const text = raw.trim();
    if (!text) return;
    const reply = receiveGuest(text);
    turnSeqRef.current += 1;
    const seq = turnSeqRef.current;
    setTurns((prev) =>
      [
        ...prev,
        { id: `g-${seq}`, role: "guest" as const, text },
        { id: `c-${seq}`, role: "concierge" as const, text: reply.reply, reply },
      ].slice(-8)
    );
    // 议管家把用户说的事记成一张本机委托单（不写社区业务表）
    const record = createGuestCase({ title: text, intent: reply.intent, lastWaiter: "concierge" });
    setCaseInfo(record);
    // 需要登记才能办的事：立刻落一份交接摘要，用户改走顶部/底部/卡片登录也丢不了
    if (record && needsLoginToContinue(reply.intent)) saveResumeCase(record);
    // 不需要登记的事（如先看公开议题）清掉旧交接，避免登录后弹出过期的接手卡
    else clearResumeCase();
    setInput("");
  }

  /** 只负责把当前委托存成一次性交接摘要（不改跳转，供所有登录入口复用） */
  function rememberCase() {
    const current = caseInfo ?? readGuestCase();
    // 只有“需要登记才能办”的委托才带进登录；看公开议题 / 逛演示沙盘不应被写成待办
    if (current && needsLoginToContinue(current.intent)) saveResumeCase(current);
    else clearResumeCase();
  }

  /** 去登记：先保存交接摘要，再跳登录，登录后由小议在消息页接手 */
  function handleLoginNav() {
    rememberCase();
    router.push("/login?redirectTo=%2Fmessages");
  }

  function pickQuick(label: string) {
    send(label);
  }

  return (
    <>
      <AppNav />
      <main className="mx-auto w-full max-w-[1080px] px-3 pb-28 pt-4 md:px-6 md:pb-16" data-testid="service-lobby">
        {/* 门迎迎宾 */}
        <section className="overflow-hidden rounded-3xl border border-orange-200 bg-gradient-to-br from-[#fff7ee] via-white to-teal-50/60 shadow-[0_20px_50px_-32px_rgba(120,70,20,0.5)]">
          <div className="px-4 pb-4 pt-5 md:px-7 md:pb-6 md:pt-7">
            <div className="flex items-start gap-3">
              <span className="shrink-0 rounded-2xl bg-white/70 p-1 ring-1 ring-orange-100">
                <XiaoyiFace size={52} state="listening" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-[11px] font-medium tracking-wide text-orange-700">议管家 · 门迎 / 领位</p>
                <h1
                  data-testid="lobby-greeting"
                  className="mt-1 text-[17px] font-semibold leading-6 text-stone-800 md:text-xl"
                >
                  {OPENING}
                </h1>
                <p className="mt-1 text-[11px] leading-5 text-stone-500">
                  一次只问一件事。不替你表态，也不替你创建议题——需要你点头的地方，我都会停下来问你。
                </p>
              </div>
            </div>

            {/* 对话区 */}
            {turns.length > 0 && (
              <div className="mt-4 space-y-2" data-testid="lobby-turns" aria-live="polite">
                {turns.map((turn) => (
                  <div
                    key={turn.id}
                    className={
                      turn.role === "guest"
                        ? "ml-auto max-w-[86%] rounded-2xl rounded-br-md bg-orange-600 px-3 py-2 text-[13px] leading-5 text-white"
                        : "max-w-[90%] rounded-2xl rounded-tl-md bg-white px-3 py-2 text-[13px] leading-6 text-stone-700 ring-1 ring-orange-100"
                    }
                  >
                    {turn.text}
                    {turn.reply?.nextAction && (
                      <Link
                        href={turn.reply.nextAction.href ?? "/#lobby-public-issues"}
                        onClick={() => {
                          // 走「去登记 / 登录 →」这条自然路径时也要先落交接摘要
                          if (turn.reply?.nextAction?.href?.startsWith("/login")) rememberCase();
                        }}
                        data-testid="lobby-next-action"
                        className="mt-2 inline-flex rounded-full bg-[#0D9488] px-3 py-1.5 text-[11px] font-medium text-white transition hover:bg-teal-700"
                      >
                        {turn.reply.nextAction.label} →
                      </Link>
                    )}
                  </div>
                ))}
              </div>
            )}

            {/* 回访：只读真实议题 / 履约任务；没有记录就不出现 */}
            {revisit && (
              <div
                data-testid="lobby-revisit"
                className="mt-3 flex items-start gap-2 rounded-2xl border border-sky-200 bg-sky-50/70 px-3 py-2"
              >
                <div className="min-w-0 flex-1">
                  <p className="text-[10px] font-medium text-sky-800">回访 · 上次那件事</p>
                  <p className="mt-0.5 text-[12px] leading-5 text-stone-700">{revisit.line}</p>
                  <Link
                    href={revisit.href}
                    className="mt-1 inline-flex rounded-full bg-sky-700 px-2.5 py-1 text-[10px] font-medium text-white hover:bg-sky-800"
                  >
                    接着看 →
                  </Link>
                </div>
              </div>
            )}

            {/* 委托单：门厅说的事先记在这台设备上；只有需要登记才能办的才给“去登记”下一步 */}
            {caseInfo && needsLoginToContinue(caseInfo.intent) && (
              <div className="mt-3">
                <CaseTicket
                  caseInfo={caseInfo}
                  compact
                  trail={["议管家", "小议"]}
                  nextLabel="去登记，继续这件事"
                  onNext={handleLoginNav}
                />
              </div>
            )}

            {/* 快捷回复 */}
            <div className="mt-3 flex flex-wrap gap-1.5">
              {["先看看公开议题", "我住在本小区", "先体验一下"].map((label) => (
                <button
                  key={label}
                  type="button"
                  data-testid="lobby-quick-reply"
                  onClick={() => pickQuick(label)}
                  className="rounded-full border border-orange-200 bg-white px-3 py-1.5 text-[11px] text-orange-800 transition hover:border-orange-400 hover:bg-orange-50"
                >
                  {label}
                </button>
              ))}
            </div>

            {/* 说话 / 输入 */}
            <form
              onSubmit={(event) => {
                event.preventDefault();
                send(input);
              }}
              className="mt-3 flex items-center gap-2"
            >
              <input
                value={input}
                onChange={(event) => setInput(event.target.value)}
                data-testid="lobby-input"
                maxLength={300}
                placeholder="直接说事：电梯费分摊、停车位、想先看看……"
                className="min-w-0 flex-1 rounded-full border border-orange-200 bg-white px-3.5 py-2.5 text-sm outline-none transition focus:border-orange-400"
              />
              <button
                type="button"
                data-testid="lobby-hold-to-talk"
                onPointerDown={hold.start}
                onPointerUp={hold.stop}
                onPointerLeave={hold.stop}
                className={`shrink-0 rounded-full px-3 py-2.5 text-[12px] font-medium transition ${
                  hold.listening ? "bg-[#FF7A45] text-white" : "border border-orange-200 bg-white text-orange-800"
                }`}
              >
                {hold.listening ? "松手结束" : "按住说话"}
              </button>
              <button
                type="button"
                onClick={() => send(input)}
                disabled={!input.trim()}
                data-testid="lobby-send"
                className="shrink-0 rounded-full bg-[#FF7A45] px-4 py-2.5 text-[12px] font-medium text-white transition hover:bg-[#ff8a5c] disabled:opacity-40"
              >
                说给议管家
              </button>
            </form>
            {(hold.notice || hold.live) && (
              <p data-testid="lobby-voice-notice" className="mt-2 text-[11px] leading-5 text-amber-800">
                {hold.notice ?? hold.live}
              </p>
            )}
            {!hold.supported && (
              <p className="mt-2 text-[11px] leading-5 text-stone-400">
                当前浏览器不支持语音识别，可以直接打字，一样能办。
              </p>
            )}
          </div>

          {/* 三条主动线 */}
          <div className="grid gap-2 border-t border-orange-100 bg-white/70 px-4 py-3 md:grid-cols-3 md:px-6 md:py-4">
            <Link
              href={loggedIn ? "/messages" : "/login?redirectTo=%2Fmessages"}
              onClick={loggedIn ? undefined : rememberCase}
              data-testid="lobby-action-resident"
              className="yj-press rounded-2xl border border-orange-200 bg-white px-3.5 py-3 transition hover:-translate-y-0.5 hover:border-orange-400 hover:shadow-sm"
            >
              <span className="block text-sm font-semibold text-stone-800">
                {loggedIn ? "进入我的社区" : "我住在本小区"}
              </span>
              <span className="mt-1 block text-[11px] leading-4 text-stone-500">
                {loggedIn ? "议事、表态、看履约" : "登记后进社区，议事、表态、看履约"}
              </span>
            </Link>
            <a
              href="#lobby-public-issues"
              data-testid="lobby-action-public"
              className="yj-press rounded-2xl border border-teal-200 bg-white px-3.5 py-3 transition hover:-translate-y-0.5 hover:border-teal-400 hover:shadow-sm"
            >
              <span className="block text-sm font-semibold text-stone-800">先看看小区在议什么</span>
              <span className="mt-1 block text-[11px] leading-4 text-stone-500">不登录也能看公开议题</span>
            </a>
            <Link
              href="/demo"
              data-testid="lobby-action-demo"
              className="yj-press rounded-2xl border border-stone-200 bg-white px-3.5 py-3 transition hover:-translate-y-0.5 hover:border-stone-400 hover:shadow-sm"
            >
              <span className="block text-sm font-semibold text-stone-800">先体验一下</span>
              <span className="mt-1 block text-[11px] leading-4 text-stone-500">进演示沙盘，随便点，不影响真实社区</span>
            </Link>
          </div>
        </section>

        {loggedIn && (
          <div className="mt-3 flex flex-wrap items-center gap-2 rounded-2xl border border-teal-200 bg-teal-50/70 px-3.5 py-2.5">
            <p className="text-[11px] leading-5 text-teal-900">你已经登记过了，可以直接进社区。</p>
            <Link
              href="/messages"
              data-testid="lobby-enter-community"
              className="rounded-full bg-teal-700 px-3.5 py-1.5 text-[11px] font-medium text-white hover:bg-teal-800"
            >
              进入我的社区 →
            </Link>
          </div>
        )}

        {/* 社区正在发生 */}
        <section id="lobby-public-issues" className="mt-4 scroll-mt-20 rounded-3xl border border-orange-100 bg-white/80 p-3.5 md:p-5">
          <div className="flex flex-wrap items-baseline justify-between gap-1">
            <h2 className="text-sm font-semibold text-stone-800">社区正在发生</h2>
            <span className="text-[10px] text-stone-400">公开议题 · 只读，不显示成员与发言</span>
          </div>
          {!issuesLoaded && <p className="mt-2 text-[12px] text-stone-400">正在看看邻居们在议什么…</p>}
          {issuesLoaded && issues.length === 0 && (
            <div className="mt-2 rounded-2xl border border-dashed border-stone-200 bg-white px-3 py-3">
              <p className="text-[12px] leading-5 text-stone-500">
                {issuesFailed ? "暂时没读到公开议题。" : "这个小区暂时还没有公开议题。"}
              </p>
              <Link
                href="/login?redirectTo=%2Fmessages"
                onClick={rememberCase}
                className="mt-2 inline-flex rounded-full bg-orange-600 px-3 py-1.5 text-[11px] font-medium text-white hover:bg-orange-700"
              >
                去登录看看 →
              </Link>
            </div>
          )}
          {issues.length > 0 && (
            <div className="mt-2 grid gap-2 md:grid-cols-2">
              {issues.map((issue) => (
                <Link
                  key={issue.id}
                  href={`/issue/${issue.id}/room`}
                  data-testid="lobby-public-issue"
                  className="block rounded-2xl border border-orange-100 bg-white px-3 py-2.5 transition hover:border-orange-300 hover:shadow-sm"
                >
                  <div className="flex items-center justify-between gap-2">
                    <p className="line-clamp-1 text-[13px] font-medium text-stone-800">{issue.title}</p>
                    <span className="shrink-0 rounded-full bg-orange-50 px-2 py-0.5 text-[10px] text-orange-700">
                      {STAGE_LABELS[issue.stage] ?? issue.stage}
                    </span>
                  </div>
                  {issue.summary && (
                    <p className="mt-1 line-clamp-2 text-[11px] leading-4 text-stone-500">{issue.summary}</p>
                  )}
                  <p className="mt-1 text-[10px] text-orange-700">先看看公开讨论 →</p>
                </Link>
              ))}
            </div>
          )}
        </section>

        {/* 今天值班的服务员 */}
        <section className="mt-4 rounded-3xl border border-orange-100 bg-white/80 p-3.5 md:p-5" data-testid="lobby-waiters">
          <div className="flex flex-wrap items-baseline justify-between gap-1">
            <h2 className="text-sm font-semibold text-stone-800">今天值班的服务员</h2>
            <span className="text-[10px] text-stone-400">七个岗位 · 按事项分工，不用你自己挑</span>
          </div>
          <div className="mt-2.5 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {WAITER_ORDER.map((id) => {
              const waiter = getWaiterProfile(id);
              const open = activeWaiter === id;
              const guestBlocked = !loggedIn && id !== "concierge";
              return (
                <div
                  key={id}
                  data-testid="lobby-waiter-card"
                  data-waiter={id}
                  className={`rounded-2xl border bg-white px-3 py-2.5 transition ${
                    open ? "border-orange-300 shadow-sm" : "border-orange-100"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setActiveWaiter(open ? null : id)}
                    aria-expanded={open}
                    className="flex w-full items-start gap-2 text-left"
                  >
                    <span className="shrink-0 text-lg leading-6" aria-hidden>
                      {waiter.emoji}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-1.5">
                        <span className="text-[13px] font-semibold text-stone-800">{waiter.name}</span>
                        <span className="rounded-full bg-orange-50 px-1.5 py-0.5 text-[9px] text-orange-700">
                          {waiter.post}
                        </span>
                      </span>
                      <span className="mt-0.5 block text-[11px] leading-4 text-stone-500">{waiter.dutyLine}</span>
                    </span>
                    <span className="shrink-0 text-[10px] text-stone-300">{open ? "▲" : "▼"}</span>
                  </button>
                  {open && (
                    <div className="mt-2 space-y-1.5 border-t border-dashed border-orange-100 pt-2">
                      <p className="text-[11px] leading-5 text-stone-600">{waiter.dutyDetail}</p>
                      <p className="text-[10px] leading-4 text-stone-400">口吻：{waiter.tone}</p>
                      {guestBlocked ? (
                        <p className="rounded-xl bg-amber-50 px-2.5 py-1.5 text-[10px] leading-4 text-amber-900">
                          找{waiter.name}要先登记：登录后由小议在议事厅接待，再按需要请
                          {waiter.name}接力。
                          <Link href="/login?redirectTo=%2Fmessages" onClick={rememberCase} className="ml-1 underline">
                            去登录
                          </Link>
                        </p>
                      ) : (
                        <div className="rounded-xl bg-teal-50/70 px-2.5 py-1.5 text-[10px] leading-4 text-teal-900">
                          <p>
                            进社区后，在消息或议题里直接点名「{waiter.name}」，小议会按事项请 TA 接力。
                          </p>
                          <Link
                            href={id === "companion" ? "/messages?c=companion" : "/messages"}
                            className="mt-1 inline-flex underline"
                          >
                            进入社区找 TA →
                          </Link>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          <p className="mt-2.5 text-[10px] leading-4 text-stone-400">
            服务员只负责自己的那一段：不替任何人表态、投票，也不越过确认卡替你决定。
          </p>
        </section>
      </main>
    </>
  );
}
