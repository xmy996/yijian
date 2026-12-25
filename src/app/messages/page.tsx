"use client";

import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from "react";
import Link from "next/link";
import { AppNav } from "@/components/app-nav";
import { RoomClient } from "@/components/room/room-client";
import { PollRoom } from "@/components/room/poll-room";
import { CompanionChat } from "@/components/messages/companion-chat";
import { CommunityGroupChat } from "@/components/messages/community-group-chat";
import { IssueContextPanel } from "@/components/messages/issue-context-panel";
import { DirectChat } from "@/components/messages/direct-chat";
import { TEMPLATE_OPTIONS } from "@/lib/app-options";
import {
  directConversationId,
  directConversationName,
  parseDirectConversationId,
} from "@/lib/direct-message";
import {
  parseStoredContext,
  serializeContext,
  type CompanionContext,
  type ContextOption,
} from "@/lib/companion-context";
import { TodayButler } from "@/components/messages/today-butler";
import { ResumeCaseCard } from "@/components/service/resume-case-card";
import { IncomingInvites } from "@/components/messages/incoming-invites";
import { IssueInviteButton } from "@/components/messages/issue-invite-button";
import { XiaoyiFace } from "@/components/room/xiaoyi-mascot";

const COMPANION_CONTEXT_KEY = "yijian.companion.context.v1";

interface Conversation {
  id: string;
  kind: "companion" | "community" | "issue" | "direct";
  name: string;
  preview: string;
  last_at: string | null;
  stage: string | null;
  template_type?: string | null;
  peer_id?: string;
  peer_name?: string;
  peer_role_label?: string;
}

const STAGE_LABEL: Record<string, string> = {
  DRAFT: "草稿",
  FRAMING: "塑形",
  POSITIONING: "立场",
  HYBRIDIZING: "方案",
  CONSOLIDATING: "固化",
  PAUSED: "暂停",
  PAUSED_REPORT: "报告",
  CLOSED: "结案",
};

const STAGE_STYLE: Record<string, string> = {
  DRAFT: "bg-slate-100 text-slate-600",
  FRAMING: "bg-amber-100 text-amber-800",
  POSITIONING: "bg-teal-100 text-teal-800",
  HYBRIDIZING: "bg-orange-100 text-orange-800",
  CONSOLIDATING: "bg-indigo-100 text-indigo-800",
  PAUSED: "bg-orange-100 text-orange-800",
  PAUSED_REPORT: "bg-rose-100 text-rose-800",
  CLOSED: "bg-slate-200 text-slate-600",
};

const READ_KEY = "yijian.messages.read";

const CAPABILITY_TOOLS: Array<{ key: string; label: string; hint: string }> = [
  { key: "kb", label: "智库 · 规范 / 案例 / 程序", hint: "查政策依据与议事程序" },
  { key: "precedent", label: "案例库 / 判例库", hint: "本小区已核实判例与全国案例" },
  { key: "fidelity", label: "履约台账 / 我的任务", hint: "承诺项、兑现率、截止时间" },
  { key: "points", label: "积分商城", hint: "贡献积分与兑换（能力层）" },
  { key: "compliance", label: "合规报告 / 程序自查", hint: "双过半、比价、留痕红线" },
];

function formatListTime(iso: string | null): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const now = new Date();
  const hh = String(date.getHours()).padStart(2, "0");
  const mm = String(date.getMinutes()).padStart(2, "0");
  const sameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();
  if (sameDay) return `${hh}:${mm}`;
  const yesterday = new Date(now.getTime() - 86400000);
  const isYesterday =
    date.getFullYear() === yesterday.getFullYear() &&
    date.getMonth() === yesterday.getMonth() &&
    date.getDate() === yesterday.getDate();
  if (isYesterday) return "昨天";
  return `${date.getMonth() + 1}月${date.getDate()}日`;
}

