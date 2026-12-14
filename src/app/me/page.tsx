"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { AppNav } from "@/components/app-nav";
import { AvatarFigure } from "@/components/avatar";
import { AvatarStudio } from "@/components/avatar-studio";
import type { HonorBadge } from "@/lib/honors";
import { DEFAULT_AVATAR, normalizeAvatar, type AvatarConfig } from "@/lib/avatar";
import { MePageSkeleton } from "@/components/ui/skeleton";
import {
  CONCERN_DOMAIN_OPTIONS,
  DEFAULT_PERSONA,
  EXPRESSION_STYLE_OPTIONS,
  VALUE_TAG_OPTIONS,
  type PersonaProfile,
} from "@/lib/app-options";
import { BUILDING_OPTIONS } from "@/lib/grid";
import { OWNERSHIP_OPTIONS } from "@/lib/ownership";
import { SpeechPrefPanel } from "@/components/speech-pref-panel";
import { CommunityCardPanel } from "@/components/community-card-panel";
import { isManagementRole, roleLabel } from "@/lib/roles";
import type { TaskEvidence } from "@/lib/types/db";
import { XiaoyiFace } from "@/components/room/xiaoyi-mascot";
import { useCompanionName } from "@/lib/companion-name";
import { buildTaskNudge } from "@/lib/companion-advisor";
import { CompanionTextareaGuide } from "@/components/companion-textarea-guide";

const ROOM_HREF = "/issues";

interface ArchiveItem {
  id: string;
  title: string;
  current_stage: string;
  closure_type: string | null;
  updated_at: string;
}

interface Archive {
  consensus: ArchiveItem[];
  paused: ArchiveItem[];
  watching: ArchiveItem[];
}

interface MyTask {
  id: string;
  issue_id: string;
  issue_title: string;
  issue_stage: string;
  description: string;
  due_date: string | null;
  status: string;
  evidence?: TaskEvidence[];
}

const TASK_STATUS_OPTIONS = [
  { value: "pending", label: "待办" },
  { value: "in_progress", label: "处理中" },
  { value: "done", label: "已完成" },
] as const;

const STAGE_LABEL: Record<string, string> = {
  DRAFT: "草稿",
  FRAMING: "梳理分歧",
  POSITIONING: "提出主张",
  HYBRIDIZING: "方案讨论",
  CONSOLIDATING: "确认共识",
  PAUSED: "休会中",
  PAUSED_REPORT: "阶段报告",
  CLOSED: "已结案",
};

