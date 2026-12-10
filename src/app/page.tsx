"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AppNav } from "@/components/app-nav";
import { XiaoyiFace } from "@/components/room/xiaoyi-mascot";
import { TEMPLATE_OPTIONS, templateLabel, type IssueListItem } from "@/lib/app-options";
import type { IssueStage } from "@/lib/stage-machine";
import { BUILDING_OPTIONS, scopeLabel } from "@/lib/grid";
import { CASE_TEMPLATES } from "@/lib/case-templates";
import { OnboardingTour } from "@/components/onboarding-tour";
import { XiaoyiAssistant } from "@/components/xiaoyi-assistant";
import { IssueListSkeleton } from "@/components/ui/skeleton";
import type { ConflictItem } from "@/lib/issue-conflict";

const STAGE_LABEL: Record<IssueStage, string> = {
  DRAFT: "草稿",
  FRAMING: "议题塑形",
  POSITIONING: "立场表达",
  HYBRIDIZING: "方案杂交",
  CONSOLIDATING: "共识固化",
  PAUSED: "已暂停",
  PAUSED_REPORT: "阶段报告",
  CLOSED: "已结案",
};

const STAGE_STYLE: Record<IssueStage, string> = {
  DRAFT: "bg-slate-100 text-slate-700",
  FRAMING: "bg-amber-100 text-amber-800",
  POSITIONING: "bg-teal-100 text-teal-800",
  HYBRIDIZING: "bg-orange-100 text-orange-800",
  CONSOLIDATING: "bg-indigo-100 text-indigo-800",
  PAUSED: "bg-orange-100 text-orange-800",
  PAUSED_REPORT: "bg-rose-100 text-rose-800",
  CLOSED: "bg-slate-200 text-slate-700",
};

/** 一眼看懂进度：不用点进议题就知道它在哪个状态 */
const PROGRESS_STATUS: Record<string, { label: string; dot: string }> = {
  DRAFT: { label: "待发起", dot: "bg-stone-400" },
  FRAMING: { label: "梳理分歧", dot: "bg-amber-500" },
  POSITIONING: { label: "待表决", dot: "bg-orange-500" },
  HYBRIDIZING: { label: "正在激辩", dot: "bg-rose-500" },
  CONSOLIDATING: { label: "待执行", dot: "bg-teal-600" },
  PAUSED: { label: "已休会", dot: "bg-slate-400" },
  PAUSED_REPORT: { label: "已休会", dot: "bg-slate-400" },
  CLOSED: { label: "已结案", dot: "bg-stone-500" },
};

const TEMPLATE_ICON: Record<string, string> = {
  resource_allocation: "位",
  behavior_norms: "约",
  public_repair: "修",
  public_funds: "资",
  quick_poll: "票",
  elevator: "梯",
  parking: "车",
};

function progressOf(issue: IssueListItem) {
  if (issue.template_type === "quick_poll") {
    return issue.current_stage === "CLOSED"
      ? { label: "已结案", dot: "bg-stone-500" }
      : { label: "表决中", dot: "bg-teal-500" };
  }
  return PROGRESS_STATUS[issue.current_stage] ?? PROGRESS_STATUS.DRAFT;
}

function stageLabelOf(issue: IssueListItem): string {
  if (issue.template_type === "quick_poll")
    return issue.current_stage === "CLOSED" ? "已结案" : "极简表决";
  return STAGE_LABEL[issue.current_stage];
}

function stageStyleOf(issue: IssueListItem): string {
  if (issue.template_type === "quick_poll")
    return issue.current_stage === "CLOSED" ? "bg-stone-100 text-stone-600" : "bg-teal-100 text-teal-700";
  return STAGE_STYLE[issue.current_stage];
}