function templateLabel(value: string | null | undefined): string {
  if (!value) return "议事";
  const map: Record<string, string> = {
    elevator: "加装电梯",
    parking: "停车位",
    pet: "宠物",
    noise: "噪音",
    public_space: "公共空间",
    property_fee: "物业费",
    public_repair: "公共维修",
    public_funds: "公共资金",
    resource_allocation: "资源分配",
    behavior_norms: "行为规约",
    quick_poll: "极简表决",
  };
  return map[value] ?? value;
}

/** 聊天面板外壳：标题 + 可折叠上下文抽屉（默认收起，不抢聊天主视觉） */
function ChatShell({
  title,
  subtitle,
  badge,
  onBack,
  drawerContent,
  drawerLabel = "上下文",
  drawerSummary,
  testId,
  actions,
  children,
}: {
  title: string;
  subtitle?: string;
  badge?: ReactNode;
  actions?: ReactNode;
  onBack?: () => void;
  drawerContent?: ReactNode;
  drawerLabel?: string;
  drawerSummary?: string;
  testId?: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className="relative flex h-full min-h-0 w-full" data-testid={testId}>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center gap-2 border-b border-orange-100 bg-white/85 px-2 py-2 backdrop-blur md:px-4">
          <button
            type="button"
            onClick={onBack}
            aria-label="返回会话列表"
            data-testid="chat-back"
            className="shrink-0 rounded-full px-2 py-1 text-base text-stone-500 md:hidden"
          >
            ←
          </button>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5">
              <h2 className="truncate text-sm font-semibold text-stone-900 md:text-base" data-testid="chat-title">
                {title}
              </h2>
              {badge}
            </div>
            {subtitle && <p className="truncate text-[10px] text-stone-400 md:text-[11px]">{subtitle}</p>}
          </div>
          {actions}
          {drawerContent && (
            <button
              type="button"
              onClick={() => setOpen((prev) => !prev)}
              aria-expanded={open}
              data-testid="chat-drawer-toggle"
              className="shrink-0 rounded-full border border-orange-200 bg-white px-3 py-1.5 text-[11px] text-orange-800 transition hover:bg-orange-50"
            >
              {open ? (
                `收起${drawerLabel}`
              ) : drawerSummary ? (
                <span className="flex flex-col items-center leading-tight">
                  <span>{drawerLabel}</span>
                  <span className="text-[9px] font-normal text-orange-600/75" data-testid="chat-drawer-summary">
                    {drawerSummary}
                  </span>
                </span>
              ) : (
                drawerLabel
              )}
            </button>
          )}
        </header>
        <div className="min-h-0 flex-1 overflow-hidden">{children}</div>
      </div>
      {open && drawerContent && (
        <>
          <button
            type="button"
            aria-label="关闭上下文抽屉"
            onClick={() => setOpen(false)}
            className="absolute inset-0 z-30 bg-black/20 lg:hidden"
          />
          <aside
            data-testid="chat-drawer"
            className="absolute inset-y-0 right-0 z-40 w-[84%] max-w-xs overflow-y-auto border-l border-orange-100 bg-white p-3 shadow-2xl lg:static lg:z-0 lg:w-[280px] lg:max-w-none lg:shrink-0 lg:shadow-none"
          >
            {drawerContent}
          </aside>
        </>
      )}
    </div>
  );
}

/**
 * 第六十四阶段：统一「消息」工作区（微信式主从结构）。
 * - 左：会话列表（议小伴置顶私聊 → 社区大群 → 我参与的议题群）
 * - 右：当前聊天流（议小伴 / 社区大群 / 议题群 = 原议见厅聊天流）
 * - 最右：可折叠上下文抽屉，默认收起
 * - 移动端：消息页即会话列表，点入聊天；底部导航只保留「消息」「我的」
 */
