"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { AppNav } from "@/components/app-nav";
import { XiaoyiFace, XiaoyiMascotFigure } from "@/components/room/xiaoyi-mascot";
import { HomeTour } from "@/components/home-tour";
import type { IssueListItem } from "@/lib/app-options";

interface FeedPost {
  id: string;
  kind: "announcement" | "mutual_aid";
  title: string | null;
  body: string;
  author_name: string;
  created_at: string;
}

interface MyTask {
  id: string;
  description: string;
  due_date: string | null;
  status: string;
  issue_title: string;
}

/** 按当前时段给一句自然的问候 */
function greetingOf(hour: number): string {
  if (hour < 6) return "夜深了";
  if (hour < 11) return "早上好";
  if (hour < 14) return "中午好";
  if (hour < 18) return "下午好";
  return "晚上好";
}

/** 我需要表态：正在立场表达，或进行中的极简表决 */
function needsStance(issue: IssueListItem): boolean {
  if (issue.current_stage === "POSITIONING") return true;
  return issue.template_type === "quick_poll" && issue.current_stage !== "CLOSED";
}

function shortTime(value: string): string {
  return new Date(value).toLocaleString("zh-CN", {
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export default function HomePage() {
  const [issues, setIssues] = useState<IssueListItem[]>([]);
  const [tasks, setTasks] = useState<MyTask[]>([]);
  const [posts, setPosts] = useState<FeedPost[]>([]);
  const [locationShort, setLocationShort] = useState<string | null>(null);
  const [locationFull, setLocationFull] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [needsLogin, setNeedsLogin] = useState(false);
  const [greeting, setGreeting] = useState("你好");

  // 问候语按客户端本地时间计算，避免服务端渲染与浏览器时区不一致
  useEffect(() => {
    setGreeting(greetingOf(new Date().getHours()));
  }, []);

  useEffect(() => {
    let active = true;
    void fetch("/api/issues", { cache: "no-store" })
      .then(async (response) => {
        if (response.status === 401) {
          if (active) setNeedsLogin(true);
          return null;
        }
        const payload = (await response.json()) as {
          issues?: IssueListItem[];
          community_name?: string;
          location_short?: string;
          location_full?: string;
        };
        if (active) {
          setIssues((payload.issues ?? []).filter((issue) => !issue.archived));
          setLocationShort(payload.location_short ?? payload.community_name ?? null);
          setLocationFull(payload.location_full ?? payload.community_name ?? null);
        }
        return null;
      })
      .catch(() => undefined)
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  // 我的待办任务（跨议题汇总）
  useEffect(() => {
    let active = true;
    void fetch("/api/me/tasks", { cache: "no-store" })
      .then(async (response) => (response.ok ? ((await response.json()) as { tasks?: MyTask[] }) : null))
      .then((payload) => {
        if (active) setTasks(payload?.tasks ?? []);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  // 社区最新动态（居委会公告 / 邻居互助）
  useEffect(() => {
    let active = true;
    void fetch("/api/community/posts", { cache: "no-store" })
      .then(async (response) => (response.ok ? ((await response.json()) as { posts?: FeedPost[] }) : null))
      .then((payload) => {
        if (active) setPosts(payload?.posts ?? []);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  const pendingIssues = useMemo(() => issues.filter(needsStance), [issues]);
  const pendingTasks = useMemo(() => tasks.filter((task) => task.status !== "done"), [tasks]);

  // 最新动态优先展示居委会公告，其次邻居互助，最后回落到热点议题
  const latestPost = useMemo(
    () => posts.find((post) => post.kind === "announcement") ?? posts[0] ?? null,
    [posts]
  );
  const hotIssue = issues[0] ?? null;

  const communityName = locationShort ?? "小区";
  const totalTodo = pendingIssues.length + pendingTasks.length;

  return (
    <>
      <AppNav />
      <main className="mx-auto w-full max-w-[1200px] px-4 pb-16 pt-6 sm:px-6 sm:pt-8">
        {/* 轻量问候，替代原来的巨型横幅 */}
        <header className="flex flex-wrap items-end justify-between gap-3">
          <div className="min-w-0">
            {locationFull && (
              <p className="flex items-center gap-1.5 text-xs text-stone-400">
                <span aria-hidden>📍</span>
                <span className="truncate">{locationFull}</span>
              </p>
            )}
            <h1 data-testid="home-greeting" className="mt-1 text-2xl font-semibold tracking-tight text-stone-900 sm:text-3xl">
              {greeting}，{communityName}的邻居们。
            </h1>
            <p className="mt-1.5 text-sm leading-6 text-stone-500">
              {loading
                ? "正在看看小区里今天有什么新鲜事…"
                : totalTodo > 0
                  ? "小议已经帮你把今天要做的事整理好了，先看这一屏就够。"
                  : "今天没有催你的事，去广场看看大家在议什么。"}
            </p>
          </div>
          <button
            type="button"
            data-testid="home-location-switch"
            onClick={() => window.dispatchEvent(new CustomEvent("yijian:open-location"))}
            className="yj-press shrink-0 rounded-full border border-orange-200 bg-white px-3 py-1.5 text-xs text-orange-700 transition hover:border-orange-400"
          >
            📍 切换小区
          </button>
        </header>

        {needsLogin && (
          <div className="mt-6 rounded-3xl border border-teal-200 bg-teal-50 p-6 text-sm text-teal-900">
            <p>登录后，小议才能帮你整理待办、盯着小区里的议题。</p>
            <Link
              href="/login"
              className="mt-3 inline-flex rounded-xl bg-[#0D9488] px-4 py-2 text-white transition hover:-translate-y-0.5 hover:bg-teal-700"
            >
              去登录 / 快速注册
            </Link>
          </div>
        )}

        <div className="mt-6 grid gap-4 lg:grid-cols-3">
          {/* 你的待办：核心卡片 */}
          <section
            data-testid="home-todo"
            className="relative rounded-3xl bg-white p-5 shadow-sm sm:p-6 lg:col-span-2"
          >
            {!loading && totalTodo > 0 && (
              <div className="pointer-events-none absolute -top-9 right-2 z-10 flex items-end gap-1 sm:-top-10 sm:right-3">
                <span className="yj-guide-peek inline-block">
                  <XiaoyiMascotFigure width={52} />
                </span>
                <Link
                  href={pendingIssues.length > 0 ? "/issues?filter=pending" : "/me"}
                  className="pointer-events-auto mb-4 max-w-[172px] rounded-2xl rounded-bl-sm bg-white px-2.5 py-1.5 text-[10px] leading-4 text-orange-800 shadow-[0_10px_24px_-16px_rgba(120,70,20,0.7)] ring-1 ring-orange-100 transition hover:-translate-y-0.5 hover:bg-orange-50 sm:mb-5 sm:max-w-none sm:text-[11px]"
                >
                  {pendingIssues.length > 0 ? (
                    <>
                      你有 {pendingIssues.length} 个表态没做哦，
                      <br />
                      点这里直接去 →
                    </>
                  ) : (
                    <>
                      你有 {pendingTasks.length} 个任务待处理，
                      <br />
                      点这里直接去 →
                    </>
                  )}
                </Link>
              </div>
            )}
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <XiaoyiFace size={32} />
                <h2 className="text-sm font-semibold text-stone-800">小议帮你整理的待办</h2>
              </div>
              <Link
                href="/issues"
                data-testid="home-goto-square"
                className="text-xs text-stone-400 transition hover:text-orange-600"
              >
                议题广场 →
              </Link>
            </div>

            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <Link
                href="/issues?filter=pending"
                className="group flex flex-col justify-between rounded-2xl bg-gradient-to-br from-orange-50 to-white p-4 ring-1 ring-orange-100/70 transition hover:-translate-y-0.5 hover:shadow-sm"
              >
                <span className="text-xs text-orange-700">需要我表态</span>
                <span className="mt-2 flex items-end gap-1.5">
                  <span className="text-3xl font-semibold leading-none text-orange-600">
                    {loading ? "—" : pendingIssues.length}
                  </span>
                  <span className="pb-0.5 text-xs text-stone-500">个议题</span>
                </span>
                <span className="mt-2 line-clamp-1 text-[11px] text-stone-500">
                  {pendingIssues[0]?.title ?? "现在没有等你说话的议题"}
                </span>
                <span className="mt-2 text-[11px] font-medium text-orange-600 group-hover:underline">
                  {pendingIssues.length > 0 ? "去广场表个态 →" : "去广场看看 →"}
                </span>
              </Link>

              <Link
                href="/me"
                className="group flex flex-col justify-between rounded-2xl bg-gradient-to-br from-teal-50 to-white p-4 ring-1 ring-teal-100/70 transition hover:-translate-y-0.5 hover:shadow-sm"
              >
                <span className="text-xs text-teal-700">需要我处理</span>
                <span className="mt-2 flex items-end gap-1.5">
                  <span className="text-3xl font-semibold leading-none text-teal-600">
                    {loading ? "—" : pendingTasks.length}
                  </span>
                  <span className="pb-0.5 text-xs text-stone-500">个任务</span>
                </span>
                <span className="mt-2 line-clamp-1 text-[11px] text-stone-500">
                  {pendingTasks[0]?.description ?? "现在没有派给你的任务"}
                </span>
                <span className="mt-2 text-[11px] font-medium text-teal-700 group-hover:underline">
                  {pendingTasks.length > 0 ? "去我的任务处理 →" : "去我的看看 →"}
                </span>
              </Link>
            </div>

            {!loading && totalTodo === 0 && (
              <p className="mt-3 rounded-xl bg-gray-50 px-3 py-2 text-[11px] leading-5 text-stone-500">
                没有待办时，最快推进小区议事的方式是自己发起一个议题，让邻居有个说话的地方。
                <Link href="/issues?new=1" className="ml-1 font-medium text-orange-600 hover:underline">
                  + 发起新议题
                </Link>
              </p>
            )}
          </section>

          {/* 社区最新动态 */}
          <section data-testid="home-latest" className="rounded-3xl bg-white p-5 shadow-sm sm:p-6">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-sm font-semibold text-stone-800">社区最新动态</h2>
              <Link href="/community" className="text-xs text-stone-400 transition hover:text-orange-600">
                更多 →
              </Link>
            </div>

            {latestPost ? (
              <Link href="/community" className="mt-4 block rounded-2xl bg-gray-50 p-4 transition hover:bg-orange-50/60">
                <span className="inline-flex items-center gap-1 rounded-full bg-white px-2 py-0.5 text-[10px] text-stone-500">
                  {latestPost.kind === "announcement" ? "📢 居委会公告" : "🤝 邻居互助"}
                </span>
                {latestPost.title && (
                  <p className="mt-2 text-sm font-semibold leading-6 text-stone-800">{latestPost.title}</p>
                )}
                <p className="mt-1 line-clamp-3 text-xs leading-5 text-stone-600">{latestPost.body}</p>
                <p className="mt-2 text-[11px] text-stone-400">
                  {latestPost.author_name} · {shortTime(latestPost.created_at)}
                </p>
              </Link>
            ) : hotIssue ? (
              <Link
                href={`/issue/${hotIssue.id}/room`}
                className="mt-4 block rounded-2xl bg-gray-50 p-4 transition hover:bg-orange-50/60"
              >
                <span className="inline-flex items-center gap-1 rounded-full bg-white px-2 py-0.5 text-[10px] text-stone-500">
                  🔥 热点议题
                </span>
                <p className="mt-2 text-sm font-semibold leading-6 text-stone-800">{hotIssue.title}</p>
                <p className="mt-1 text-xs leading-5 text-stone-600">
                  {hotIssue.member_count} 人参与 · {hotIssue.pending_action}
                </p>
              </Link>
            ) : (
              <div className="mt-4 rounded-2xl border border-dashed border-stone-200 p-4 text-xs leading-6 text-stone-500">
                {loading ? "正在加载…" : "还没有新公告。居委会停水、修剪绿化、发放物资，都可以贴在这里。"}
                <Link href="/community" className="mt-2 block font-medium text-orange-600 hover:underline">
                  去社区动态看看 →
                </Link>
              </div>
            )}
          </section>
        </div>

        {/* 快捷入口：横向铺开的三个大卡片 */}
        <section data-testid="home-quick-links" className="mt-4 grid gap-4 sm:grid-cols-3">
          <Link
            href="/community"
            className="group flex items-start gap-4 rounded-3xl bg-gradient-to-br from-teal-50 via-white to-white p-5 shadow-sm ring-1 ring-teal-100/60 transition hover:-translate-y-0.5 hover:shadow-md"
          >
            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-white text-xl" aria-hidden>
              🏘️
            </span>
            <span className="min-w-0">
              <span className="block text-sm font-semibold text-stone-800">社区动态</span>
              <span className="mt-1 block text-[11px] leading-5 text-stone-500">
                居委会公告、邻居互助、社区故事，都在一条时间线上。
              </span>
              <span className="mt-2 block text-[11px] font-medium text-teal-700 group-hover:underline">去看看 →</span>
            </span>
          </Link>

          <Link
            href="/kb"
            className="group flex items-start gap-4 rounded-3xl bg-gradient-to-br from-indigo-50 via-white to-white p-5 shadow-sm ring-1 ring-indigo-100/60 transition hover:-translate-y-0.5 hover:shadow-md"
          >
            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-white text-xl" aria-hidden>
              📚
            </span>
            <span className="min-w-0">
              <span className="block text-sm font-semibold text-stone-800">议见智库</span>
              <span className="mt-1 block text-[11px] leading-5 text-stone-500">
                政策法规、真实案例、议事规则，每条都能点开溯源。
              </span>
              <span className="mt-2 block text-[11px] font-medium text-indigo-700 group-hover:underline">去查依据 →</span>
            </span>
          </Link>

          <Link
            href="/me"
            className="group flex items-start gap-4 rounded-3xl bg-gradient-to-br from-orange-50 via-white to-white p-5 shadow-sm ring-1 ring-orange-100/60 transition hover:-translate-y-0.5 hover:shadow-md"
          >
            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-white text-xl" aria-hidden>
              🪞
            </span>
            <span className="min-w-0">
              <span className="block text-sm font-semibold text-stone-800">我的议见分身</span>
              <span className="mt-1 block text-[11px] leading-5 text-stone-500">
                设置价值偏好和关注领域，让小议更懂你怎么想。
              </span>
              <span className="mt-2 block text-[11px] font-medium text-orange-600 group-hover:underline">去设置 →</span>
            </span>
          </Link>
        </section>
      </main>

      <HomeTour />
    </>
  );
}
