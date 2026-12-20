"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { XiaoyiFace } from "@/components/room/xiaoyi-mascot";

interface TaskRow {
  id: string;
  issue_id: string;
  description: string;
  status: string;
}

interface PublicIssue {
  id: string;
  title: string;
  summary?: string;
}

interface MembershipInfo {
  community_name?: string;
  status?: "joined" | "pending" | "none";
  needs_community?: boolean;
}

const GUIDE_KEY = "yijian.butler.guide.v2";

/**
 * 第六十九阶段 T0 总管家（小议，唯一入口）：
 * 首次进入消息工作区先分步引导（小区/审批、正在讨论的议题、大群能做什么、我可以先做什么），
 * 之后保留「今天有 N 件事等你」一键直达；无待办时推荐议题或社区动态，不冷冰冰显示 0 件事。
 * 总管家只引导，不替用户做决定。
 */
export function TodayButler() {
  const [count, setCount] = useState(0);
  const [firstAction, setFirstAction] = useState<{ label: string; href: string } | null>(null);
  const [needsProfile, setNeedsProfile] = useState(false);
  const [issues, setIssues] = useState<PublicIssue[]>([]);
  const [membership, setMembership] = useState<MembershipInfo>({ status: "none" });
  const [latestPost, setLatestPost] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [guideOpen, setGuideOpen] = useState(false);
  const [guideStep, setGuideStep] = useState(0);

  useEffect(() => {
    let active = true;
    try {
      const done = window.localStorage.getItem(GUIDE_KEY) === "done";
      if (!done) setGuideOpen(true);
    } catch {
      setGuideOpen(true);
    }
    (async () => {
      const safe = async (url: string) => {
        try {
          const response = await fetch(url, { cache: "no-store" });
          return response.ok ? await response.json() : null;
        } catch {
          return null;
        }
      };
      const [tasksPayload, mePayload, publicPayload, membershipPayload, postsPayload] = await Promise.all([
        safe("/api/me/tasks"),
        safe("/api/me"),
        safe("/api/public/issues"),
        safe("/api/community/membership"),
        safe("/api/community/posts"),
      ]);
      if (!active) return;
      const tasks = Array.isArray(tasksPayload?.tasks)
        ? (tasksPayload.tasks as TaskRow[]).filter((task) => task.status !== "done")
        : [];
      setCount(tasks.length);
      setFirstAction(tasks[0] ? { label: tasks[0].description, href: `/messages?c=${tasks[0].issue_id}` } : null);
      const persona = mePayload?.persona as { building?: string } | undefined;
      setNeedsProfile(!persona?.building);
      setIssues(Array.isArray(publicPayload?.issues) ? (publicPayload.issues as PublicIssue[]) : []);
      if (membershipPayload) {
        setMembership({
          community_name: typeof membershipPayload.community_name === "string" ? membershipPayload.community_name : "",
          status:
            membershipPayload.status === "joined" || membershipPayload.status === "pending"
              ? membershipPayload.status
              : "none",
          needs_community: Boolean(membershipPayload.needs_community),
        });
      }
      const posts = Array.isArray(postsPayload?.posts) ? (postsPayload.posts as Array<{ title?: string; body?: string }>) : [];
      const first = posts[0];
      setLatestPost(first ? (first.title || first.body || "").slice(0, 42) : null);
      setLoading(false);
    })();
    return () => {
      active = false;
    };
  }, []);

  function closeGuide() {
    setGuideOpen(false);
    try {
      window.localStorage.setItem(GUIDE_KEY, "done");
    } catch {
      // ignore
    }
  }

  function reopenGuide() {
    setGuideStep(0);
    setGuideOpen(true);
  }

  if (loading) return null;

  const communityName = membership.community_name || "尚未选择小区";
  const statusLabel =
    membership.status === "joined" ? "已通过审批，已在大群" : membership.status === "pending" ? "申请待管理员审批" : "还未加入大群";
  const recommend = issues[0] ?? null;
  const firstIssue = issues[0] ?? null;

  const steps = [
    {
      title: "我在哪个小区、是否已通过审批",
      body: (
        <div className="space-y-1 text-[11px] leading-5 text-stone-600">
          <p>
            当前小区：<span className="font-medium text-stone-800">{communityName}</span>
          </p>
          <p>
            审批状态：<span className={membership.status === "joined" ? "font-medium text-teal-700" : "font-medium text-orange-700"}>{statusLabel}</span>
          </p>
          {membership.status !== "joined" && (
            <Link href="/messages?c=community" className="inline-block text-teal-700 underline" data-testid="butler-onboarding-community">
              {membership.status === "pending" ? "查看审批状态 / 公开公告 →" : "去选择小区并申请加入 →"}
            </Link>
          )}
        </div>
      ),
    },
    {
      title: "本小区正在讨论的议题",
      body:
        issues.length === 0 ? (
          <p className="text-[11px] leading-5 text-stone-500">小区还没有公开议题。你可以先去大群聊聊，从一句话发起第一个议题。</p>
        ) : (
          <div className="space-y-1">
            {issues.slice(0, 2).map((issue) => (
              <Link
                key={issue.id}
                href={`/messages?c=${issue.id}`}
                data-testid="butler-onboarding-issue"
                className="block rounded-lg bg-white/80 px-2 py-1.5 text-[11px] leading-4 text-stone-700 ring-1 ring-orange-100 hover:bg-white"
              >
                {issue.title}
              </Link>
            ))}
          </div>
        ),
    },
    {
      title: "社区大群可以做什么",
      body: (
        <div className="space-y-1.5 text-[11px] leading-5 text-stone-600">
          <div className="flex flex-wrap gap-1.5">
            <span className="rounded-full bg-orange-50 px-2 py-0.5 text-orange-800">看公告</span>
            <span className="rounded-full bg-teal-50 px-2 py-0.5 text-teal-800">邻里互助</span>
            <span className="rounded-full bg-amber-50 px-2 py-0.5 text-amber-900">提金点子</span>
          </div>
          <p>也可以从一句话 @小议 发起议题，感兴趣的人再加入议题群。</p>
          {latestPost && <p className="truncate text-[10px] text-stone-400">最新动态：{latestPost}</p>}
        </div>
      ),
    },
    {
      title: "我可以先做什么",
      body: (
        <div className="flex flex-wrap gap-1.5">
          <Link
            href={firstIssue ? `/messages?c=${firstIssue.id}` : "/messages?c=community"}
            data-testid="butler-onboarding-go-issue"
            className="rounded-full bg-orange-600 px-2.5 py-1 text-[10px] font-medium text-white"
          >
            去看看议题
          </Link>
          <Link
            href="/messages?c=community"
            data-testid="butler-onboarding-go-community"
            className="rounded-full border border-teal-200 bg-white px-2.5 py-1 text-[10px] text-teal-800"
          >
            去大群打招呼
          </Link>
          <Link
            href="/me"
            data-testid="butler-onboarding-go-me"
            className="rounded-full border border-stone-200 bg-white px-2.5 py-1 text-[10px] text-stone-600"
          >
            完善楼栋与产权
          </Link>
        </div>
      ),
    },
  ];

  return (
    <section
      data-testid="today-butler"
      className="mx-2 mt-2 rounded-2xl border border-orange-100 bg-gradient-to-br from-orange-50/80 to-teal-50/50 px-2.5 py-2"
    >
      <div className="flex items-start gap-2">
        <XiaoyiFace size={30} state={guideOpen ? "speaking" : count > 0 ? "speaking" : "idle"} />
        <div className="min-w-0 flex-1">
          {membership.status !== "joined" ? (
            <p className="text-[11px] font-medium leading-4 text-stone-800" data-testid="today-butler-empty">
              {membership.status === "pending" ? "申请待管理员审批，先看看审批进度" : "先选择 / 申请加入小区"}
            </p>
          ) : count > 0 ? (
            <p className="text-[11px] font-medium leading-4 text-stone-800">
              今天有 <span data-testid="today-butler-count" className="text-orange-700">{count}</span> 件事等你
            </p>
          ) : (
            <p className="text-[11px] font-medium leading-4 text-stone-800" data-testid="today-butler-empty">
              今天还没有待办，先看看社区正在聊什么
            </p>
          )}

          {membership.status !== "joined" && (
            <Link
              href="/messages?c=community"
              data-testid="butler-community-guide"
              className="mt-1 block rounded-lg bg-white/85 px-2 py-1.5 text-[10px] font-medium leading-4 text-orange-800 ring-1 ring-orange-100 hover:bg-white"
            >
              {membership.status === "pending"
                ? `「${membership.community_name || "小区"}」申请待审批 · 查看审批状态 →`
                : "先选择 / 申请加入小区，通过后进大群、参与议事 →"}
            </Link>
          )}

          {guideOpen ? (
            <div data-testid="butler-onboarding" className="mt-1.5 rounded-xl bg-white/85 p-2 ring-1 ring-orange-100">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] font-medium text-orange-800">
                  总管家引导 · 第 {guideStep + 1}/4 步
                </span>
                <div className="flex gap-1">
                  {steps.map((_, index) => (
                    <span
                      key={index}
                      className={`h-1.5 w-1.5 rounded-full ${index === guideStep ? "bg-orange-600" : "bg-orange-200"}`}
                    />
                  ))}
                </div>
              </div>
              <p data-testid="butler-onboarding-step" className="mt-1.5 text-[11px] font-semibold text-stone-800">
                {steps[guideStep].title}
              </p>
              <div className="mt-1">{steps[guideStep].body}</div>
              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                {guideStep < steps.length - 1 ? (
                  <button
                    type="button"
                    data-testid="butler-onboarding-next"
                    onClick={() => setGuideStep((prev) => Math.min(steps.length - 1, prev + 1))}
                    className="rounded-full bg-orange-600 px-2.5 py-1 text-[10px] font-medium text-white"
                  >
                    下一步
                  </button>
                ) : (
                  <button
                    type="button"
                    data-testid="butler-onboarding-finish"
                    onClick={closeGuide}
                    className="rounded-full bg-teal-700 px-2.5 py-1 text-[10px] font-medium text-white"
                  >
                    我知道了，开始用
                  </button>
                )}
                <button
                  type="button"
                  data-testid="butler-onboarding-skip"
                  onClick={closeGuide}
                  className="text-[10px] text-stone-400 hover:underline"
                >
                  跳过引导
                </button>
              </div>
            </div>
          ) : (
            <>
              {needsProfile ? (
                <Link
                  href="/me"
                  data-testid="today-butler-onboard"
                  className="mt-1 block rounded-lg bg-white/80 px-2 py-1.5 text-[10px] leading-4 text-orange-800 ring-1 ring-orange-100"
                >
                  先告诉我你住哪栋、想解决什么 →
                </Link>
              ) : firstAction ? (
                <Link
                  href={firstAction.href}
                  data-testid="today-butler-action"
                  className="mt-1 block truncate rounded-lg bg-white/80 px-2 py-1.5 text-[10px] font-medium leading-4 text-orange-800 ring-1 ring-orange-100 hover:bg-white"
                >
                  去处理：{firstAction.label} →
                </Link>
              ) : recommend ? (
                <Link
                  href={`/messages?c=${recommend.id}`}
                  data-testid="today-butler-recommend"
                  className="mt-1 block rounded-lg bg-white/80 px-2 py-1.5 text-[10px] leading-4 text-teal-800 ring-1 ring-teal-100 hover:bg-white"
                >
                  <span className="block truncate">推荐先看：{recommend.title} →</span>
                  {latestPost && <span className="mt-0.5 block truncate text-[10px] text-stone-400">社区动态：{latestPost}</span>}
                </Link>
              ) : (
                <p className="mt-0.5 text-[10px] leading-4 text-stone-500">想聊什么，去大群或议小伴说一句就行。</p>
              )}
              <div className="mt-1 flex flex-wrap gap-1.5 text-[10px]">
                <Link href="/messages?c=community" className="text-orange-700 hover:underline">
                  去大群
                </Link>
                <Link href="/messages?c=companion" className="text-teal-700 hover:underline">
                  问议小伴
                </Link>
                <Link href="/me" className="text-stone-500 hover:underline">
                  我的
                </Link>
                <button type="button" onClick={reopenGuide} data-testid="butler-guide-reopen" className="text-stone-400 hover:underline">
                  看引导
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </section>
  );
}