export default function HomePage() {
  const router = useRouter();
  const [issues, setIssues] = useState<IssueListItem[]>([]);
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [template, setTemplate] = useState<string>("resource_allocation");
  const [description, setDescription] = useState("");
  const [threshold, setThreshold] = useState(70);
  const [loading, setLoading] = useState(true);
  const [needsLogin, setNeedsLogin] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [pollQuestion, setPollQuestion] = useState("");
  const [pollOptions, setPollOptions] = useState<string[]>(["", ""]);
  const [pollMulti, setPollMulti] = useState(false);
  const [budget, setBudget] = useState("");
  const [scope, setScope] = useState<"community" | "building">("community");
  const [buildings, setBuildings] = useState<string[]>([]);
  const [tourOpen, setTourOpen] = useState(false);
  const [templateBusy, setTemplateBusy] = useState<string | null>(null);
  const [templateNotice, setTemplateNotice] = useState<string | null>(null);
  const [locationShort, setLocationShort] = useState<string | null>(null);
  const [locationFull, setLocationFull] = useState<string | null>(null);
  // 第三十二阶段：创建议题前的资源冲突预检（与本社区在议议题是否争预算/场地）
  const [conflicts, setConflicts] = useState<ConflictItem[]>([]);
  const [poolWarning, setPoolWarning] = useState<string | null>(null);
  const [conflictLoading, setConflictLoading] = useState(false);
  const [conflictAcknowledged, setConflictAcknowledged] = useState(false);
  const hasConflict = conflicts.length > 0 || Boolean(poolWarning);
  // 雷区预警：创建议题前，比对本社区历史结案议题（同一话题吵过架 / 没谈拢）
  const [memoryHints, setMemoryHints] = useState<
    Array<{ issue_id: string; title: string; month_label: string; blocked_point: string; url: string }>
  >([]);

  // 用户修改标题/描述/预算后，旧的冲突结论失效，需要重新预检
  useEffect(() => {
    setConflicts([]);
    setPoolWarning(null);
    setConflictAcknowledged(false);
  }, [title, description, budget]);

  // 雷区预警（创建议题前）：输入标题/描述后延迟比对历史结案议题，只提示、不拦截
  useEffect(() => {
    if (!open) {
      setMemoryHints([]);
      return;
    }
    const handle = setTimeout(() => {
      const q = `${title} ${description}`.trim();
      if (q.length < 2) {
        setMemoryHints([]);
        return;
      }
      const params = new URLSearchParams({ title: title.trim(), description: description.trim() });
      void fetch(`/api/issues/memory?${params.toString()}`, { cache: "no-store" })
        .then(async (response) =>
          response.ok
            ? ((await response.json()) as { memories?: typeof memoryHints })
            : null
        )
        .then((payload) => {
          setMemoryHints(payload?.memories ?? []);
        })
        .catch(() => undefined);
    }, 500);
    return () => clearTimeout(handle);
  }, [open, title, description]);

  const isPoll = template === "quick_poll";
  const validPollOptions = pollOptions.map((o) => o.trim()).filter(Boolean);

  useEffect(() => {
    let active = true;
    void fetch("/api/issues")
      .then(async (response) => {
        if (response.status === 401) {
          if (active) setNeedsLogin(true);
          return;
        }
        const payload = (await response.json()) as {
          issues?: IssueListItem[];
          error?: string;
          community_id?: string;
          community_name?: string;
          user_building?: string;
          location_short?: string;
          location_full?: string;
        };
        if (!response.ok) throw new Error(payload.error ?? "议题加载失败");
        if (active) {
          setIssues((payload.issues ?? []).filter((issue) => !issue.archived));
          if (payload.community_id) {
            // 地址由服务端统一拼接（居民手填 > 社区配置 > 默认名），前端不再用假网格树计算
            setLocationShort(payload.location_short ?? payload.community_name ?? null);
            setLocationFull(payload.location_full ?? payload.community_name ?? null);
          }
        }
      })
      .catch((reason: unknown) => {
        if (active) setError(reason instanceof Error ? reason.message : "议题加载失败");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  // 全新社区保持安静：不自动弹导览、不注入演示议题，由用户主动发起第一次议事。

  const featuredIssue = issues.find((issue) => issue.template_type === "elevator");
  const demoHref = featuredIssue
    ? `/issue/${featuredIssue.id}/room`
    : needsLogin
      ? "/login"
      : "/#issues";

  async function runConflictCheck(): Promise<boolean> {
    setConflictLoading(true);
    try {
      const params = new URLSearchParams({ title: title.trim(), description: description.trim() });
      if (budget.trim()) params.set("budget", budget.trim());
      const response = await fetch(`/api/issues/check-conflict?${params.toString()}`, {
        cache: "no-store",
      });
      if (!response.ok) return false;
      const payload = (await response.json()) as { conflicts?: ConflictItem[]; pool_warning?: string | null };
      const found = payload.conflicts ?? [];
      const warning = payload.pool_warning ?? null;
      setConflicts(found);
      setPoolWarning(warning);
      setConflictAcknowledged(false);
      return found.length > 0 || Boolean(warning);
    } catch {
      return false;
    } finally {
      setConflictLoading(false);
    }
  }

  const proceedWithConflict = () => {
    setConflictAcknowledged(true);
    void submit({ preventDefault() {} } as unknown as FormEvent);
  };

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!title.trim() || busy) return;
    if (isPoll && validPollOptions.length < 2) return;
    setError(null);
    // 资源冲突预检：若与本社区在议议题争预算/场地，先停下让用户确认，不替用户决定
    if (!conflictAcknowledged) {
      const hasIssue = await runConflictCheck();
      if (hasIssue) return;
    }
    setBusy(true);
    try {
      const payloadBody: Record<string, unknown> = {
        title,
        template_type: template,
        description,
        consensus_threshold: threshold / 100,
        scope,
        buildings: scope === "building" ? buildings : [],
      };
      if (isPoll) {
        payloadBody.poll = {
          question: pollQuestion.trim() || title,
          options: validPollOptions,
          multi: pollMulti,
        };
      } else {
        const budgetValue = Number(budget);
        if (Number.isFinite(budgetValue) && budgetValue > 0) payloadBody.budget = Math.round(budgetValue);
      }
      const response = await fetch("/api/issues", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payloadBody),
      });
      if (response.status === 401) {
        router.push("/login");
        return;
      }
      const payload = (await response.json()) as { issue?: { id: string }; error?: string };
      if (!response.ok || !payload.issue) throw new Error(payload.error ?? "议题创建失败");
      setOpen(false);
      setTitle("");
      setDescription("");
      setPollQuestion("");
      setPollOptions(["", ""]);
      setPollMulti(false);
      setBudget("");
      setScope("community");
      setBuildings([]);
      router.push(`/issue/${payload.issue.id}/room`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "议题创建失败");
    } finally {
      setBusy(false);
    }
  }

  async function copyCaseTemplate(templateId: string) {
    const template = CASE_TEMPLATES.find((item) => item.id === templateId);
    if (!template || templateBusy) return;
    const confirmed = window.confirm(
      `将按「${template.title}」预设创建议题。\n\n会带入：议题说明、共识阈值 ${Math.round(
        template.consensus_threshold * 100
      )}%${template.budget ? `、预算上限 ${template.budget.toLocaleString("zh-CN")} 元` : ""}、${
        template.metrics.length
      } 个量化指标默认值。\n\n不会带入任何立场卡、投票结果或共识结论；创建后仍由相关方自行表达和确认。`
    );
    if (!confirmed) return;
    setTemplateBusy(template.id);
    setTemplateNotice(null);
    try {
      const response = await fetch("/api/issues", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          case_template_id: template.id,
          title: template.title,
          description: template.description,
          template_type: template.template_type,
          consensus_threshold: template.consensus_threshold,
          scope: template.scope,
          buildings: template.buildings ?? [],
          ...(template.budget ? { budget: template.budget } : {}),
        }),
      });
      if (response.status === 401) {
        router.push("/login");
        return;
      }
      const payload = (await response.json()) as { issue?: { id: string }; message?: string; error?: string };
      if (!response.ok || !payload.issue) throw new Error(payload.message ?? payload.error ?? "模板议题创建失败");
      router.push(`/issue/${payload.issue.id}/room`);
    } catch (reason) {
      setTemplateNotice(reason instanceof Error ? reason.message : "模板议题创建失败");
      setTemplateBusy(null);
    }
  }

  return (
    <>
      <AppNav />
      <main className="mx-auto max-w-5xl px-4 pb-16 pt-8">
        <section className="overflow-hidden rounded-3xl border border-orange-100 bg-gradient-to-br from-[#fff7ed] via-[#fffbf5] to-[#e7f3ef] p-6 shadow-sm sm:p-10">
          {locationShort && (
            <div
              data-testid="home-location-bar"
              className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-orange-100 bg-white/70 px-4 py-2.5"
            >
              <div className="min-w-0">
                <p className="flex items-center gap-1.5 text-sm font-medium text-stone-800">
                  <span aria-hidden>📍</span>
                  <span className="truncate" title={locationFull ?? undefined}>
                    {locationShort}
                  </span>
                </p>
                {locationFull && locationFull !== locationShort && (
                  <p className="truncate text-[11px] text-stone-500">{locationFull}</p>
                )}
              </div>
              <button
                type="button"
                data-testid="home-location-switch"
                onClick={() => window.dispatchEvent(new CustomEvent("yijian:open-location"))}
                className="shrink-0 rounded-full border border-orange-200 bg-white px-3 py-1 text-xs text-orange-700 transition hover:border-orange-400"
              >
                切换
              </button>
            </div>
          )}
          <span className="inline-flex items-center gap-2 rounded-full border border-teal-200 bg-teal-50 px-3 py-1 text-xs text-teal-800">
            云端实时同步 · 安全、透明、可追溯
          </span>
          <h1 className="mt-5 text-3xl font-semibold tracking-tight sm:text-4xl">
            把“吵了半天没结果”，
            <br className="hidden sm:block" />
            变成有阶段的议事过程。
          </h1>
          <p className="mt-3 max-w-2xl text-sm leading-6 text-black/60">
            议见用 AI 拆分歧、查依据、组方案，但不替任何人投票，也不宣布谁对谁错。
            所有阶段、立场和共识都必须留下记录。
          </p>
          <div className="mt-6 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => setOpen(true)}
              className="rounded-full bg-orange-600 px-5 py-2.5 text-sm font-medium text-white shadow-sm transition hover:bg-orange-700"
            >
              {!loading && issues.length === 0 ? "发起第一次业主大会" : "发起新议题"}
            </button>
            <Link
              href={demoHref}
              className="rounded-full border border-orange-200 bg-white px-5 py-2.5 text-sm font-medium text-stone-700 transition hover:border-orange-400 hover:text-orange-700"
            >
              {featuredIssue ? "继续上次议题" : needsLogin ? "登录后查看我的议题" : "查看我的议题"}
            </Link>
          </div>
          <dl className="mt-8 grid gap-3 sm:grid-cols-3">
            <div className="rounded-2xl border border-orange-100 bg-white/80 p-4 shadow-sm">
              <dt className="text-xs text-black/50">进行中议题</dt>
              <dd className="mt-1 text-2xl font-semibold">{issues.length}</dd>
            </div>
            <div className="rounded-2xl border border-orange-100 bg-white/80 p-4 shadow-sm">
              <dt className="text-xs text-black/50">方案杂交中议题</dt>
              <dd className="mt-1 text-2xl font-semibold">
                {issues.filter((issue) => issue.current_stage === "HYBRIDIZING").length}
              </dd>
            </div>
            <div className="rounded-2xl border border-orange-100 bg-white/80 p-4 shadow-sm">
              <dt className="text-xs text-black/50">立场表达中议题</dt>
              <dd className="mt-1 text-2xl font-semibold">
                {issues.filter((issue) => issue.current_stage === "POSITIONING").length}
              </dd>
            </div>
          </dl>
        </section>

        <section className="mt-6 rounded-3xl border border-teal-100 bg-white/85 p-6 shadow-sm sm:p-8">
          <div className="flex flex-wrap items-start justify-between gap-5">
            <div className="max-w-2xl">
              <span className="inline-flex items-center gap-2 rounded-full border border-teal-200 bg-teal-50 px-3 py-1 text-[11px] text-teal-800">
                致社区工作者
              </span>
              <h2 className="mt-3 text-lg font-semibold leading-snug sm:text-xl">
                为社区工作者提供安全、透明、可追溯的议事协同工具
              </h2>
              <p className="mt-2 text-sm leading-6 text-black/60">
                加装电梯、停车位、噪音与公共空间，往往是“人多、意见散、难留痕”。议见把每一次分歧拆成有阶段的流程，
                自动留存谁在什么阶段说了什么、哪些意见未被采纳及理由，帮助居委会把事办成、也办得让人放心。
              </p>
            </div>
            <ul className="grid gap-2.5 text-xs leading-5 text-black/60">
              <li>✓ 全流程留痕，阶段、立场、审批可回溯</li>
              <li>✓ 少数意见强制记录，不可删除或弱化</li>
              <li>✓ AI 只辅助整理与查依据，不替居民表决</li>
              <li>✓ 一键生成议事纪要，支持打印张贴</li>
            </ul>
          </div>
        </section>

        <section
          id="case-templates"
          data-testid="case-template-library"
          className="mt-6 scroll-mt-28 rounded-3xl border border-amber-200/80 bg-[#fffaf0] p-6 shadow-sm sm:p-8"
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="max-w-2xl">
              <span className="inline-flex items-center gap-2 rounded-full border border-amber-300 bg-white/80 px-3 py-1 text-[11px] text-amber-900">
                社区案例模板库 · 拿来即用
              </span>
              <h2 className="mt-3 text-lg font-semibold leading-snug sm:text-xl">
                3 份写好的议事底稿，一键复制成自己的议题
              </h2>
              <p className="mt-2 text-sm leading-6 text-black/60">
                加装电梯测算表、文明养宠公约草案、停车位改造预算分配，都已经把关键指标和滑块默认值预设好。
                模板只带入议事结构，不带入任何立场卡、投票结果或共识结论。
              </p>
            </div>
            <span className="rounded-full bg-amber-100 px-3 py-1 text-[11px] text-amber-900">
              可再修改 · 不自动对外发布
            </span>
          </div>

          {templateNotice && (
            <p className="mt-3 rounded-xl border border-rose-200 bg-rose-50 p-2 text-xs text-rose-800">{templateNotice}</p>
          )}

          <div className="mt-4 grid gap-3 lg:grid-cols-3">
            {CASE_TEMPLATES.map((template) => (
              <article
                key={template.id}
                data-testid={`case-template-${template.id}`}
                className="flex flex-col rounded-2xl border border-amber-200/80 bg-white/90 p-4 shadow-sm"
              >
                <div className="flex items-start gap-3">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-base text-amber-800">
                    {TEMPLATE_ICON[template.template_type] ?? "案"}
                  </span>
                  <div className="min-w-0">
                    <h3 className="text-sm font-medium leading-6 text-stone-900">{template.title}</h3>
                    <p className="mt-1 text-[11px] leading-5 text-stone-500">{template.subtitle}</p>
                  </div>
                </div>

                <div className="mt-3 flex flex-wrap gap-1.5">
                  {template.tags.map((tag) => (
                    <span key={tag} className="rounded-full bg-amber-50 px-2 py-0.5 text-[10px] text-amber-800">
                      {tag}
                    </span>
                  ))}
                </div>

                <ul className="mt-3 space-y-1 text-[11px] leading-5 text-stone-600">
                  {template.highlights.map((item) => (
                    <li key={item}>· {item}</li>
                  ))}
                </ul>

                <div className="mt-3 rounded-xl bg-stone-50 p-2.5 text-[10px] leading-5 text-stone-500">
                  <p className="font-medium text-stone-700">预设 {template.metrics.length} 个量化指标</p>
                  {template.metrics.slice(0, 2).map((metric) => (
                    <p key={metric.id}>
                      {metric.label}：{metric.default_value.toLocaleString("zh-CN")}
                      {metric.unit === "%" ? "%" : metric.unit}
                      （可滑动）
                    </p>
                  ))}
                  <p>
                    共识阈值 {Math.round(template.consensus_threshold * 100)}%
                    {template.budget ? ` · 预算上限 ${template.budget.toLocaleString("zh-CN")} 元` : ""}
                  </p>
                </div>

                <button
                  type="button"
                  data-testid={`copy-case-template-${template.id}`}
                  onClick={() => void copyCaseTemplate(template.id)}
                  disabled={Boolean(templateBusy)}
                  className="mt-3 min-h-11 rounded-xl bg-amber-800 px-4 py-2 text-xs font-medium text-white transition hover:bg-amber-900 disabled:opacity-50"
                >
                  {templateBusy === template.id ? "正在复制模板…" : "一键复制并创建"}
                </button>
              </article>
            ))}
          </div>
        </section>

        <section id="issues" className="mt-10 scroll-mt-28">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div>
              <h2 className="text-lg font-semibold">当前议题</h2>
              <p className="mt-1 text-xs text-black/50">点击任意议题进入议见厅，查看分歧地图与方案包。</p>
            </div>
            <button
              type="button"
              onClick={() => setOpen(true)}
              className="rounded-full border border-orange-200 bg-white px-4 py-1.5 text-xs hover:border-orange-400"
            >
              {!loading && issues.length === 0 ? "+ 发起第一次业主大会" : "+ 发起议题"}
            </button>
          </div>

          {loading && <IssueListSkeleton />}
          {error && <p className="mt-4 rounded-lg bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}
          {needsLogin && (
            <div className="mt-4 rounded-2xl border border-teal-200 bg-teal-50 p-5 text-sm text-teal-900">
              <p>登录后即可看到你加入的议题与议事进度。</p>
              <Link href="/login" className="mt-3 inline-flex rounded-xl bg-teal-700 px-4 py-2 text-white">
                去登录 / 快速注册
              </Link>
            </div>
          )}
          {!loading && !needsLogin && issues.length === 0 && (
            <div
              data-testid="empty-issues"
              className="mt-4 rounded-2xl border border-dashed border-orange-200 bg-white/70 p-6 text-center"
            >
              <div className="mx-auto w-fit">
                <XiaoyiFace size={56} />
              </div>
              <h3 className="mt-3 text-base font-medium text-stone-800">这是一个全新的社区</h3>
              <p className="mt-2 text-sm leading-6 text-stone-600">
                这里还没有任何议题。点击右上角“发起第一次业主大会”，写下第一件需要大家一起商量的事。
              </p>
              <button
                type="button"
                data-testid="start-first-meeting"
                onClick={() => setOpen(true)}
                className="mt-4 rounded-xl bg-orange-600 px-5 py-2.5 text-sm font-medium text-white"
              >
                发起第一次业主大会
              </button>
            </div>
          )}

          <ul className="mt-4 grid gap-3">
            {issues.map((issue) => (
              <li key={issue.id}>
                <Link
                  href={`/issue/${issue.id}/room`}
                  className="group flex flex-wrap items-center gap-4 rounded-2xl border border-orange-100 bg-white/90 p-4 shadow-sm transition hover:-translate-y-0.5 hover:border-orange-300 hover:shadow-md"
                >
                  <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-orange-50 text-lg text-orange-700">
                    {TEMPLATE_ICON[issue.template_type] ?? "议"}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-medium">{issue.title}</span>
                      <span className="inline-flex items-center gap-1 rounded-full bg-white px-2 py-0.5 text-[11px] text-stone-600 ring-1 ring-black/5">
                        <span className={`h-1.5 w-1.5 rounded-full ${progressOf(issue).dot}`} />
                        {progressOf(issue).label}
                      </span>
                      <span className={`rounded-full px-2 py-0.5 text-[11px] ${stageStyleOf(issue)}`}>
                        {stageLabelOf(issue)}
                      </span>
                      <span className="rounded-full bg-orange-50 px-2 py-0.5 text-[11px] text-stone-500">
                        {templateLabel(issue.template_type)}
                      </span>
                      {issue.scope === "building" && (
                        <span
                          data-testid="issue-scope-badge"
                          className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] text-amber-800"
                        >
                          {scopeLabel("building", issue.buildings ?? [])}
                        </span>
                      )}
                    </span>
                    <span className="mt-1 block truncate text-xs text-black/50">{issue.description}</span>
                  </span>
                  <span className="text-right text-xs text-black/45">
                    <span className="block">{issue.member_count} 位相关方</span>
                    <span className="block">{issue.pending_action}</span>
                  </span>
                  <span className="text-sm text-orange-300 transition group-hover:translate-x-1 group-hover:text-orange-600">→</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>

        <section className="mt-10 grid gap-3 sm:grid-cols-3">
          <Link href="/kb" className="rounded-2xl border border-orange-100 bg-white/90 p-5 shadow-sm transition hover:border-orange-300 hover:shadow-md">
            <h3 className="text-sm font-medium">议见智库</h3>
            <p className="mt-1 text-xs leading-5 text-black/50">规范 / 案例 / 程序三层检索，每条都带来源锚点。</p>
            <p className="mt-3 text-xs text-orange-700/70">进入智库 →</p>
          </Link>
          <Link href="/me" className="rounded-2xl border border-orange-100 bg-white/90 p-5 shadow-sm transition hover:border-orange-300 hover:shadow-md">
            <h3 className="text-sm font-medium">我的议见分身</h3>
            <p className="mt-1 text-xs leading-5 text-black/50">价值偏好、关注领域与表达风格，由你自己设置。</p>
            <p className="mt-3 text-xs text-orange-700/70">进入我的 →</p>
          </Link>
          <Link
            href="/console/admin"
            className="rounded-2xl border border-orange-100 bg-white/90 p-5 shadow-sm transition hover:border-orange-300 hover:shadow-md"
          >
            <h3 className="text-sm font-medium">议见治理台</h3>
            <p className="mt-1 text-xs leading-5 text-black/50">议题池与知识库审核队列。</p>
            <p className="mt-3 text-xs text-orange-700/70">进入治理台 →</p>
          </Link>
        </section>

        <p className="mt-10 text-center text-xs text-black/35">
          创建议题、消息、立场卡和方案包均写入 Supabase 云端数据库，Realtime 实时同步。
        </p>
      </main>

      <XiaoyiAssistant context="home" />

      {open && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-sm"
          onClick={() => setOpen(false)}
        >
          <form
            onSubmit={submit}
            onClick={(event) => event.stopPropagation()}
            className="max-h-[88dvh] w-full max-w-lg overflow-y-auto rounded-3xl border border-orange-100 bg-[#fffbf5] p-6 shadow-xl"
          >
            <div className="flex items-start justify-between">
              <div>
                <h2 className="text-lg font-semibold">发起新议题</h2>
                <p className="mt-1 text-xs text-black/50">
                  选择场景后，AI 会按该场景给出不同的分歧结构与议事规则。
                </p>
              </div>
              <button type="button" onClick={() => setOpen(false)} className="text-sm text-black/40 hover:text-black">
                关闭
              </button>
            </div>

            <label className="mt-4 block text-xs text-black/55">
              议题标题
              <input
                autoFocus
                required
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                placeholder="例如：5号楼加装电梯"
                className="mt-1 w-full rounded-lg border border-orange-100 px-3 py-2 text-sm outline-none focus:border-orange-400"
              />
            </label>

            <label className="mt-3 block text-xs text-black/55">
              议题模板
              <select
                value={template}
                onChange={(event) => {
                  const next = event.target.value;
                  setTemplate(next);
                  setThreshold(next === "quick_poll" ? 50 : 70);
                }}
                className="mt-1 w-full rounded-lg border border-orange-100 bg-white px-3 py-2 text-sm outline-none focus:border-orange-400"
              >
                {TEMPLATE_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>

            <label className="mt-3 block text-xs text-black/55">
              议事范围
              <select
                data-testid="scope-select"
                value={scope}
                onChange={(event) => {
                  const next = event.target.value === "building" ? "building" : "community";
                  setScope(next);
                  if (next === "community") setBuildings([]);
                }}
                className="mt-1 w-full rounded-lg border border-orange-100 bg-white px-3 py-2 text-sm outline-none focus:border-orange-400"
              >
                <option value="community">全小区可见</option>
                <option value="building">指定楼栋 / 单元可见</option>
              </select>
            </label>

            {scope === "building" && (
              <div className="mt-2 rounded-xl border border-amber-200 bg-amber-50/60 p-3">
                <p className="text-xs font-medium text-amber-900">只推送给以下楼栋的居民（可多选）</p>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {BUILDING_OPTIONS.map((building) => {
                    const active = buildings.includes(building);
                    return (
                      <button
                        key={building}
                        type="button"
                        data-testid="building-chip"
                        onClick={() =>
                          setBuildings((previous) =>
                            previous.includes(building)
                              ? previous.filter((item) => item !== building)
                              : [...previous, building]
                          )
                        }
                        className={
                          active
                            ? "rounded-full bg-amber-700 px-3 py-1 text-[11px] text-white"
                            : "rounded-full border border-amber-300 bg-white px-3 py-1 text-[11px] text-amber-900"
                        }
                      >
                        {building}
                      </button>
                    );
                  })}
                </div>
                <p className="mt-1.5 text-[11px] leading-4 text-amber-800/70">
                  居民需先在“我的”里绑定所属楼栋，否则看不到该议题；AI 查依据时也会自动过滤其他楼栋的数据。
                </p>
              </div>
            )}

            <label className="mt-3 block text-xs text-black/55">
              共识阈值
              <select
                value={threshold}
                onChange={(event) => setThreshold(Number(event.target.value))}
                className="mt-1 w-full rounded-lg border border-orange-100 bg-white px-3 py-2 text-sm outline-none focus:border-orange-400"
              >
                {[50, 60, 70, 75, 80, 85, 90, 100].map((value) => (
                  <option key={value} value={value}>
                    {value}%{value === (isPoll ? 50 : 70) ? "（默认）" : ""}
                  </option>
                ))}
              </select>
              <span className="mt-1 block text-[11px] leading-4 text-black/40">
                {isPoll
                  ? "得票最高的选项达到该比例，即视为达成共识并结案。"
                  : "相关方中“可接受或可进一步讨论”的比例达到该值、且无人表示绝对不可接受，才进入共识固化。"}
              </span>
            </label>

            {!isPoll && (
              <label className="mt-3 block text-xs text-black/55">
                预算上限（元，可选）
                <input
                  type="number"
                  min={0}
                  step={100}
                  value={budget}
                  onChange={(event) => setBudget(event.target.value)}
                  placeholder="例如：50000（公共维修、空间改造类议题建议填写）"
                  className="mt-1 w-full rounded-lg border border-orange-100 px-3 py-2 text-sm outline-none focus:border-orange-400"
                />
                <span className="mt-1 block text-[11px] leading-4 text-black/40">
                  用于在方案包里估算成本。方案超出上限时，居民会看到醒目的红色提醒，提条件时就会考虑钱的问题。
                </span>
              </label>
            )}

            {isPoll ? (
              <div className="mt-3 space-y-3 rounded-xl border border-teal-100 bg-teal-50/50 p-3">
                <p className="text-xs text-teal-800">
                  极简表决不走复杂阶段：发起后成员直接投票，全部投完或主持人结束即结案。
                </p>
                <label className="block text-xs text-black/55">
                  表决问题（留空则使用议题标题）
                  <input
                    value={pollQuestion}
                    onChange={(event) => setPollQuestion(event.target.value)}
                    placeholder="例如：下周三停水检修，大家选上午还是下午？"
                    className="mt-1 w-full rounded-lg border border-orange-100 bg-white px-3 py-2 text-sm outline-none focus:border-orange-400"
                  />
                </label>
                <div>
                  <p className="text-xs text-black/55">选项（至少 2 项，最多 6 项）</p>
                  {pollOptions.map((opt, index) => (
                    <div key={index} className="mt-1.5 flex gap-2">
                      <input
                        value={opt}
                        onChange={(event) => {
                          const next = [...pollOptions];
                          next[index] = event.target.value;
                          setPollOptions(next);
                        }}
                        placeholder={`选项 ${index + 1}`}
                        className="flex-1 rounded-lg border border-orange-100 bg-white px-3 py-2 text-sm outline-none focus:border-orange-400"
                      />
                      {pollOptions.length > 2 && (
                        <button
                          type="button"
                          onClick={() => setPollOptions(pollOptions.filter((_, i) => i !== index))}
                          className="rounded-lg border border-stone-200 bg-white px-3 text-sm text-stone-500 hover:text-red-600"
                        >
                          删除
                        </button>
                      )}
                    </div>
                  ))}
                  {pollOptions.length < 6 && (
                    <button
                      type="button"
                      onClick={() => setPollOptions([...pollOptions, ""])}
                      className="mt-1.5 text-xs text-teal-700 hover:underline"
                    >
                      + 添加选项
                    </button>
                  )}
                </div>
                <label className="flex items-center gap-2 text-xs text-black/65">
                  <input
                    type="checkbox"
                    checked={pollMulti}
                    onChange={(event) => setPollMulti(event.target.checked)}
                    className="h-4 w-4 rounded border-stone-300"
                  />
                  允许多选
                </label>
              </div>
            ) : (
              <label className="mt-3 block text-xs text-black/55">
                简要描述（可选）
                <textarea
                  value={description}
                  onChange={(event) => setDescription(event.target.value)}
                  rows={3}
                  placeholder="一句话说明争议点，例如：地面车位固定还是轮换，老住户和新车主怎么分。"
                  className="mt-1 w-full rounded-lg border border-orange-100 px-3 py-2 text-sm outline-none focus:border-orange-400"
                />
              </label>
            )}

            {(hasConflict || conflictLoading) && (
              <div className="mt-5 rounded-2xl border border-amber-200 bg-amber-50 p-3 text-sm" data-testid="conflict-banner">
                <div className="flex items-center gap-1.5 font-medium text-amber-800">
                  <span aria-hidden>⚠️</span>
                  {conflictLoading ? "正在比对本社区在议议题…" : "检测到可能的资源冲突，请确认"}
                </div>
                {!conflictLoading && poolWarning && (
                  <p className="mt-2 text-xs leading-relaxed text-amber-900">{poolWarning}</p>
                )}
                {!conflictLoading && conflicts.length > 0 && (
                  <ul className="mt-2 space-y-2 text-stone-700">
                    {conflicts.map((conflict) => (
                      <li key={conflict.issue_id} className="rounded-xl bg-white/70 p-2">
                        <p className="font-medium text-stone-800">本小区正在讨论【{conflict.title}】</p>
                        {conflict.reasons.map((reason, index) => (
                          <p key={index} className="mt-0.5 text-xs text-stone-600">
                            · {reason}
                          </p>
                        ))}
                      </li>
                    ))}
                  </ul>
                )}
                {!conflictLoading && hasConflict && (
                  <div className="mt-3 flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setConflicts([]);
                        setPoolWarning(null);
                      }}
                      className="yj-press text-xs text-stone-500"
                    >
                      我再看看
                    </button>
                    <button
                      type="button"
                      onClick={proceedWithConflict}
                      className="yj-press rounded-lg bg-amber-600 px-3 py-1.5 text-xs text-white"
                    >
                      已知晓，仍要创建
                    </button>
                  </div>
                )}
              </div>
            )}

            {memoryHints.length > 0 && (
              <div
                data-testid="memory-hint-banner"
                className="mt-5 rounded-2xl border border-sky-200 bg-sky-50 p-3 text-sm"
              >
                <p className="flex items-center gap-1.5 font-medium text-sky-900">
                  <span aria-hidden>💡</span> 本小区有过类似的历史讨论
                </p>
                {memoryHints.map((hint) => (
                  <p key={hint.issue_id} className="mt-2 text-xs leading-5 text-sky-900/85">
                    {hint.month_label || "此前"}讨论过【{hint.title}】
                    {hint.blocked_point ? `，当时的卡点是「${hint.blocked_point}」` : ""}。
                    <a href={hint.url} target="_blank" rel="noreferrer" className="ml-1 underline underline-offset-2">
                      看上次记录
                    </a>
                  </p>
                ))}
              </div>
            )}

            <div className="mt-5 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="rounded-lg border border-orange-200 px-4 py-2 text-sm"
              >
                取消
              </button>
              <button
                type="submit"
                disabled={!title.trim() || busy || (isPoll && validPollOptions.length < 2)}
                className="rounded-lg bg-orange-600 px-4 py-2 text-sm text-white disabled:opacity-50"
              >
                {busy ? "正在创建…" : isPoll ? "发起投票" : "创建并进入议见厅"}
              </button>
            </div>
          </form>
        </div>
      )}

      <OnboardingTour
        open={tourOpen}
        needsLogin={needsLogin}
        onClose={() => {
          try {
            window.localStorage.setItem("yijian.onboarding.done", "1");
          } catch {
            // 忽略存储失败
          }
          setTourOpen(false);
        }}
        onCreate={() => {
          try {
            window.localStorage.setItem("yijian.onboarding.done", "1");
          } catch {
            // 忽略存储失败
          }
          setTourOpen(false);
          if (needsLogin) {
            router.push("/login");
            return;
          }
          setOpen(true);
          window.setTimeout(() => {
            document.getElementById("issues")?.scrollIntoView({ behavior: "smooth", block: "start" });
          }, 120);
        }}
      />
    </>
  );
}