export default function MessagesPage() {
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [readMap, setReadMap] = useState<Record<string, string>>({});
  const [companionTool, setCompanionTool] = useState<{ key: number; tool: string | null }>({ key: 0, tool: null });
  const [companionContext, setCompanionContext] = useState<CompanionContext>({
    key: "community",
    kind: "community",
    id: "community",
    label: "社区大群",
  });
  const [contextLoaded, setContextLoaded] = useState(false);
  const [issuePendingCount, setIssuePendingCount] = useState(0);
  const [showCreate, setShowCreate] = useState(false);
  const [createTitle, setCreateTitle] = useState("");
  const [createTemplate, setCreateTemplate] = useState<string>(TEMPLATE_OPTIONS[1].value);
  const [createDesc, setCreateDesc] = useState("");
  const [createBusy, setCreateBusy] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [listError, setListError] = useState<string | null>(null);

  const loadConversations = useCallback(async () => {
    try {
      const response = await fetch("/api/messages/conversations", { cache: "no-store" });
      const payload = (await response.json()) as { conversations?: Conversation[]; error?: string };
      if (!response.ok) throw new Error(payload.error ?? "会话列表加载失败");
      setConversations(payload.conversations ?? []);
      setListError(null);
    } catch (reason) {
      setListError(reason instanceof Error ? reason.message : "会话列表加载失败");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(READ_KEY);
      if (raw) setReadMap(JSON.parse(raw) as Record<string, string>);
      const storedContext = parseStoredContext(window.localStorage.getItem(COMPANION_CONTEXT_KEY));
      if (storedContext) setCompanionContext(storedContext);
    } catch {
      // 忽略本地存储不可用
    }
    setContextLoaded(true);
    void loadConversations();
  }, [loadConversations]);

  // 议小伴上下文默认停在上一次（localStorage），可手动或随场景切换
  const updateCompanionContext = useCallback((next: CompanionContext) => {
    setCompanionContext(next);
    try {
      window.localStorage.setItem(COMPANION_CONTEXT_KEY, serializeContext(next));
    } catch {
      // 忽略本地存储失败
    }
  }, []);

  const openCompanionWithContext = useCallback(
    (next: CompanionContext) => {
      updateCompanionContext(next);
      selectConversation("companion");
    },
    // selectConversation is stable (useCallback([]) defined below)
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [updateCompanionContext]
  );

  // 首次加载后，如果历史上下文是某个议题，用最新会话标题刷新标签；已删除的议题回落到社区大群
  useEffect(() => {
    if (!contextLoaded || loading) return;
    if (companionContext.kind === "issue" && companionContext.id) {
      const found = conversations.find((item) => item.id === companionContext.id);
      if (found && found.name !== companionContext.label) {
        updateCompanionContext({ ...companionContext, label: found.name });
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [contextLoaded, loading, conversations]);

  const selectConversation = useCallback((id: string) => {
    setActiveId(id);
    setReadMap((prev) => {
      const next = { ...prev, [id]: new Date().toISOString() };
      try {
        window.localStorage.setItem(READ_KEY, JSON.stringify(next));
      } catch {
        // 忽略存储失败
      }
      return next;
    });
    try {
      const url = new URL(window.location.href);
      url.searchParams.set("c", id);
      url.searchParams.delete("new");
      url.searchParams.delete("tool");
      url.searchParams.delete("from");
      url.searchParams.delete("command");
      url.searchParams.delete("text");
      window.history.replaceState(null, "", `${url.pathname}?${url.searchParams.toString()}`);
    } catch {
      // 忽略 history 异常
    }
  }, []);

  // 首次进入：读取 ?c= / ?tool= / ?new=1；桌面端默认选中议小伴
  useEffect(() => {
    if (loading) return;
    let params: URLSearchParams;
    try {
      params = new URLSearchParams(window.location.search);
    } catch {
      params = new URLSearchParams();
    }
    const c = params.get("c");
    const tool = params.get("tool");
    if (params.get("new") === "1") setShowCreate(true);
    if (tool) {
      setCompanionTool((prev) => (prev.tool === tool ? prev : { key: Math.max(1, prev.key), tool }));
      setActiveId((prev) => prev ?? "companion");
      return;
    }
    setActiveId((prev) => {
      if (prev) return prev;
      if (c) return c;
      if (window.innerWidth >= 768) return "companion";
      return null;
    });
  }, [loading]);

  const activePeerId = parseDirectConversationId(activeId ?? "");
  const activeIsDirect = Boolean(activePeerId);
  const activeIsIssue = Boolean(
    activeId && activeId !== "companion" && activeId !== "community" && !activeIsDirect
  );
  const activeIssue = activeIsIssue ? conversations.find((item) => item.id === activeId) ?? null : null;
  const activeDirect = activeIsDirect ? conversations.find((item) => item.id === activeId) ?? null : null;
  const communityConversation = conversations.find((item) => item.kind === "community") ?? null;
  const companionContextOptions: ContextOption[] = [
    {
      key: "community",
      kind: "community",
      id: "community",
      label: communityConversation?.name ?? "社区大群",
    },
    ...conversations
      .filter((item) => item.kind === "issue")
      .map((item) => ({
        key: `issue:${item.id}`,
        kind: "issue" as const,
        id: item.id,
        label: item.name,
      })),
    // 保留用户手动保存的议题上下文（即使不在当前列表里）
    ...(companionContext.kind === "issue" &&
    !conversations.some((item) => `issue:${item.id}` === companionContext.key)
      ? [companionContext]
      : []),
  ];

  // 右栏顶部摘要：真实统计“待你处理”（行为提醒待确认 + 分配给我的未完成任务）
  useEffect(() => {
    if (!activeIsIssue || !activeId) {
      setIssuePendingCount(0);
      return;
    }
    let active = true;
    (async () => {
      const safe = async (url: string) => {
        try {
          const response = await fetch(url, { cache: "no-store" });
          return response.ok ? await response.json() : null;
        } catch {
          return null;
        }
      };
      const [behavior, tasks] = await Promise.all([
        safe(`/api/issues/${activeId}/behavior`),
        safe("/api/me/tasks"),
      ]);
      if (!active) return;
      const nudges = Array.isArray(behavior?.nudges) ? behavior.nudges.length : 0;
      const myTasks = Array.isArray(tasks?.tasks)
        ? (tasks.tasks as Array<{ issue_id?: string; status?: string }>).filter(
            (task) => task.issue_id === activeId && task.status !== "done"
          ).length
        : 0;
      setIssuePendingCount(nudges + myTasks);
    })();
    return () => {
      active = false;
    };
  }, [activeIsIssue, activeId]);

  function isUnread(conv: Conversation): boolean {
    if (activeId === conv.id) return false;
    if (!conv.last_at) return false;
    const readAt = readMap[conv.id];
    if (!readAt) return true;
    return new Date(conv.last_at).getTime() > new Date(readAt).getTime();
  }

  async function handleIssueCreated(issue: { id: string; title: string }) {
    setConversations((prev) => {
      const rest = prev.filter((item) => item.id !== issue.id);
      const exists = prev.some((item) => item.id === issue.id);
      if (exists) return prev;
      const created: Conversation = {
        id: issue.id,
        kind: "issue",
        name: issue.title,
        preview: "议题刚建好，还没有人发言",
        last_at: new Date().toISOString(),
        stage: "DRAFT",
        template_type: null,
      };
      const companion = rest.filter((item) => item.kind === "companion");
      const community = rest.filter((item) => item.kind === "community");
      const issues = [created, ...rest.filter((item) => item.kind === "issue")];
      return [...companion, ...community, ...issues];
    });
    selectConversation(issue.id);
    await loadConversations();
  }

  function pickCapabilityTool(tool: string) {
    setCompanionTool((prev) => ({ key: prev.key + 1, tool }));
    selectConversation("companion");
  }

  function handleOpenDirect(peer: { id: string; display_name: string; role_label?: string }) {
    const id = directConversationId(peer.id);
    setConversations((prev) => {
      if (prev.some((item) => item.id === id)) return prev;
      const created: Conversation = {
        id,
        kind: "direct",
        name: directConversationName(peer.display_name),
        preview: "开始私聊吧 · 只双方可见",
        last_at: new Date().toISOString(),
        stage: null,
        template_type: null,
        peer_id: peer.id,
        peer_name: peer.display_name,
        peer_role_label: peer.role_label,
      };
      const companion = prev.filter((item) => item.kind === "companion");
      const community = prev.filter((item) => item.kind === "community");
      const direct = [...prev.filter((item) => item.kind === "direct"), created];
      const issues = prev.filter((item) => item.kind === "issue");
      return [...companion, ...community, ...direct, ...issues];
    });
    selectConversation(id);
  }

  async function createIssue(event: FormEvent) {
    event.preventDefault();
    if (createBusy) return;
    const title = createTitle.trim();
    if (!title) {
      setCreateError("请先给议题起个标题");
      return;
    }
    setCreateBusy(true);
    setCreateError(null);
    try {
      const response = await fetch("/api/issues", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title,
          description: createDesc.trim() || undefined,
          template_type: createTemplate,
        }),
      });
      const payload = (await response.json()) as {
        issue?: { id: string; title: string };
        error?: string;
        message?: string;
      };
      if (!response.ok || !payload.issue) {
        throw new Error(payload.message ?? payload.error ?? "发起议题失败");
      }
      const issue = payload.issue;
      setShowCreate(false);
      setCreateTitle("");
      setCreateDesc("");
      await handleIssueCreated(issue);
    } catch (reason) {
      setCreateError(reason instanceof Error ? reason.message : "发起议题失败");
    } finally {
      setCreateBusy(false);
    }
  }

  const listConversations = conversations;

  return (
    <>
      <AppNav />
      <main
        data-testid="messages-workspace"
        data-active-id={activeId ?? ""}
        className="mx-auto flex h-[calc(100dvh-var(--yj-tabbar-h,60px)-env(safe-area-inset-bottom))] w-full max-w-[1440px] overflow-hidden bg-[#fffbf5] md:h-[calc(100dvh-var(--yj-nav-h,56px))]"
      >
        {/* 左侧会话列表：桌面 300px，移动端整页 */}
        <aside
          data-testid="conversation-list"
          className={`${activeId ? "hidden md:flex" : "flex"} w-full shrink-0 flex-col border-r border-orange-100 bg-white/85 md:w-[300px]`}
        >
          <div className="flex items-center justify-between gap-2 border-b border-orange-100 px-3 py-2.5">
            <div className="min-w-0">
              <h1 className="text-sm font-semibold text-stone-900 md:text-base">消息</h1>
              <p className="truncate text-[10px] text-stone-400">议小伴 · 社区大群 · 我的议题群</p>
            </div>
            <button
              type="button"
              onClick={() => setShowCreate((prev) => !prev)}
              data-testid="new-issue-button"
              data-agent-target="new-issue"
              aria-expanded={showCreate}
              className="shrink-0 rounded-full bg-[#FF7A45] px-3 py-1.5 text-xs font-medium text-white transition hover:bg-[#ff8a5c]"
            >
              + 发起议题
            </button>
          </div>

          <IncomingInvites
            onChanged={(issueId) => {
              void loadConversations();
              if (issueId) selectConversation(issueId);
            }}
          />

          <ResumeCaseCard className="mx-3 mt-2" />

          <TodayButler />

          {showCreate && (
            <form
              onSubmit={createIssue}
              data-testid="new-issue-panel"
              className="border-b border-orange-100 bg-orange-50/40 px-3 py-2.5"
            >
              <input
                value={createTitle}
                onChange={(event) => setCreateTitle(event.target.value)}
                maxLength={80}
                data-testid="new-issue-title"
                placeholder="议题标题，例如：加装电梯费用怎么分摊"
                className="w-full rounded-xl border border-orange-200 bg-white px-3 py-2 text-xs outline-none placeholder:text-stone-400 focus:border-orange-400"
              />
              <select
                value={createTemplate}
                onChange={(event) => setCreateTemplate(event.target.value)}
                data-testid="new-issue-template"
                className="mt-1.5 w-full rounded-xl border border-orange-200 bg-white px-2.5 py-2 text-xs text-stone-700 outline-none focus:border-orange-400"
              >
                {TEMPLATE_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
              <textarea
                value={createDesc}
                onChange={(event) => setCreateDesc(event.target.value)}
                rows={2}
                maxLength={300}
                data-testid="new-issue-desc"
                placeholder="简要描述一下分歧（可留空）"
                className="mt-1.5 w-full resize-none rounded-xl border border-orange-200 bg-white px-3 py-2 text-xs outline-none placeholder:text-stone-400 focus:border-orange-400"
              />
              {createError && <p className="mt-1 text-[11px] text-rose-600">{createError}</p>}
              <div className="mt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowCreate(false)}
                  className="rounded-full border border-stone-200 bg-white px-3 py-1.5 text-[11px] text-stone-600"
                >
                  取消
                </button>
                <button
                  type="submit"
                  disabled={createBusy}
                  data-testid="new-issue-submit"
                  className="rounded-full bg-[#0D9488] px-3.5 py-1.5 text-[11px] font-medium text-white disabled:bg-stone-300"
                >
                  {createBusy ? "创建中…" : "创建议题群"}
                </button>
              </div>
            </form>
          )}

          <div className="min-h-0 flex-1 overflow-y-auto" data-testid="conversation-rows">
            {loading && <p className="px-3 py-4 text-xs text-stone-400">正在加载会话…</p>}
            {listError && <p className="mx-3 mt-3 rounded-xl bg-rose-50 px-3 py-2 text-[11px] text-rose-700">{listError}</p>}
            {!loading &&
              listConversations.map((conv, index) => {
                const active = activeId === conv.id;
                const unread = isUnread(conv);
                const isPinned = conv.kind === "companion";
                const icon =
                  conv.kind === "companion"
                    ? "🌱"
                    : conv.kind === "community"
                      ? "🏘️"
                      : conv.kind === "direct"
                        ? "✉️"
                        : "💬";
                return (
                  <div key={conv.id}>
                    {index === 1 && (
                      <div className="mx-3 my-1 border-t border-dashed border-stone-200" aria-hidden="true" />
                    )}
                    <button
                      type="button"
                      onClick={() => selectConversation(conv.id)}
                      data-testid={`conversation-row-${conv.kind}`}
                      data-conversation-id={conv.id}
                      aria-current={active ? "true" : undefined}
                      className={`flex w-full items-center gap-2.5 px-3 py-2.5 text-left transition ${
                        active ? "bg-orange-50/80" : "hover:bg-orange-50/40"
                      }`}
                    >
                      <span
                        className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl text-lg ${
                          conv.kind === "companion"
                            ? "bg-teal-100"
                            : conv.kind === "community"
                              ? "bg-orange-100"
                              : conv.kind === "direct"
                                ? "bg-sky-100"
                                : "bg-stone-100"
                        }`}
                        aria-hidden="true"
                      >
                        {conv.kind === "companion" ? <XiaoyiFace size={30} state="idle" /> : icon}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-1.5">
                          <span className="truncate text-sm font-medium text-stone-900" data-testid="conversation-name">
                            {conv.name}
                          </span>
                          {isPinned && (
                            <span className="shrink-0 rounded-full bg-teal-50 px-1.5 py-0.5 text-[9px] text-teal-700 ring-1 ring-teal-100">
                              置顶 · 仅你可见
                            </span>
                          )}
                          {conv.stage && (
                            <span
                              data-testid="conversation-stage"
                              className={`shrink-0 rounded-full px-1.5 py-0.5 text-[9px] ${STAGE_STYLE[conv.stage] ?? "bg-stone-100 text-stone-600"}`}
                            >
                              {STAGE_LABEL[conv.stage] ?? conv.stage}
                            </span>
                          )}
                        </span>
                        <span className="mt-0.5 flex items-center justify-between gap-2">
                          <span className="truncate text-[11px] text-stone-500">{conv.preview}</span>
                          <span className="flex shrink-0 items-center gap-1 text-[10px] text-stone-400">
                            {formatListTime(conv.last_at)}
                            {unread && (
                              <span
                                data-testid="conversation-unread"
                                className="inline-block h-2 w-2 rounded-full bg-rose-500"
                                aria-label="未读"
                              />
                            )}
                          </span>
                        </span>
                      </span>
                    </button>
                  </div>
                );
              })}
            {!loading && listConversations.length === 0 && !listError && (
              <p className="px-3 py-4 text-xs text-stone-400">还没有会话，点「+ 发起议题」或去社区大群聊聊。</p>
            )}
          </div>
        </aside>

        {/* 右侧聊天区 */}
        <section
          data-testid="chat-pane"
          className={`${activeId ? "flex" : "hidden md:flex"} min-w-0 flex-1 flex-col overflow-hidden`}
        >
          {/* 我的议小伴（置顶私聊） */}
          <div className={`${activeId === "companion" ? "flex" : "hidden"} h-full min-h-0 w-full`}>
            <ChatShell
              testId="companion-pane"
              title="我的议小伴"
              subtitle="置顶私聊 · 只对你一个人说话，话术不会自动发出"
              drawerLabel="能力层"
              onBack={() => setActiveId(null)}
              badge={
                <span className="shrink-0 rounded-full bg-orange-50 px-1.5 py-0.5 text-[9px] text-orange-700 ring-1 ring-orange-100">
                  仅你可见
                </span>
              }
              drawerContent={
                <div>
                  <h3 className="text-sm font-semibold text-stone-900">能力层 · 收进议小伴</h3>
                  <p className="mt-1 text-[11px] leading-5 text-stone-500">
                    智库、案例库、判例库、积分、任务、台账、合规报告不再占主导航，全部收进这里，由对应智能体调用。
                  </p>
                  <div className="mt-3 space-y-1.5">
                    {CAPABILITY_TOOLS.map((tool) => (
                      <button
                        key={tool.key}
                        type="button"
                        data-testid={`capability-tool-${tool.key}`}
                        onClick={() => pickCapabilityTool(tool.key)}
                        className="block w-full rounded-xl border border-stone-200 bg-white px-2.5 py-2 text-left transition hover:border-orange-300 hover:bg-orange-50/40"
                      >
                        <span className="block text-xs font-medium text-stone-800">{tool.label}</span>
                        <span className="block text-[10px] text-stone-400">{tool.hint}</span>
                      </button>
                    ))}
                  </div>
                  <div className="mt-3 rounded-xl bg-stone-50 px-2.5 py-2 text-[10px] leading-4 text-stone-500">
                    找模板库 / 案例库 / 判例库 / 积分 / 任务 / 台账 / 合规报告，都可以直接点上面，或对议小伴说一句话。
                  </div>
                  <Link
                    href="/me"
                    className="mt-3 block rounded-xl border border-stone-200 bg-white px-2.5 py-2 text-xs text-stone-700 hover:border-orange-300"
                  >
                    我的数据与授权 →
                  </Link>
                </div>
              }
            >
              <CompanionChat
                key={`companion-${companionTool.key}`}
                tool={companionTool.tool}
                context={companionContext}
                contextOptions={companionContextOptions}
                onContextChange={updateCompanionContext}
              />
            </ChatShell>
          </div>

          {/* 社区大群（阳光花园小区大群）：只在选中时挂载，避免隐藏实例里的重复小议 */}
          {activeId === "community" && (
            <div className="flex h-full min-h-0 w-full">
              <CommunityGroupChat
                onIssueCreated={handleIssueCreated}
                onOpenCompanion={(label) =>
                  openCompanionWithContext({
                    key: "community",
                    kind: "community",
                    id: "community",
                    label: label ?? communityConversation?.name ?? "社区大群",
                  })
                }
                onOpenDirect={handleOpenDirect}
              />
            </div>
          )}

          {/* 群成员一对一私聊：只双方可见，不写入大群聊天流 */}
          {activeIsDirect && activePeerId && (
            <ChatShell
              testId="direct-pane"
              title={activeDirect?.name ?? "私聊"}
              subtitle="私聊 · 只双方可见，不写入大群聊天流"
              onBack={() => setActiveId(null)}
              badge={
                <span className="shrink-0 rounded-full bg-sky-50 px-1.5 py-0.5 text-[9px] text-sky-700 ring-1 ring-sky-100">
                  仅双方可见
                </span>
              }
            >
              <DirectChat
                peerId={activePeerId}
                contextLabel={companionContext.label}
                onSent={() => void loadConversations()}
              />
            </ChatShell>
          )}

          {/* 议题群：右侧为原议见厅聊天流 */}
          {activeIsIssue && activeId && (
            <ChatShell
              testId="issue-group-pane"
              title={activeIssue?.name ?? "议题群"}
              subtitle={`${templateLabel(activeIssue?.template_type)} · 议题群 · 原议见厅聊天流`}
              drawerLabel="议题上下文"
              drawerSummary={`${STAGE_LABEL[activeIssue?.stage ?? ""] ?? "阶段"} · 待你处理 ${issuePendingCount} 项`}
              actions={<IssueInviteButton issueId={activeId} />}
              onBack={() => setActiveId(null)}
              badge={
                activeIssue?.stage ? (
                  <span
                    className={`shrink-0 rounded-full px-1.5 py-0.5 text-[9px] ${STAGE_STYLE[activeIssue.stage] ?? "bg-stone-100 text-stone-600"}`}
                  >
                    {STAGE_LABEL[activeIssue.stage] ?? activeIssue.stage}
                  </span>
                ) : null
              }
              drawerContent={
                <IssueContextPanel
                  issueId={activeId}
                  stage={activeIssue?.stage ?? null}
                  templateType={activeIssue?.template_type ?? null}
                  pendingCount={issuePendingCount}
                  onOpenTool={pickCapabilityTool}
                  onOpenCompanion={() =>
                    openCompanionWithContext({
                      key: `issue:${activeId}`,
                      kind: "issue",
                      id: activeId,
                      label: activeIssue?.name ?? "当前议题",
                    })
                  }
                />
              }
            >
              {activeIssue?.template_type === "quick_poll" ? (
                <div className="h-full overflow-y-auto">
                  <PollRoom issueId={activeId} />
                </div>
              ) : (
                <RoomClient
                  key={activeId}
                  issueId={activeId}
                  embedded
                  onAskCompanion={() =>
                    openCompanionWithContext({
                      key: `issue:${activeId}`,
                      kind: "issue",
                      id: activeId,
                      label: activeIssue?.name ?? "当前议题",
                    })
                  }
                />
              )}
            </ChatShell>
          )}

          {/* 桌面端未选中任何会话时的占位 */}
          {!activeId && (
            <div className="hidden h-full items-center justify-center p-6 text-xs text-stone-400 md:flex">
              从左侧选一个会话开始聊
            </div>
          )}
        </section>
      </main>
    </>
  );
}
