"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { AppNav } from "@/components/app-nav";
import {
  DEFAULT_PERSONA,
  type PersonaProfile,
} from "@/lib/app-options";
import { OWNERSHIP_OPTIONS } from "@/lib/ownership";
import { isManagementRole } from "@/lib/roles";
import { XiaoyiFace } from "@/components/room/xiaoyi-mascot";
import type { ActionCard } from "@/lib/agent-router";
import { PointsMallPanel } from "@/components/points-mall-panel";
import {
  ProxySettingsDrawer,
  type SettingsArchive,
} from "@/components/me/proxy-settings-drawer";

interface MyTask {
  id: string;
  issue_id: string;
  issue_title: string;
  issue_stage: string;
  description: string;
  due_date: string | null;
  status: string;
}

interface MyIssue {
  id: string;
  title: string;
  current_stage?: string | null;
  pending_action?: string;
  member_count?: number;
  updated_at?: string | null;
}

interface CommunityDigest {
  id: string;
  kind?: string;
  title?: string | null;
  body?: string;
  author_name?: string;
  created_at?: string;
}

const ISSUE_STAGE_LABEL: Record<string, string> = {
  DRAFT: "发起",
  FRAMING: "塑形",
  POSITIONING: "立场",
  HYBRIDIZING: "方案",
  CONSOLIDATING: "固化",
  PAUSED: "暂停",
  PAUSED_REPORT: "报告",
  CLOSED: "结案",
};

interface FidelitySnapshot {
  total: number;
  done: number;
  overdue: number;
  pending: number;
  on_time_rate: number;
}

const TASK_STATUS_LABEL: Record<string, string> = {
  pending: "待办",
  in_progress: "处理中",
  done: "已完成",
};

/**
 * 第六十七阶段：「我的」主屏只保留一句话画像 + 三张核心卡。
 * 所有设置（住址/产权/偏好、表达/播报、捏脸、认证/档案/数据权利）都收进
 * 点击后才挂载的四步抽屉；关闭即卸载，主屏长度不变。
 */