function ArchiveGroup({ title, items, empty }: { title: string; items: ArchiveItem[]; empty: string }) {
  return (
    <div>
      <h3 className="text-xs font-medium text-black/60">
        {title}（{items.length}）
      </h3>
      {items.length === 0 ? (
        <p className="mt-1 text-xs text-black/40">{empty}</p>
      ) : (
        <ul className="mt-2 space-y-1.5">
          {items.map((item) => (
            <li key={item.id}>
              <Link
                href={`/issue/${item.id}/room`}
                className="flex items-center justify-between gap-2 rounded-xl bg-stone-50/80 px-3 py-2 text-sm transition hover:bg-orange-50/80 active:scale-95"
              >
                <span className="truncate">{item.title}</span>
                <span className="shrink-0 text-[11px] text-black/40">
                  {STAGE_LABEL[item.current_stage] ?? item.current_stage}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default function MePage() {
  const [persona, setPersona] = useState<PersonaProfile>(DEFAULT_PERSONA);
  const [avatar, setAvatar] = useState<AvatarConfig>(DEFAULT_AVATAR);
  const [archive, setArchive] = useState<Archive>({ consensus: [], paused: [], watching: [] });
  const [myTasks, setMyTasks] = useState<MyTask[]>([]);
  const [taskNotice, setTaskNotice] = useState<string | null>(null);
  const [taskBusyId, setTaskBusyId] = useState<string | null>(null);
  const [evidenceBusyId, setEvidenceBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [avatarNotice, setAvatarNotice] = useState<string | null>(null);
  const [avatarSaving, setAvatarSaving] = useState(false);
  const [anonymizeBusy, setAnonymizeBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [session, setSession] = useState<{
    id: string;
    community_id: string;
    community_name: string;
    location_full: string;
    building: string;
    role: string;
  } | null>(null);
  const [role, setRole] = useState<string>("resident");
  const [activationCode, setActivationCode] = useState("");
  const [activationBusy, setActivationBusy] = useState(false);
  const [activationNotice, setActivationNotice] = useState<string | null>(null);
  const [stats, setStats] = useState<{
    initiated: number;
    votes: number;
    adopted_cards: number;
    points: number;
  } | null>(null);
  const [identityTags, setIdentityTags] = useState<string[]>([]);
  const [honors, setHonors] = useState<HonorBadge[]>([]);
  const [openHonor, setOpenHonor] = useState<string | null>(null);
  const [nudgeTaskId, setNudgeTaskId] = useState<string | null>(null);
  const [nudgeCopiedTaskId, setNudgeCopiedTaskId] = useState<string | null>(null);
  const [companionNotice, setCompanionNotice] = useState<string | null>(null);
  const { name: companionName, save: saveCompanionName } = useCompanionName(session?.id);

  useEffect(() => {
    let active = true;
    (async () => {
      const [meResponse, avatarResponse, tasksResponse, sessionResponse, honorsResponse] = await Promise.all([
        fetch("/api/me").catch(() => null),
        fetch("/api/avatar").catch(() => null),
        fetch("/api/me/tasks").catch(() => null),
        fetch("/api/session", { cache: "no-store" }).catch(() => null),
        fetch("/api/me/honors", { cache: "no-store" }).catch(() => null),
      ]);
      try {
        if (!meResponse) throw new Error("画像加载失败");
        const payload = (await meResponse.json()) as {
          persona?: PersonaProfile;
          archive?: Archive;
          stats?: { initiated: number; votes: number; adopted_cards: number; points: number };
          identity_tags?: string[];
          error?: string;
        };
        if (meResponse.status === 401) throw new Error("请先登录，再设置议见分身。");
        if (!meResponse.ok || !payload.persona) throw new Error(payload.error ?? "画像加载失败");
        if (active) {
          setPersona(payload.persona);
          if (payload.archive) setArchive(payload.archive);
          if (payload.stats) setStats(payload.stats);
          if (payload.identity_tags) setIdentityTags(payload.identity_tags);
        }
        if (avatarResponse?.ok) {
          const avatarPayload = (await avatarResponse.json()) as { avatar?: AvatarConfig };
          if (active && avatarPayload.avatar) setAvatar(normalizeAvatar(avatarPayload.avatar));
        }
        if (tasksResponse?.ok) {
          const taskPayload = (await tasksResponse.json()) as { tasks?: MyTask[] };
          if (active) setMyTasks(taskPayload.tasks ?? []);
        }
        if (honorsResponse?.ok) {
          const honorPayload = (await honorsResponse.json()) as { badges?: HonorBadge[] };
          if (active) setHonors(honorPayload.badges ?? []);
        }
        if (sessionResponse?.ok) {
          const sessionPayload = (await sessionResponse.json()) as {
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
          if (sessionPayload.logged_in && sessionPayload.user && active) {
            setSession(sessionPayload.user);
            setRole(sessionPayload.user.role ?? "resident");
          }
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

  function toggleValueTag(tag: string) {
    setNotice(null);
    setPersona((prev) => {
      const exists = prev.value_tags.includes(tag);
      if (!exists && prev.value_tags.length >= 5) {
        setNotice("价值偏好最多选择 5 个，先取消一个再添加。");
        return prev;
      }
      return {
        ...prev,
        value_tags: exists ? prev.value_tags.filter((item) => item !== tag) : [...prev.value_tags, tag],
      };
    });
  }

  function toggleDomain(domain: string) {
    setNotice(null);
    setPersona((prev) => {
      const exists = prev.concern_domains.includes(domain);
      return {
        ...prev,
        concern_domains: exists
          ? prev.concern_domains.filter((item) => item !== domain)
          : [...prev.concern_domains, domain],
      };
    });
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
      setMyTasks((current) =>
        current.map((task) => (task.id === taskId ? { ...task, status } : task))
      );
      setTaskNotice("任务状态已更新，议见厅里也能看到这张任务的最新进度。");
    } catch (reason) {
      setTaskNotice(reason instanceof Error ? reason.message : "任务状态更新失败");
    } finally {
      setTaskBusyId(null);
    }
  }

  async function copyTaskNudge(task: MyTask) {
    const text = buildTaskNudge({
      issueTitle: task.issue_title,
      description: task.description,
      dueDate: task.due_date,
    });
    if (!navigator.clipboard) {
      setTaskNotice("当前浏览器不支持一键复制，请长按草稿手动复制。");
      return;
    }
    try {
      await navigator.clipboard.writeText(text);
      setNudgeCopiedTaskId(task.id);
      setTaskNotice("催收话术已复制。请先核对实际进度，再由你本人粘贴到群里发送。");
    } catch {
      setTaskNotice("复制没有成功，请长按草稿手动复制。");
    }
  }

  async function uploadTaskEvidence(event: FormEvent<HTMLFormElement>, task: MyTask) {
    event.preventDefault();
    if (evidenceBusyId) return;
    const formElement = event.currentTarget;
    const formData = new FormData(formElement);
    formData.set("task_id", task.id);
    setEvidenceBusyId(task.id);
    setTaskNotice(null);
    try {
      const response = await fetch(`/api/issues/${task.issue_id}/tasks/evidence`, {
        method: "POST",
        body: formData,
      });
      const payload = (await response.json()) as {
        evidence?: TaskEvidence;
        message?: string;
        error?: string;
      };
      if (!response.ok || !payload.evidence) {
        throw new Error(payload.message ?? payload.error ?? "执行凭证上传失败");
      }
      const saved = payload.evidence;
      setMyTasks((current) =>
        current.map((item) =>
          item.id === task.id ? { ...item, evidence: [...(item.evidence ?? []), saved] } : item
        )
      );
      formElement.reset();
      setTaskNotice("现场照片和进度说明已保存。议题成员可在谈拢卡的「后续办理事项」中查看执行凭证。");
    } catch (reason) {
      setTaskNotice(reason instanceof Error ? reason.message : "执行凭证上传失败");
    } finally {
      setEvidenceBusyId(null);
    }
  }

  async function save() {
    setNotice(null);
    try {
      const response = await fetch("/api/me", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(persona),
      });
      const payload = (await response.json()) as { error?: string };
      if (!response.ok) throw new Error(payload.error ?? "画像保存失败");
      setNotice(
        "已保存。产权状态会在极简表决与谈拢卡确认时生效：租户的诉求会记入“租户心声”并附在纪要后，但不计入业主票数。AI 不会替你表态或投票。"
      );
    } catch (reason) {
      setNotice(reason instanceof Error ? reason.message : "画像保存失败");
    }
  }

  async function saveAvatar() {
    setAvatarNotice(null);
    setAvatarSaving(true);
    try {
      const response = await fetch("/api/avatar", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(avatar),
      });
      const payload = (await response.json()) as { avatar?: AvatarConfig; error?: string; message?: string };
      if (!response.ok) throw new Error(payload.message ?? payload.error ?? "头像保存失败");
      if (payload.avatar) setAvatar(normalizeAvatar(payload.avatar));
      setAvatarNotice("头像已保存，会显示在议见厅每条消息左侧。官方身份仍会显示对应的官方头像和红色标识。");
    } catch (reason) {
      setAvatarNotice(reason instanceof Error ? reason.message : "头像保存失败");
    } finally {
      setAvatarSaving(false);
    }
  }

  async function anonymize() {
    if (anonymizeBusy) return;
    const confirmed = window.confirm(
      "确定申请数据脱敏吗？你的个人资料和历史发言作者名将统一显示为“匿名居民”，发言内容仍保留用于议事追溯。"
    );
    if (!confirmed) return;
    setAnonymizeBusy(true);
    setNotice(null);
    try {
      const response = await fetch("/api/me/anonymize", { method: "POST" });
      const payload = (await response.json()) as {
        display_name?: string;
        messages_updated?: number;
        message?: string;
        error?: string;
      };
      if (!response.ok) throw new Error(payload.message ?? payload.error ?? "脱敏失败");
      setPersona((current) => ({ ...current, display_name: payload.display_name ?? "匿名居民" }));
      setNotice(`脱敏完成：${payload.messages_updated ?? 0} 条历史发言已显示为“匿名居民”。`);
    } catch (reason) {
      setNotice(reason instanceof Error ? reason.message : "脱敏失败");
    } finally {
      setAnonymizeBusy(false);
    }
  }

  async function activateOfficial() {
    if (activationBusy) return;
    const code = activationCode.trim();
    if (!code) {
      setActivationNotice("请输入邀请码。");
      return;
    }
    setActivationBusy(true);
    setActivationNotice(null);
    try {
      const response = await fetch("/api/me/activate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code }),
      });
      const payload = (await response.json()) as { role?: string; message?: string; error?: string };
      if (!response.ok) throw new Error(payload.message ?? payload.error ?? "认证失败");
      setRole(payload.role ?? role);
      setActivationNotice(payload.message ?? "认证成功。");
      setActivationCode("");
      // 刷新页面，让顶部导航立即出现「工作台 · 管理端」入口
      setTimeout(() => window.location.reload(), 800);
    } catch (reason) {
      setActivationNotice(reason instanceof Error ? reason.message : "认证失败");
    } finally {
      setActivationBusy(false);
    }
  }

  const today = new Date(Date.now() + 8 * 60 * 60 * 1000).toISOString().slice(0, 10);

  return (
    <>
      <AppNav />
      <main className="mx-auto max-w-3xl px-4 pb-16 pt-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <Link href="/" className="text-xs text-stone-400 transition hover:text-stone-700">
              ← 返回首页
            </Link>
            <h1 className="mt-2 text-2xl font-semibold tracking-tight">我的主页</h1>
          </div>
          <span className="rounded-full bg-teal-50 px-3 py-1 text-xs text-teal-800 ring-1 ring-teal-100">云端账号</span>
        </div>

        {loading ? (
          <MePageSkeleton />
        ) : (
          <>
            {/* 个人名片 */}
            <section
              data-testid="profile-card"
              className="mt-5 overflow-hidden rounded-3xl bg-white/85 shadow-[0_18px_50px_-32px_rgba(120,80,40,0.45)]"
            >
              <div className="flex flex-col gap-5 p-6 sm:flex-row sm:items-center">
                <AvatarFigure avatar={avatar} size={104} className="rounded-3xl shadow-sm" />
                <div className="min-w-0 flex-1">
                  <h2 className="text-xl font-semibold text-stone-900">{persona.display_name}</h2>
                  <p className="mt-1 flex items-center gap-1.5 text-sm text-stone-500">
                    <span aria-hidden>📍</span>
                    <span className="truncate" title={session?.location_full ?? undefined}>
                      {session?.location_full ?? session?.community_name ?? "尚未选择小区"}
                    </span>
                  </p>
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {identityTags.map((tag) => (
                      <span
                        key={tag}
                        className="rounded-full bg-orange-50 px-2.5 py-1 text-[11px] font-medium text-orange-800 ring-1 ring-orange-100"
                      >
                        {tag}
                      </span>
                    ))}
                    {session?.building && (
                      <span className="rounded-full bg-teal-50 px-2.5 py-1 text-[11px] text-teal-800 ring-1 ring-teal-100">
                        {session.building}
                      </span>
                    )}
                  </div>
                  <div className="mt-4 flex flex-wrap items-end gap-2">
                    <span className="text-2xl font-bold tabular-nums text-orange-700">{stats?.points ?? 0}</span>
                    <span className="pb-1 text-[11px] text-stone-400">社区贡献值</span>
                    <Link
                      href="/me/points"
                      data-testid="points-mall-entry"
                      className="ml-auto rounded-full bg-orange-50 px-3 py-1.5 text-[11px] font-medium text-orange-800 ring-1 ring-orange-100 transition hover:bg-orange-100"
                    >
                      积分兑换 →
                    </Link>
                  </div>
                </div>
                <button
                  type="button"
                  data-testid="me-location-switch"
                  onClick={() => window.dispatchEvent(new CustomEvent("yijian:open-location"))}
                  className="shrink-0 self-start rounded-full bg-orange-50 px-3.5 py-1.5 text-xs text-orange-700 ring-1 ring-orange-100 transition hover:bg-orange-100 active:scale-95"
                >
                  修改位置
                </button>
              </div>
            </section>

            {/* 官方认证 */}
            <section data-testid="official-verification" className="mt-5 rounded-3xl bg-white/85 p-5 shadow-sm">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="text-sm font-medium text-stone-900">官方认证</h2>
                  <p className="mt-1 text-xs leading-5 text-stone-500">
                    所有账号默认是普通居民。居委会主任、物业协管员请在此输入官方邀请码完成身份认证；邀请码由居委会统一发放，请勿公开传播。
                  </p>
                </div>
                <span
                  className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] ${
                    isManagementRole(role)
                      ? "bg-teal-50 text-teal-800 ring-1 ring-teal-100"
                      : "bg-stone-100 text-stone-500"
                  }`}
                >
                  {isManagementRole(role) ? roleLabel(role) : "未认证"}
                </span>
              </div>

              {isManagementRole(role) ? (
                <div className="mt-3 flex flex-wrap items-center gap-3">
                  <span className="rounded-full bg-teal-50 px-3 py-1 text-xs text-teal-800 ring-1 ring-teal-100">
                    ✓ 已认证：{roleLabel(role)}
                  </span>
                  <Link href="/console/admin" className="text-xs font-medium text-orange-700 hover:underline">
                    进入治理台 →
                  </Link>
                </div>
              ) : (
                <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                  <input
                    data-testid="activation-code-input"
                    value={activationCode}
                    onChange={(event) => {
                      setActivationNotice(null);
                      setActivationCode(event.target.value);
                    }}
                    maxLength={40}
                    placeholder="输入官方邀请码，例如 YJ-ADMIN-2026"
                    className="min-w-0 flex-1 rounded-xl border border-orange-200 px-3 py-2.5 text-sm outline-none focus:border-orange-400"
                  />
                  <button
                    type="button"
                    data-testid="activation-submit"
                    onClick={() => void activateOfficial()}
                    disabled={activationBusy || !activationCode.trim()}
                    className="rounded-xl bg-orange-600 px-4 py-2.5 text-sm font-medium text-white disabled:opacity-50"
                  >
                    {activationBusy ? "认证中…" : "激活官方身份"}
                  </button>
                </div>
              )}

              {activationNotice && (
                <p className="mt-2 rounded-lg border border-teal-200 bg-teal-50 p-2.5 text-xs text-teal-800">
                  {activationNotice}
                </p>
              )}
            </section>

            {/* 我和我的小议伴：只统计真实议事档案与任务，不虚构陪伴数据 */}
            <section
              data-testid="companion-growth"
              className="relative mt-5 overflow-hidden rounded-3xl border border-orange-100 bg-gradient-to-br from-orange-50 via-white to-teal-50 p-5 shadow-sm"
            >
              <div className="pointer-events-none absolute -right-8 -top-10 h-32 w-32 rounded-full bg-orange-200/25 blur-2xl" />
              <div className="relative flex items-start gap-3">
                <XiaoyiFace size={52} />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-base font-semibold text-stone-900">我和{companionName}</h2>
                    <span className="rounded-full bg-white/80 px-2 py-0.5 text-[10px] text-teal-800 ring-1 ring-teal-100">成长印记</span>
                  </div>
                  <p className="mt-1 text-xs leading-5 text-stone-600">
                    每一次把分歧说清楚、每一次把谈拢的事情办下去，都是我们真实走过的邻里时光。
                  </p>
                </div>
              </div>

              <div className="relative mt-4 grid grid-cols-3 gap-2.5">
                <div className="rounded-2xl bg-white/80 p-3 text-center ring-1 ring-white">
                  <p data-testid="companion-journey-count" className="text-2xl font-semibold tabular-nums text-orange-700">
                    {archive.consensus.length + archive.paused.length}
                  </p>
                  <p className="mt-1 text-[11px] text-stone-500">已沉淀的协商</p>
                </div>
                <div className="rounded-2xl bg-white/80 p-3 text-center ring-1 ring-white">
                  <p data-testid="companion-consensus-count" className="text-2xl font-semibold tabular-nums text-emerald-700">
                    {archive.consensus.length}
                  </p>
                  <p className="mt-1 text-[11px] text-stone-500">谈拢档案</p>
                </div>
                <div className="rounded-2xl bg-white/80 p-3 text-center ring-1 ring-white">
                  <p data-testid="companion-task-count" className="text-2xl font-semibold tabular-nums text-teal-700">
                    {myTasks.filter((task) => task.status === "done").length}
                  </p>
                  <p className="mt-1 text-[11px] text-stone-500">完成的任务</p>
                </div>
              </div>
              <p className="relative mt-2 text-[10px] leading-4 text-stone-400">
                按当前已载入的议事档案与任务记录统计；休会也是正式成果，不把进行中议题算作已谈拢。
              </p>

              <details data-testid="companion-rename-me" className="relative mt-3 rounded-xl bg-white/65 px-3 py-2">
                <summary className="cursor-pointer text-xs font-medium text-stone-600">给{companionName}改个名字</summary>
                <form
                  className="mt-2 flex gap-2"
                  onSubmit={(event) => {
                    event.preventDefault();
                    const value = new FormData(event.currentTarget).get("companion_name");
                    const saved = saveCompanionName(typeof value === "string" ? value : "");
                    setCompanionNotice(
                      saved
                        ? `好，以后你的专属社区伙伴就叫「${saved}」。`
                        : "名字支持 1—12 个字符，请不要包含特殊括号。"
                    );
                  }}
                >
                  <input
                    key={companionName}
                    name="companion_name"
                    data-testid="companion-name-me-input"
                    defaultValue={companionName}
                    maxLength={12}
                    required
                    aria-label="社区伙伴昵称"
                    className="min-h-10 min-w-0 flex-1 rounded-xl border border-orange-200 bg-white px-3 text-sm outline-none focus:border-orange-400"
                  />
                  <button
                    type="submit"
                    data-testid="companion-name-me-save"
                    className="min-h-10 rounded-xl bg-orange-600 px-4 text-xs font-medium text-white"
                  >
                    保存昵称
                  </button>
                </form>
                {companionNotice && <p className="mt-2 text-xs leading-5 text-teal-800">{companionNotice}</p>}
              </details>
            </section>

            {/* 我的印记 */}
            <section data-testid="my-marks" className="mt-5">
              <h2 className="px-1 text-sm font-medium text-stone-700">我的印记</h2>
              <div className="mt-2 grid grid-cols-3 gap-3">
                <div className="rounded-2xl bg-white/80 p-4 shadow-sm">
                  <p className="text-[11px] text-stone-400">我发起的议题</p>
                  <p className="mt-1.5 text-2xl font-semibold tabular-nums text-stone-900">
                    {stats?.initiated ?? 0}
                    <span className="ml-1 text-xs font-normal text-stone-400">件</span>
                  </p>
                </div>
                <div className="rounded-2xl bg-white/80 p-4 shadow-sm">
                  <p className="text-[11px] text-stone-400">我参与的投票</p>
                  <p className="mt-1.5 text-2xl font-semibold tabular-nums text-stone-900">
                    {stats?.votes ?? 0}
                    <span className="ml-1 text-xs font-normal text-stone-400">次</span>
                  </p>
                </div>
                <div className="rounded-2xl bg-white/80 p-4 shadow-sm">
                  <p className="text-[11px] text-stone-400">被采纳的立场卡</p>
                  <p className="mt-1.5 text-2xl font-semibold tabular-nums text-orange-700">
                    {stats?.adopted_cards ?? 0}
                    <span className="ml-1 text-xs font-normal text-stone-400">张</span>
                  </p>
                </div>
              </div>
            </section>

            {/* 社区高光档案 */}
            <section data-testid="my-honors" className="mt-5">
              <div className="flex items-center justify-between px-1">
                <h2 className="text-sm font-medium text-stone-700">社区高光档案</h2>
                <span className="rounded-full bg-orange-50 px-2.5 py-0.5 text-[11px] text-orange-800 ring-1 ring-orange-100">
                  {honors.length} 枚徽章
                </span>
              </div>
              <p className="mt-1 px-1 text-xs text-stone-500">
                主动让步、立场被写进谈拢卡，都会在这里留下记录。点击徽章看当时的发言与结案。
              </p>

              {honors.length === 0 ? (
                <p className="mt-2 rounded-2xl bg-white/70 p-4 text-xs text-stone-500 shadow-sm">
                  还没有徽章。第一次在议题里主动提出可交换的条件，就有可能获得【破冰先锋】。
                </p>
              ) : (
                <ul className="mt-2 space-y-2">
                  {honors.map((badge) => {
                    const expanded = openHonor === badge.kind;
                    return (
                      <li key={badge.kind} className="rounded-2xl bg-white/85 p-3.5 shadow-sm">
                        <button
                          type="button"
                          data-testid={`honor-${badge.kind}`}
                          onClick={() => setOpenHonor(expanded ? null : badge.kind)}
                          className="flex w-full items-start gap-3 text-left"
                        >
                          <span aria-hidden className="text-2xl leading-7">
                            {badge.emoji}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="flex items-center gap-2">
                              <span className="text-sm font-semibold text-stone-900">【{badge.label}】</span>
                              {badge.count > 1 && (
                                <span className="rounded-full bg-orange-50 px-2 py-0.5 text-[10px] text-orange-700">
                                  ×{badge.count}
                                </span>
                              )}
                            </span>
                            <span className="mt-0.5 block text-[11px] leading-5 text-stone-500">{badge.blurb}</span>
                          </span>
                          <span className="shrink-0 text-[11px] text-stone-400">{expanded ? "收起" : "看记录"}</span>
                        </button>
                        {expanded && (
                          <ul className="mt-2 space-y-1.5 border-t border-stone-100 pt-2">
                            {badge.evidence.map((evidence, index) => (
                              <li key={`${evidence.issue_id}-${index}`} className="text-[11px] leading-5 text-stone-600">
                                <Link
                                  href={`/issue/${evidence.issue_id}/minutes`}
                                  className="font-medium text-teal-700 underline-offset-2 hover:underline"
                                >
                                  {evidence.issue_title}
                                </Link>
                                {evidence.date && (
                                  <span className="ml-1 text-stone-400">
                                    {new Date(evidence.date).toLocaleDateString("zh-CN")}
                                  </span>
                                )}
                                <span className="mt-0.5 block text-stone-500">{evidence.excerpt}</span>
                              </li>
                            ))}
                          </ul>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>

            {/* 我的任务 */}
            <section data-testid="my-tasks" className="mt-5">
              <div className="flex items-center justify-between px-1">
                <h2 className="text-sm font-medium text-stone-700">我的任务</h2>
                <span className="rounded-full bg-teal-50 px-2.5 py-0.5 text-[11px] text-teal-800 ring-1 ring-teal-100">
                  {myTasks.filter((task) => task.status !== "done").length} 项待办
                </span>
              </div>
              <p className="mt-1 px-1 text-xs text-stone-500">
                谈拢卡里指派给你的待办。完成后更新状态并留下现场凭证，让居民看到事情真的在办。
              </p>

              {taskNotice && (
                <p className="mt-2 rounded-xl bg-teal-50 p-2.5 text-xs text-teal-800">{taskNotice}</p>
              )}

              {myTasks.length === 0 ? (
                <p className="mt-2 rounded-2xl bg-white/70 p-4 text-xs text-stone-500 shadow-sm">
                  暂时没有指派给你的任务。主持人指派后，这里会出现待办。
                </p>
              ) : (
                <ul className="mt-2 space-y-2">
                  {myTasks.map((task) => {
                    const done = task.status === "done";
                    const overdue =
                      Boolean(task.due_date) && !done && (task.due_date as string) < today;
                    return (
                      <li
                        key={task.id}
                        className={`rounded-2xl bg-white/80 p-3.5 shadow-sm transition ${
                          done ? "opacity-70" : ""
                        }`}
                      >
                        <div className="flex items-start gap-3">
                          <button
                            type="button"
                            aria-label={done ? "标记为待办" : "标记为已完成"}
                            onClick={() => updateMyTask(task.id, done ? "pending" : "done")}
                            disabled={taskBusyId === task.id}
                            className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs transition active:scale-95 ${
                              done
                                ? "bg-teal-700 text-white"
                                : "bg-white text-transparent ring-2 ring-stone-300 hover:ring-teal-400"
                            }`}
                          >
                            ✓
                          </button>
                          <div className="min-w-0 flex-1">
                            <p
                              className={`text-sm ${
                                done ? "text-stone-400 line-through" : "font-medium text-stone-800"
                              }`}
                            >
                              {task.description}
                            </p>
                            <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-stone-400">
                              <Link href={`/issue/${task.issue_id}/room`} className="text-orange-700 hover:underline">
                                {task.issue_title}
                              </Link>
                              {task.due_date && (
                                <span className={overdue ? "font-medium text-rose-700" : ""}>
                                  截止 {task.due_date}
                                </span>
                              )}
                              {overdue && (
                                <span className="rounded-full bg-rose-100 px-2 py-0.5 text-rose-700">已逾期</span>
                              )}
                            </div>
                          </div>
                        </div>

                        <div className="mt-2.5 flex flex-wrap gap-1.5 pl-9">
                          {TASK_STATUS_OPTIONS.map((option) => (
                            <button
                              key={option.value}
                              type="button"
                              onClick={() => updateMyTask(task.id, option.value)}
                              disabled={taskBusyId === task.id || task.status === option.value}
                              className={`rounded-full px-3 py-1 text-[11px] transition active:scale-95 ${
                                task.status === option.value
                                  ? "bg-teal-700 text-white"
                                  : "bg-stone-100 text-stone-600 disabled:opacity-50"
                              }`}
                            >
                              {option.label}
                            </button>
                          ))}
                          {!done && (
                            <button
                              type="button"
                              data-testid={`task-nudge-${task.id}`}
                              aria-expanded={nudgeTaskId === task.id}
                              onClick={() => {
                                setNudgeTaskId((current) => (current === task.id ? null : task.id));
                                setNudgeCopiedTaskId(null);
                                setTaskNotice(null);
                              }}
                              className="rounded-full bg-orange-50 px-3 py-1 text-[11px] font-medium text-orange-700 ring-1 ring-orange-100 transition hover:bg-orange-100 active:scale-95"
                            >
                              让{companionName}帮我催一催
                            </button>
                          )}
                        </div>

                        {!done && nudgeTaskId === task.id && (
                          <div data-testid={`task-nudge-panel-${task.id}`} className="mt-2.5 rounded-2xl border border-orange-100 bg-orange-50/60 p-3">
                            <p className="text-xs font-medium text-orange-900">
                              {overdue ? "任务已经逾期，先别只催促，给大家一个能配合的具体说法。" : "需要邻里配合时，可以把事情和期限说清楚，也给对方留出台阶。"}
                            </p>
                            <textarea
                              data-testid={`task-nudge-draft-${task.id}`}
                              readOnly
                              rows={4}
                              value={buildTaskNudge({
                                issueTitle: task.issue_title,
                                description: task.description,
                                dueDate: task.due_date,
                              })}
                              onFocus={(event) => event.currentTarget.select()}
                              className="mt-2 w-full resize-none rounded-xl border border-orange-200 bg-white px-3 py-2 text-xs leading-5 text-stone-700 outline-none"
                            />
                            <div className="mt-2 flex flex-wrap gap-2">
                              <button
                                type="button"
                                data-testid={`task-nudge-copy-${task.id}`}
                                onClick={() => void copyTaskNudge(task)}
                                className="rounded-full bg-orange-600 px-3 py-1.5 text-[11px] font-medium text-white"
                              >
                                {nudgeCopiedTaskId === task.id ? "已复制话术" : "复制催收话术"}
                              </button>
                              <Link
                                href={`/issue/${task.issue_id}/room`}
                                className="rounded-full bg-white px-3 py-1.5 text-[11px] font-medium text-teal-800 ring-1 ring-teal-100"
                              >
                                去议见厅核对进度 →
                              </Link>
                            </div>
                            <p className="mt-2 text-[10px] leading-4 text-stone-500">
                              这里只生成草稿，不会自动发送。请核对进度后，由你本人复制到群里发送。
                            </p>
                          </div>
                        )}

                        <details
                          className="mt-2.5 rounded-xl bg-teal-50/60 pl-1"
                          data-testid={`evidence-form-${task.id}`}
                        >
                          <summary className="flex min-h-11 cursor-pointer items-center justify-between gap-2 px-3 py-2 text-xs font-medium text-teal-900">
                            <span>现场执行凭证</span>
                            <span className="text-[11px] font-normal text-teal-800/70">
                              {task.evidence?.length ? `已留痕 ${task.evidence.length} 次` : "上传照片与进度"}
                            </span>
                          </summary>
                          <div className="p-3 pt-0">
                            {(task.evidence?.length ?? 0) > 0 && (
                              <ul className="mb-3 space-y-2">
                                {task.evidence?.map((item) => (
                                  <li key={item.id} className="flex min-w-0 gap-3 rounded-lg bg-white p-2">
                                    {item.image_url ? (
                                      <a href={item.image_url} target="_blank" rel="noreferrer" className="shrink-0">
                                        <img
                                          src={item.image_url}
                                          alt={`${task.description}的现场执行照片`}
                                          className="h-20 w-20 rounded-lg object-cover"
                                        />
                                      </a>
                                    ) : (
                                      <span className="flex h-20 w-20 shrink-0 items-center justify-center rounded-lg bg-stone-100 text-center text-[10px] text-stone-500">
                                        刷新后查看照片
                                      </span>
                                    )}
                                    <div className="min-w-0 text-[11px] leading-5 text-stone-600">
                                      <p className="break-words text-xs text-stone-800">{item.note}</p>
                                      <p className="mt-1">
                                        {item.reporter_name} ·{" "}
                                        {new Date(item.created_at).toLocaleString("zh-CN", { hour12: false })}
                                      </p>
                                    </div>
                                  </li>
                                ))}
                              </ul>
                            )}

                            <form onSubmit={(event) => void uploadTaskEvidence(event, task)} className="space-y-2">
                              <label className="block text-[11px] font-medium text-teal-900">
                                一句现场进度（必填）
                                <CompanionTextareaGuide scene="task_progress" ownerId={session?.id} className="mt-1">
                                  <textarea
                                    name="note"
                                    required
                                    maxLength={200}
                                    rows={2}
                                    placeholder="例如：今天已向街道办递交材料，拿到了受理回执。"
                                    className="w-full resize-none rounded-lg bg-white px-3 py-2 text-sm font-normal text-stone-800 outline-none ring-1 ring-teal-100 focus:ring-teal-400"
                                  />
                                </CompanionTextareaGuide>
                              </label>
                              <label className="block text-[11px] font-medium text-teal-900">
                                现场照片（JPG / PNG / WebP，不超过 5MB）
                                <input
                                  name="photo"
                                  type="file"
                                  required
                                  accept="image/jpeg,image/png,image/webp"
                                  className="mt-1 block min-h-11 w-full rounded-lg bg-white p-2 text-xs font-normal text-stone-600 ring-1 ring-teal-100 file:mr-3 file:min-h-9 file:rounded-lg file:border-0 file:bg-teal-100 file:px-3 file:text-teal-900"
                                />
                              </label>
                              <button
                                type="submit"
                                disabled={evidenceBusyId === task.id}
                                className="min-h-11 w-full rounded-lg bg-teal-700 px-4 py-2 text-xs font-medium text-white transition active:scale-95 disabled:opacity-50"
                              >
                                {evidenceBusyId === task.id ? "正在上传并留痕…" : "上传执行凭证"}
                              </button>
                              <p className="text-[10px] leading-4 text-teal-900/60">
                                仅本议题成员可查看。照片链接一小时后过期，刷新页面会重新签发，不影响原始凭证留档。
                              </p>
                            </form>
                          </div>
                        </details>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          </>
        )}

        <section data-testid="avatar-builder" className="mt-6 rounded-3xl bg-white/85 p-5 shadow-sm sm:p-6">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-sm font-medium">捏一个我</h2>
              <p className="mt-1 text-xs text-stone-500">
                脸型、肤色、发型、五官、服装、配件、道具、场景底色自由组合，150px 实时预览，不用上传照片。
              </p>
            </div>
            <span className="rounded-full bg-orange-50 px-2.5 py-1 text-[11px] text-orange-700 ring-1 ring-orange-100">
              实时预览
            </span>
          </div>

          <AvatarStudio
            avatar={avatar}
            onChange={(patch) => {
              setAvatarNotice(null);
              setAvatar((prev) => ({ ...prev, ...patch }));
            }}
            onSave={() => void saveAvatar()}
            saving={avatarSaving}
          />

          {avatarNotice && (
            <p className="mt-4 rounded-xl bg-teal-50 p-3 text-xs leading-5 text-teal-800">{avatarNotice}</p>
          )}
          <p className="mt-3 text-[11px] leading-5 text-stone-400">
            官方身份（居委会 / 物业）在议见厅会自动显示对应配饰与红色标识，避免冒充。
          </p>
        </section>

        <section className="mt-6 rounded-3xl bg-white/85 p-5 shadow-sm">
          <h2 className="text-sm font-medium">议见分身设置</h2>
          <p className="mt-1 text-xs text-black/50">
            这些偏好用于让 AI 帮你组织表达、在压力测试里给出更贴合你关切的追问；不会替你投票，也不会改变你的立场卡内容。
          </p>

          <div className="mt-5">
            <h3 className="text-xs font-medium text-black/60">价值偏好标签（3—5 个）</h3>
            <div className="mt-2 flex flex-wrap gap-2">
              {VALUE_TAG_OPTIONS.map((tag) => {
                const active = persona.value_tags.includes(tag);
                return (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => toggleValueTag(tag)}
                    className={
                      active
                        ? "rounded-full bg-orange-600 px-3 py-1.5 text-xs text-white"
                        : "rounded-full border border-orange-200 px-3 py-1.5 text-xs text-stone-500 hover:border-orange-400"
                    }
                  >
                    {tag}
                  </button>
                );
              })}
            </div>
            <p className="mt-1 text-[11px] text-black/40">已选 {persona.value_tags.length} / 5</p>
          </div>

          <div className="mt-5">
            <h3 className="text-xs font-medium text-black/60">关注领域</h3>
            <div className="mt-2 flex flex-wrap gap-2">
              {CONCERN_DOMAIN_OPTIONS.map((domain) => {
                const active = persona.concern_domains.includes(domain);
                return (
                  <button
                    key={domain}
                    type="button"
                    onClick={() => toggleDomain(domain)}
                    className={
                      active
                        ? "rounded-full bg-teal-700 px-3 py-1.5 text-xs text-white"
                        : "rounded-full border border-orange-200 px-3 py-1.5 text-xs text-stone-500 hover:border-orange-400"
                    }
                  >
                    {domain}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="mt-5 rounded-xl border border-amber-200 bg-amber-50/60 p-4">
            <h3 className="text-xs font-medium text-amber-900">所属楼栋 / 单元</h3>
            <p className="mt-1 text-[11px] leading-5 text-amber-900/70">
              楼栋级议题只会推送给对应楼栋的居民。未绑定时，你看不到任何“指定楼栋”议题；绑定后可随时修改。
            </p>
            <select
              data-testid="building-select"
              value={persona.building ?? ""}
              onChange={(event) => {
                setNotice(null);
                setPersona((prev) => ({ ...prev, building: event.target.value }));
              }}
              className="mt-2 w-full rounded-lg border border-amber-300 bg-white px-3 py-2 text-sm outline-none focus:border-amber-500"
            >
              <option value="">暂不绑定（只看全小区议题）</option>
              {BUILDING_OPTIONS.map((building) => (
                <option key={building} value={building}>
                  {building}
                </option>
              ))}
            </select>
          </div>

          <div data-testid="ownership-select" className="mt-5 rounded-xl border border-rose-200 bg-rose-50/50 p-4">
            <h3 className="text-xs font-medium text-rose-900">产权状态</h3>
            <p className="mt-1 text-[11px] leading-5 text-rose-900/70">
              业主拥有完整表决权；租户可以表达诉求、诉求会附在纪要后，但按现行规则不计入票数；家属与业主同住，可代为表决。
            </p>
            <div className="mt-2 grid grid-cols-3 gap-2">
              {OWNERSHIP_OPTIONS.map((option) => {
                const active = (persona.ownership ?? "owner") === option.value;
                return (
                  <button
                    key={option.value}
                    type="button"
                    data-testid={`ownership-${option.value}`}
                    onClick={() => {
                      setNotice(null);
                      setPersona((prev) => ({ ...prev, ownership: option.value }));
                    }}
                    className={`rounded-xl border px-2 py-2 text-center text-xs font-medium ${
                      active
                        ? "border-rose-400 bg-white text-rose-900 ring-1 ring-rose-300"
                        : "border-rose-100 bg-white/60 text-stone-500 hover:border-rose-300"
                    }`}
                  >
                    {option.label}
                    <span className="mt-0.5 block text-[9px] font-normal text-stone-400">{option.note}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <SpeechPrefPanel />

          <CommunityCardPanel />

          <div className="mt-5">
            <h3 className="text-xs font-medium text-black/60">表达风格</h3>
            <div className="mt-2 grid gap-2 sm:grid-cols-2">
              {EXPRESSION_STYLE_OPTIONS.map((option) => {
                const active = persona.expression_style === option.value;
                return (
                  <button
                    key={option.value}
                    type="button"
                    onClick={() => {
                      setNotice(null);
                      setPersona((prev) => ({ ...prev, expression_style: option.value }));
                    }}
                    className={
                      active
                        ? "rounded-xl border border-orange-300 bg-orange-50 px-3 py-2 text-left text-xs font-medium"
                        : "rounded-xl border border-orange-100 px-3 py-2 text-left text-xs text-stone-500 hover:border-orange-300"
                    }
                  >
                    {option.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="mt-5 rounded-xl border border-amber-200 bg-amber-50 p-4">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h3 className="text-xs font-medium text-amber-900">弱信号代理（默认关闭）</h3>
                <p className="mt-1 text-[11px] leading-5 text-amber-900/70">
                  开启后，分身可以提醒你“议题有新进展”，但不会替你表态、不会代填立场卡，也不会自动投票。代理逻辑在后续迭代实现。
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={persona.proxy_signal_enabled}
                onClick={() => {
                  setNotice(null);
                  setPersona((prev) => ({ ...prev, proxy_signal_enabled: !prev.proxy_signal_enabled }));
                }}
                className={
                  persona.proxy_signal_enabled
                    ? "h-7 w-12 shrink-0 rounded-full bg-teal-700 p-0.5 text-left"
                    : "h-7 w-12 shrink-0 rounded-full bg-stone-200 p-0.5 text-left"
                }
              >
                <span
                  className={
                    persona.proxy_signal_enabled
                      ? "block h-6 w-6 translate-x-5 rounded-full bg-white transition"
                      : "block h-6 w-6 rounded-full bg-white transition"
                  }
                />
              </button>
            </div>
          </div>

          <div className="mt-5 flex flex-wrap items-center gap-3">
            <button type="button" onClick={save} className="rounded-xl bg-orange-600 px-4 py-2 text-sm text-white">
              保存分身设置
            </button>
            <Link href={ROOM_HREF} className="text-xs text-black/55 hover:text-black">
              去议见厅看看 →
            </Link>
          </div>

          {notice && (
            <p className="mt-3 rounded-lg border border-teal-200 bg-teal-50 p-3 text-xs text-teal-800">
              {notice}
            </p>
          )}
        </section>

        <section className="mt-6 rounded-3xl bg-white/85 p-5 shadow-sm" data-testid="privacy-settings">
          <h2 className="text-sm font-medium">隐私与数据脱敏</h2>
          <p className="mt-1 text-xs leading-5 text-stone-500">
            不想在议事中显示真名时，可一键把个人资料和历史发言的作者名改成“匿名居民”。发言内容保留，少数意见与议事证据不会被删除。
          </p>
          <button
            type="button"
            data-testid="anonymize-me"
            onClick={() => void anonymize()}
            disabled={anonymizeBusy}
            className="mt-3 rounded-xl border border-stone-300 bg-stone-50 px-4 py-2 text-xs font-medium text-stone-700 disabled:opacity-50"
          >
            {anonymizeBusy ? "正在脱敏…" : "申请数据脱敏"}
          </button>
        </section>

        <section className="mt-6 rounded-3xl bg-white/85 p-5 shadow-sm">
          <h2 className="text-sm font-medium">我的议事档案</h2>
          <p className="mt-1 text-xs text-black/50">你参与过的事，都记在这里；休会的议题也会一直保留。</p>
          <div className="mt-4 space-y-4">
            <ArchiveGroup title="已达成共识" items={archive.consensus} empty="还没有已达成共识的议题。" />
            <ArchiveGroup title="暂时休会" items={archive.paused} empty="没有休会中的议题。" />
            <ArchiveGroup title="我关心的" items={archive.watching} empty="还没有进行中的议题。" />
          </div>
        </section>

        <div className="mt-6 grid gap-3 sm:grid-cols-2">
          {isManagementRole(role) && (
            <Link href="/console/admin" className="rounded-xl border border-orange-100 bg-white/90 p-4 text-sm shadow-sm hover:border-orange-300">
              去治理台看议题池与审核队列 →
            </Link>
          )}
          <Link href="/kb" className="rounded-xl border border-orange-100 bg-white/90 p-4 text-sm shadow-sm hover:border-orange-300">
            去智库查看规范 / 案例 / 程序 →
          </Link>
        </div>
      </main>
    </>
  );
}