export default function MePage() {
  const [persona, setPersona] = useState<PersonaProfile>(DEFAULT_PERSONA);
  const [archive, setArchive] = useState<SettingsArchive>({ consensus: [], paused: [], watching: [] });
  const [myTasks, setMyTasks] = useState<MyTask[]>([]);
  const [stats, setStats] = useState<{ initiated: number; votes: number; adopted_cards: number; points: number } | null>(null);
  const [identityTags, setIdentityTags] = useState<string[]>([]);
  const [snapshot, setSnapshot] = useState<FidelitySnapshot | null>(null);
  const [session, setSession] = useState<{
    id: string;
    community_id: string;
    community_name: string;
    location_full: string;
    building: string;
    role: string;
  } | null>(null);
  const [role, setRole] = useState("resident");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [taskNotice, setTaskNotice] = useState<string | null>(null);
  const [taskBusyId, setTaskBusyId] = useState<string | null>(null);
  const [anonymizeBusy, setAnonymizeBusy] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsStep, setSettingsStep] = useState(1);
  const [pointsOpen, setPointsOpen] = useState(false);
  const [myIssues, setMyIssues] = useState<MyIssue[]>([]);
  const [communityPosts, setCommunityPosts] = useState<CommunityDigest[]>([]);
  const [lowFreqOpen, setLowFreqOpen] = useState(false);
  const [membershipBanner, setMembershipBanner] = useState<{
    status: "joined" | "pending" | "none";
    community_name?: string | null;
    needs_community?: boolean;
  } | null>(null);
  const [memory, setMemory] = useState<{
    items: Array<{ id: string; kind: string; label: string; value: string; source: string; source_ref?: string; removable: boolean }>;
    summary?: Record<string, unknown>;
    note?: string;
  } | null>(null);
  const [memoryBusy, setMemoryBusy] = useState<string | null>(null);
  const [meDraft, setMeDraft] = useState("");
  const [meBusy, setMeBusy] = useState(false);
  const [meReply, setMeReply] = useState<{
    intentLabel: string;
    text: string;
    sourceLabel: string;
    communityName?: string | null;
    contextLabel?: string;
    cards: ActionCard[];
  } | null>(null);
  const [meCardBusy, setMeCardBusy] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    (async () => {
      const safe = (url: string) => fetch(url, { cache: "no-store" }).catch(() => null);
      const [meResponse, tasksResponse, sessionResponse, fidelityResponse, issuesResponse, postsResponse] = await Promise.all([
        safe("/api/me"),
        safe("/api/me/tasks"),
        safe("/api/session"),
        safe("/api/me/fidelity"),
        safe("/api/issues"),
        safe("/api/community/posts"),
      ]);
      try {
        if (meResponse) {
          if (meResponse.status === 401) throw new Error("请先登录，再查看议小伴代管。");
          const payload = (await meResponse.json()) as {
            persona?: PersonaProfile;
            archive?: SettingsArchive;
            stats?: { initiated: number; votes: number; adopted_cards: number; points: number };
            identity_tags?: string[];
            error?: string;
          };
          if (!meResponse.ok || !payload.persona) throw new Error(payload.error ?? "画像加载失败");
          if (active) {
            setPersona(payload.persona);
            if (payload.archive) setArchive(payload.archive);
            if (payload.stats) setStats(payload.stats);
            if (payload.identity_tags) setIdentityTags(payload.identity_tags);
          }
        }
        if (tasksResponse?.ok) {
          const payload = (await tasksResponse.json()) as { tasks?: MyTask[] };
          if (active) setMyTasks(payload.tasks ?? []);
        }
        if (sessionResponse?.ok) {
          const payload = (await sessionResponse.json()) as {
            logged_in?: boolean;
            user?: {
              id: string;
              community_id: string;
              community_name: string;
              location_full: string;
              building: string;
              role: string;
            };
          };
          if (active && payload.logged_in && payload.user) {
            setSession(payload.user);
            setRole(payload.user.role ?? "resident");
          }
        }
        if (fidelityResponse?.ok) {
          const payload = (await fidelityResponse.json()) as { snapshot?: FidelitySnapshot };
          if (active && payload.snapshot) setSnapshot(payload.snapshot);
        }
        if (issuesResponse?.ok) {
          const payload = (await issuesResponse.json()) as { issues?: MyIssue[] };
          if (active) {
            setMyIssues(
              (payload.issues ?? [])
                .slice()
                .sort((a, b) => new Date(b.updated_at ?? 0).getTime() - new Date(a.updated_at ?? 0).getTime())
                .slice(0, 3)
            );
          }
        }
        if (postsResponse?.ok) {
          const payload = (await postsResponse.json()) as { posts?: CommunityDigest[] };
          if (active) setCommunityPosts((payload.posts ?? []).slice(0, 2));
        }
      } catch (reason) {
        if (active) setNotice(reason instanceof Error ? reason.message : "画像加载失败");
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    fetch("/api/community/membership", { cache: "no-store" })
      .then(async (response) => (response.ok ? await response.json() : null))
      .then((payload) => {
        if (!active || !payload) return;
        setMembershipBanner({
          status: payload.status === "joined" || payload.status === "pending" ? payload.status : "none",
          community_name: typeof payload.community_name === "string" ? payload.community_name : null,
          needs_community: Boolean(payload.needs_community),
        });
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    fetch("/api/me/memory", { cache: "no-store" })
      .then(async (response) => (response.ok ? await response.json() : null))
      .then((payload) => {
        const loaded = payload?.memory ?? (Array.isArray(payload?.items) ? payload : null);
        if (active && loaded) setMemory(loaded);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  async function deleteMemoryItem(item: { id: string; kind: string; label: string }) {
    if (memoryBusy) return;
    setMemoryBusy(item.id);
    setNotice(null);
    try {
      const response = await fetch("/api/me/memory", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind: item.kind, item_id: item.id }),
      });
      const payload = (await response.json()) as { memory?: typeof memory; message?: string; error?: string };
      if (!response.ok || !payload.memory) throw new Error(payload.message ?? payload.error ?? "删除失败");
      setMemory(payload.memory);
      setNotice(`已从议小伴记忆里删除「${item.label}」。`);
    } catch (reason) {
      setNotice(reason instanceof Error ? reason.message : "删除失败");
    } finally {
      setMemoryBusy(null);
    }
  }

  async function askMe() {
    const message = meDraft.trim();
    if (!message || meBusy) return;
    setMeBusy(true);
    setMeReply(null);
    setMeDraft("");
    try {
      const response = await fetch("/api/agent", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message,
          side: "resident",
          scene: "companion",
          context: { kind: "community", id: "me", label: "个人页" },
        }),
      });
      const payload = (await response.json()) as {
        reply?: { text?: string; cards?: ActionCard[] };
        routing?: { intent_label?: string; source_label?: string; community_name?: string | null; context?: string };
        message?: string;
        error?: string;
      };
      if (!response.ok || !payload.reply?.text) {
        throw new Error(payload.message ?? payload.error ?? "小议暂时没接住，请稍后再试。");
      }
      setMeReply({
        intentLabel: payload.routing?.intent_label ?? "小议路由",
        text: payload.reply.text,
        sourceLabel: payload.routing?.source_label ?? "模板",
        communityName: payload.routing?.community_name ?? null,
        contextLabel: payload.routing?.context,
        cards: payload.reply.cards ?? [],
      });
    } catch (reason) {
      setMeReply({
        intentLabel: "小议未能处理",
        text: reason instanceof Error ? reason.message : "小议暂时没接住，请稍后再试。",
        sourceLabel: "规则拦截",
        cards: [],
      });
    } finally {
      setMeBusy(false);
    }
  }

  async function confirmMeCard(card: ActionCard) {
    if (meCardBusy) return;
    if (card.primary?.href && !card.primary?.action) {
      window.location.href = card.primary.href;
      return;
    }
    setMeCardBusy(card.id);
    try {
      const response = await fetch("/api/agent/action", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: card.primary?.action ?? "acknowledge",
          payload: { ...(card.primary?.payload ?? {}), card_id: card.id, agent: card.agent, kind: card.kind },
        }),
      });
      if (response.ok) {
        setMeReply((prev) =>
          prev ? { ...prev, cards: [], text: `${prev.text}\n已确认。小议不会自动替你对外发送。` } : prev
        );
      }
    } catch {
      // 忽略网络错误
    } finally {
      setMeCardBusy(null);
    }
  }

  async function savePersona(next: PersonaProfile, okText?: string): Promise<boolean> {
    setSaving(true);
    setNotice(null);
    try {
      const response = await fetch("/api/me", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(next),
      });
      const payload = (await response.json()) as { error?: string };
      if (!response.ok) throw new Error(payload.error ?? "保存失败");
      setPersona(next);
      if (okText) setNotice(okText);
      return true;
    } catch (reason) {
      setNotice(reason instanceof Error ? reason.message : "保存失败");
      return false;
    } finally {
      setSaving(false);
    }
  }

  async function updateMyTask(taskId: string, status: string) {
    setTaskBusyId(taskId);
    setTaskNotice(null);
    try {
      const response = await fetch("/api/me/tasks", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ task_id: taskId, status }),
      });
      const payload = (await response.json()) as { message?: string; error?: string };
      if (!response.ok) throw new Error(payload.message ?? payload.error ?? "任务状态更新失败");
      setMyTasks((current) => current.map((task) => (task.id === taskId ? { ...task, status } : task)));
      setTaskNotice("任务状态已更新。");
    } catch (reason) {
      setTaskNotice(reason instanceof Error ? reason.message : "任务状态更新失败");
    } finally {
      setTaskBusyId(null);
    }
  }

  async function anonymize() {
    if (anonymizeBusy) return;
    const confirmed = window.confirm("确定申请数据脱敏吗？个人资料和历史发言作者名将统一显示为“匿名居民”。");
    if (!confirmed) return;
    setAnonymizeBusy(true);
    setNotice(null);
    try {
      const response = await fetch("/api/me/anonymize", { method: "POST" });
      const payload = (await response.json()) as { display_name?: string; messages_updated?: number; message?: string; error?: string };
      if (!response.ok) throw new Error(payload.message ?? payload.error ?? "脱敏失败");
      setPersona((current) => ({ ...current, display_name: payload.display_name ?? "匿名居民" }));
      setNotice(`脱敏完成：${payload.messages_updated ?? 0} 条历史发言已显示为“匿名居民”。`);
    } catch (reason) {
      setNotice(reason instanceof Error ? reason.message : "脱敏失败");
    } finally {
      setAnonymizeBusy(false);
    }
  }

  function openSettings(step: number) {
    setSettingsStep(step);
    setSettingsOpen(true);
  }

  const building = persona.building || session?.building || "";
  const ownershipLabel = OWNERSHIP_OPTIONS.find((option) => option.value === persona.ownership)?.label ?? "产权未设置";
  const domainsSummary = persona.concern_domains.length > 0 ? persona.concern_domains.join("、") : "还没设置关注领域";
  const participation = (stats?.initiated ?? 0) + (stats?.votes ?? 0);
  const creditSummary = snapshot
    ? `履约信用 ${snapshot.on_time_rate}%（兑现 ${snapshot.done}/${snapshot.total}）`
    : "履约信用加载中";
  const personaLine = `${building || "楼栋未绑定"} · ${ownershipLabel} · 关注 ${domainsSummary} · 参与 ${participation} 次 · ${creditSummary}`;
  const activeTasks = myTasks.filter((task) => task.status !== "done");
  const doneTasks = myTasks.filter((task) => task.status === "done");
  const management = isManagementRole(role);

  return (
    <>
      <AppNav />
      <main className="mx-auto w-full max-w-3xl px-3 pb-24 pt-2 md:px-5 md:pb-10" data-testid="me-proxy-page">
        {loading ? (
          <div className="rounded-3xl border border-orange-100 bg-white/80 p-6 text-sm text-stone-400">正在请议小伴整理你的画像…</div>
        ) : (
          <>
            {/* 第七十二阶段：首屏只保留“此刻需要你做什么 + 最近动态”，低频档案收进抽屉 */}
            {lowFreqOpen && (
            <section
              data-testid="me-persona-line"
              className="flex items-start gap-2.5 rounded-3xl border border-orange-100 bg-gradient-to-br from-white via-orange-50/50 to-teal-50/40 p-3 shadow-sm"
            >
              <XiaoyiFace size={38} state="idle" />
              <div className="min-w-0 flex-1">
                <p className="text-[10px] font-medium tracking-wide text-orange-700">议小伴替你记着</p>
                <p className="mt-1 text-sm leading-6 text-stone-800" data-testid="me-persona-sentence">
                  {personaLine}
                </p>
                <p className="mt-0.5 text-[10px] text-stone-400">想改什么点下面设置，说一句就行，不用填表。</p>
              </div>
            </section>
            )}

            {notice && !settingsOpen && (
              <p className="mt-2 rounded-xl bg-teal-50 px-3 py-2 text-[11px] leading-5 text-teal-900" data-testid="me-notice">
                {notice}
              </p>
            )}

            {membershipBanner && (membershipBanner.status !== "joined" || membershipBanner.needs_community) && (
              <section
                data-testid="me-membership-banner"
                className="mt-2 rounded-2xl border border-amber-200 bg-amber-50/70 p-3 text-xs leading-5 text-amber-950"
              >
                {membershipBanner.status === "pending" ? (
                  <>
                    <p className="font-semibold">你的加入申请正在候客厅等待审批</p>
                    <p className="mt-0.5 text-[11px] text-amber-900/80">
                      审批通过前不能进入社区大群、私聊成员或查看成员隐私；可以先到候客厅看公开议题、和小议互动、提交建议卡。
                    </p>
                    <Link
                      href="/messages?c=community"
                      className="mt-2 inline-flex rounded-full bg-teal-700 px-3 py-1.5 text-[11px] font-medium text-white"
                    >
                      去候客厅
                    </Link>
                  </>
                ) : (
                  <>
                    <p className="font-semibold">
                      {membershipBanner.needs_community ? "你还没有选择并加入小区" : "你已退出小区或尚未加入社区大群"}
                    </p>
                    <p className="mt-0.5 text-[11px] text-amber-900/80">
                      可以先在消息页选择小区、用预登记信息快速加入，或提交加入申请等待审批；审批期间可进入候客厅。
                    </p>
                    <Link
                      href="/messages"
                      className="mt-2 inline-flex rounded-full bg-teal-700 px-3 py-1.5 text-[11px] font-medium text-white"
                    >
                      去选择 / 申请加入小区
                    </Link>
                  </>
                )}
              </section>
            )}

            {/* 入口无界：个人页任意输入框，直接说人话，由总管家小议先路由 */}
            <section className="rounded-2xl border border-teal-100 bg-white p-3 shadow-sm" data-testid="me-agent-entry">
              <div className="flex items-center gap-2">
                <XiaoyiFace size={28} state={meBusy ? "thinking" : "idle"} />
                <p className="text-xs font-semibold text-stone-800">此刻需要你做什么？直接说一句</p>
              </div>
              <form
                className="mt-2 flex items-end gap-2"
                onSubmit={(event) => {
                  event.preventDefault();
                  void askMe();
                }}
              >
                <input
                  value={meDraft}
                  onChange={(event) => setMeDraft(event.target.value)}
                  maxLength={500}
                  data-testid="me-agent-input"
                  placeholder="例如：我要搬离 / 发起议题 / 查依据 / 我的履约…"
                  className="min-w-0 flex-1 rounded-xl border border-orange-200 bg-white px-3 py-2 text-sm outline-none placeholder:text-stone-400 focus:border-orange-400"
                />
                <button
                  type="submit"
                  disabled={meBusy || !meDraft.trim()}
                  data-testid="me-agent-send"
                  className="shrink-0 whitespace-nowrap rounded-xl bg-teal-700 px-3 py-2 text-xs font-medium text-white disabled:bg-stone-300"
                >
                  {meBusy ? "接住中…" : "让小议接住"}
                </button>
              </form>
              {meReply && (
                <div className="mt-2 rounded-xl border border-orange-100 bg-orange-50/40 p-2.5" data-testid="me-agent-reply">
                  <p className="flex flex-wrap items-center gap-1.5 text-[10px] text-stone-500">
                    <span className="rounded-full bg-white px-2 py-0.5 font-medium text-orange-800">{meReply.intentLabel}</span>
                    {meReply.communityName && <span>{meReply.communityName}</span>}
                    {meReply.contextLabel && <span>· 上下文：{meReply.contextLabel}</span>}
                    <span className="min-w-0 break-words">· {meReply.sourceLabel}</span>
                  </p>
                  <p className="mt-1.5 whitespace-pre-line break-words text-xs leading-5 text-stone-700">{meReply.text}</p>
                  {meReply.cards.map((card) => (
                    <div key={card.id} className="mt-2 rounded-xl border border-orange-100 bg-white p-2">
                      {card.title && <p className="text-xs font-semibold text-stone-800">{card.title}</p>}
                      {card.detail && <p className="mt-0.5 text-[11px] leading-5 text-stone-600">{card.detail}</p>}
                      {(card.requires_confirmation || card.primary?.action || card.primary?.href) && (
                        <button
                          type="button"
                          disabled={meCardBusy === card.id}
                          onClick={() => void confirmMeCard(card)}
                          className="mt-1.5 rounded-full bg-teal-700 px-3 py-1 text-[11px] font-medium text-white disabled:opacity-60"
                        >
                          {card.confirm_label ?? card.primary?.label ?? "确认发送"}
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </section>

            <div className="mt-2.5 flex flex-wrap items-center gap-2">
              <button
                type="button"
                data-testid="me-low-freq-toggle"
                aria-expanded={lowFreqOpen}
                onClick={() => setLowFreqOpen((prev) => !prev)}
                className="rounded-full border border-orange-200 bg-white px-3 py-1.5 text-[11px] text-stone-500 transition hover:border-orange-400 hover:text-orange-700"
              >
                {lowFreqOpen ? "收起议小伴能力层 ▴" : "展开议小伴能力层（我的档案 / 贡献 / 记忆）▾"}
              </button>
              <span className="text-[10px] text-stone-400">首屏只留“此刻需要你做什么 + 最近动态”</span>
            </div>

            <div className={`mt-2.5 grid gap-2.5 ${lowFreqOpen ? "md:grid-cols-3" : "md:grid-cols-1"}`}>
              {lowFreqOpen && (
              <section
                data-testid="me-interest-card"
                className="flex min-w-0 flex-col rounded-2xl border border-orange-100 bg-white p-3.5 shadow-sm"
              >
                <h2 className="text-sm font-semibold text-stone-900">我的利益与关注</h2>
                <p className="mt-1 text-[11px] text-stone-400">楼栋与产权决定你能参与哪些表决</p>
                <div className="mt-2 flex flex-wrap gap-1.5 text-[11px]">
                  <span className="rounded-full bg-orange-50 px-2 py-0.5 text-orange-800">{building || "楼栋未绑定"}</span>
                  <span className="rounded-full bg-teal-50 px-2 py-0.5 text-teal-800">{ownershipLabel}</span>
                  {identityTags.slice(0, 2).map((tag) => (
                    <span key={tag} className="rounded-full bg-stone-100 px-2 py-0.5 text-stone-600">
                      {tag}
                    </span>
                  ))}
                </div>
                <div className="mt-2">
                  <p className="text-[10px] text-stone-400">关注领域</p>
                  <div className="mt-1 flex flex-wrap gap-1">
                    {persona.concern_domains.length === 0 ? (
                      <span className="text-[11px] text-stone-400">还没设置，跟小议说“关注停车和噪音”就行</span>
                    ) : (
                      persona.concern_domains.map((domain) => (
                        <span key={domain} className="rounded-full bg-amber-50 px-2 py-0.5 text-[11px] text-amber-900 ring-1 ring-amber-100">
                          {domain}
                        </span>
                      ))
                    )}
                  </div>
                </div>
                <div className="mt-2">
                  <p className="text-[10px] text-stone-400">价值偏好（摘要）</p>
                  <p className="mt-0.5 text-[11px] leading-5 text-stone-600">
                    {persona.value_tags.length > 0 ? persona.value_tags.join(" · ") : "暂未选择"}
                  </p>
                </div>
                <div className="mt-auto pt-2">
                  <button
                    type="button"
                    data-testid="open-proxy-settings"
                    onClick={() => openSettings(1)}
                    className="text-[11px] font-medium text-orange-700 hover:underline"
                  >
                    议小伴代管设置 →
                  </button>
                </div>
              </section>
              )}

              <section
                data-testid="me-todo-card"
                className="flex min-w-0 flex-col rounded-2xl border border-orange-100 bg-white p-3.5 shadow-sm"
              >
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-sm font-semibold text-stone-900">待我处理</h2>
                  <span className="rounded-full bg-orange-50 px-2 py-0.5 text-[10px] text-orange-700">
                    {activeTasks.length} 项
                  </span>
                </div>
                <p className="mt-1 text-[11px] text-stone-400">我参与的议题里，等我说一句或做一步的事</p>
                {taskNotice && <p className="mt-1.5 rounded-lg bg-amber-50 px-2 py-1 text-[10px] text-amber-900">{taskNotice}</p>}
                {activeTasks.length === 0 ? (
                  <p className="mt-3 rounded-xl bg-stone-50 px-2.5 py-2 text-[11px] text-stone-400">
                    目前没有待办。想看看议题，可以去消息里翻一翻。
                  </p>
                ) : (
                  <ul className="mt-2 space-y-1.5">
                    {activeTasks.slice(0, 4).map((task) => (
                      <li key={task.id} className="rounded-xl bg-stone-50 px-2.5 py-2">
                        <Link href={`/messages?c=${task.issue_id}`} className="block text-[11px] font-medium text-stone-800 hover:text-orange-700">
                          {task.description}
                        </Link>
                        <p className="mt-0.5 truncate text-[10px] text-stone-400">
                          {task.issue_title}
                          {task.due_date ? ` · 截止 ${new Date(task.due_date).toLocaleDateString("zh-CN")}` : ""}
                        </p>
                        <div className="mt-1.5 flex items-center gap-1.5">
                          {["pending", "in_progress"].map((status) => (
                            <button
                              key={status}
                              type="button"
                              disabled={taskBusyId === task.id || task.status === status}
                              onClick={() => void updateMyTask(task.id, status)}
                              className={`rounded-full px-2 py-0.5 text-[10px] ${
                                task.status === status
                                  ? "bg-teal-100 text-teal-800"
                                  : "border border-stone-200 bg-white text-stone-500"
                              }`}
                            >
                              {TASK_STATUS_LABEL[status]}
                            </button>
                          ))}
                          <button
                            type="button"
                            disabled={taskBusyId === task.id}
                            onClick={() => void updateMyTask(task.id, "done")}
                            className="ml-auto rounded-full bg-orange-600 px-2.5 py-0.5 text-[10px] font-medium text-white disabled:opacity-50"
                          >
                            标记完成
                          </button>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
                {archive.watching.length > 0 && (
                  <p className="mt-2 text-[10px] text-stone-400">正在关注 {archive.watching.length} 个议题</p>
                )}
                <div className="mt-auto pt-2">
                  <Link href="/messages" className="text-[11px] font-medium text-orange-700 hover:underline">
                    去消息工作区 →
                  </Link>
                </div>
              </section>

              {lowFreqOpen && (
              <section
                data-testid="me-contribution-card"
                className="flex min-w-0 flex-col rounded-2xl border border-orange-100 bg-white p-3.5 shadow-sm"
              >
                <h2 className="text-sm font-semibold text-stone-900">我的贡献与权利</h2>
                <div className="mt-2 grid grid-cols-2 gap-1.5 text-[11px]">
                  <div className="rounded-xl bg-orange-50/70 px-2 py-1.5">
                    <span className="block text-[10px] text-stone-400">发起议题</span>
                    <span className="font-semibold text-stone-800">{stats?.initiated ?? 0}</span>
                  </div>
                  <div className="rounded-xl bg-teal-50/70 px-2 py-1.5">
                    <span className="block text-[10px] text-stone-400">参与表态</span>
                    <span className="font-semibold text-stone-800">{stats?.votes ?? 0}</span>
                  </div>
                  <div className="rounded-xl bg-amber-50/70 px-2 py-1.5">
                    <span className="block text-[10px] text-stone-400">被采纳谈拢卡</span>
                    <span className="font-semibold text-stone-800">{stats?.adopted_cards ?? 0}</span>
                  </div>
                  <div className="rounded-xl bg-sky-50/70 px-2 py-1.5">
                    <span className="block text-[10px] text-stone-400">积分</span>
                    <span className="font-semibold text-stone-800">{stats?.points ?? 0}</span>
                  </div>
                </div>
                <div className="mt-2 flex flex-wrap gap-1.5 text-[11px]">
                  <button
                    type="button"
                    data-testid="open-points-mall"
                    onClick={() => setPointsOpen(true)}
                    className="rounded-full border border-orange-200 bg-orange-50/60 px-2.5 py-1 text-orange-800 hover:bg-orange-100"
                  >
                    积分商城
                  </button>
                  <button
                    type="button"
                    data-testid="open-data-rights"
                    onClick={() => openSettings(4)}
                    className="rounded-full border border-stone-200 bg-stone-50 px-2.5 py-1 text-stone-600 hover:bg-stone-100"
                  >
                    数据与权利
                  </button>
                  {management && (
                    <Link href="/console" className="rounded-full border border-teal-200 bg-teal-50/60 px-2.5 py-1 text-teal-800 hover:bg-teal-100">
                      进入主任台
                    </Link>
                  )}
                </div>
                <p className="mt-auto pt-2 text-[10px] text-stone-400">
                  积分与履约明细都在积分商城 / 代管设置里，按需打开。
                </p>
              </section>
              )}
            </div>

            {lowFreqOpen && (
              <section className="mt-2.5 rounded-2xl border border-orange-100 bg-white p-3 shadow-sm" data-testid="me-memory-card">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <XiaoyiFace size={28} state="idle" />
                    <div>
                      <h2 className="text-sm font-semibold text-stone-900">议小伴记得我</h2>
                      <p className="text-[10px] text-stone-400">只记你真实留下的档案和议事记录，不编造；可查看、可删除、可脱敏</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    data-testid="memory-anonymize"
                    disabled={anonymizeBusy}
                    onClick={() => void anonymize()}
                    className="rounded-full border border-stone-200 bg-stone-50 px-2.5 py-1 text-[11px] text-stone-600 hover:bg-stone-100 disabled:opacity-50"
                  >
                    {anonymizeBusy ? "脱敏中…" : "脱敏我的数据"}
                  </button>
                </div>
                {!memory ? (
                  <p className="mt-2 text-[11px] text-stone-400">正在读取你的真实记忆…</p>
                ) : memory.items.length === 0 ? (
                  <p className="mt-2 rounded-xl bg-stone-50 px-2.5 py-2 text-[11px] text-stone-400">
                    {memory.note ?? "还没有可展示的记忆，小议不会凭空编造。"}
                  </p>
                ) : (
                  <ul className="mt-2 space-y-1.5">
                    {memory.items.map((item) => (
                      <li key={`${item.kind}:${item.id}`} className="flex items-start justify-between gap-2 rounded-xl bg-orange-50/40 px-2.5 py-2">
                        <div className="min-w-0 flex-1">
                          <p className="text-[11px] font-medium text-stone-800">
                            {item.label}：<span className="font-normal text-stone-700">{item.value}</span>
                          </p>
                          <p className="mt-0.5 truncate text-[10px] text-stone-400">来源：{item.source}</p>
                        </div>
                        {item.removable && (
                          <button
                            type="button"
                            data-testid="memory-delete"
                            disabled={memoryBusy === item.id}
                            onClick={() => void deleteMemoryItem(item)}
                            className="shrink-0 rounded-full border border-stone-200 bg-white px-2 py-0.5 text-[10px] text-stone-500 hover:bg-stone-50 disabled:opacity-50"
                          >
                            {memoryBusy === item.id ? "删除中…" : "删除"}
                          </button>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
                <p className="mt-2 text-[10px] leading-4 text-stone-400">
                  {memory?.note ?? "记忆只来自真实档案、立场卡与确认谈拢卡；没有发生过的不会被写入。"}
                </p>
              </section>
            )}

            {/* 最近动态：参与议题 + 社区动态摘要 */}
            <div className="mt-2.5 grid gap-2.5 md:grid-cols-2" data-testid="me-extra-section">
              <section className="min-w-0 rounded-2xl border border-orange-100 bg-white p-3 shadow-sm" data-testid="me-participated-issues">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-sm font-semibold text-stone-900">我参与的议题</h2>
                  <span className="text-[10px] text-stone-400">最多显示 3 条</span>
                </div>
                {myIssues.length === 0 ? (
                  <div data-testid="me-issues-empty" className="mt-2 flex items-center gap-2 rounded-xl bg-stone-50 px-2.5 py-2">
                    <XiaoyiFace size={30} state="listening" />
                    <div className="min-w-0 flex-1">
                      <p className="text-[11px] leading-5 text-stone-500">还没有参与记录，去消息页看看大家正在聊什么。</p>
                      <Link href="/messages" className="mt-0.5 inline-block text-[11px] font-medium text-orange-700 hover:underline">
                        去消息页看看 →
                      </Link>
                    </div>
                  </div>
                ) : (
                  <ul className="mt-2 space-y-1.5">
                    {myIssues.map((issue) => (
                      <li key={issue.id}>
                        <Link
                          href={`/messages?c=${issue.id}`}
                          data-testid="me-issue-row"
                          className="flex items-center justify-between gap-2 rounded-xl bg-orange-50/50 px-2.5 py-2 transition hover:bg-orange-50"
                        >
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-[11px] font-medium text-stone-800">{issue.title}</span>
                            <span className="mt-0.5 block truncate text-[10px] text-stone-400">{issue.pending_action || "点击进入议题群"}</span>
                          </span>
                          <span className="shrink-0 rounded-full bg-white px-2 py-0.5 text-[10px] text-orange-700 ring-1 ring-orange-100">
                            {ISSUE_STAGE_LABEL[issue.current_stage ?? ""] ?? "议题"}
                          </span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              <section className="min-w-0 rounded-2xl border border-teal-100 bg-white p-3 shadow-sm" data-testid="me-community-digest">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-sm font-semibold text-stone-900">社区动态摘要</h2>
                  <span className="text-[10px] text-stone-400">{session?.community_name || "我的小区"}</span>
                </div>
                {communityPosts.length === 0 ? (
                  <div data-testid="me-digest-empty" className="mt-2 flex items-center gap-2 rounded-xl bg-teal-50/50 px-2.5 py-2">
                    <XiaoyiFace size={30} state="idle" />
                    <p className="min-w-0 flex-1 text-[11px] leading-5 text-stone-500">
                      小区还没有公告。去社区大群发第一条公告，或者看看大家在聊什么。
                    </p>
                  </div>
                ) : (
                  <ul className="mt-2 space-y-1.5">
                    {communityPosts.map((post) => (
                      <li key={post.id} className="rounded-xl bg-teal-50/50 px-2.5 py-2">
                        <p className="truncate text-[11px] font-medium text-stone-800">
                          {post.kind === "announcement" ? "公告 · " : "互助 · "}
                          {post.title || post.body || "社区动态"}
                        </p>
                        <p className="mt-0.5 line-clamp-2 text-[10px] leading-4 text-stone-500">{post.body}</p>
                      </li>
                    ))}
                  </ul>
                )}
                <Link href="/messages?c=community" className="mt-2 inline-block text-[11px] font-medium text-teal-700 hover:underline">
                  去社区大群 →
                </Link>
              </section>
            </div>

            <p className="mt-4 text-center text-[10px] text-stone-400">
              议见 · 议小伴代管 ·{" "}
              <Link href="/messages" className="underline underline-offset-2">
                回到消息
              </Link>
            </p>
          </>
        )}
      </main>

      {/* 设置以四步抽屉打开，关闭后不留在主屏 */}
      {settingsOpen && (
        <ProxySettingsDrawer
          onClose={() => setSettingsOpen(false)}
          persona={persona}
          onSavePersona={savePersona}
          saving={saving}
          notice={notice}
          onAnonymize={() => void anonymize()}
          anonymizeBusy={anonymizeBusy}
          archive={archive}
          doneTasks={doneTasks.length}
          sessionUserId={session?.id ?? null}
          role={role}
          initialStep={settingsStep}
        />
      )}

      {/* 积分商城完整面板 */}
      {pointsOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/35 p-3"
          data-testid="points-mall-modal"
          onClick={() => setPointsOpen(false)}
        >
          <div className="w-full max-w-md" onClick={(event) => event.stopPropagation()}>
            <PointsMallPanel onClose={() => setPointsOpen(false)} />
          </div>
        </div>
      )}
    </>
  );
}
