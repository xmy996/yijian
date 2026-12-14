"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AppNav } from "@/components/app-nav";
import { XiaoyiFace } from "@/components/room/xiaoyi-mascot";
import { CompanionTextareaGuide } from "@/components/companion-textarea-guide";
import { TEMPLATE_OPTIONS, type IssueListItem } from "@/lib/app-options";
import type { IssueStage } from "@/lib/stage-machine";
import { BUILDING_OPTIONS, scopeLabel } from "@/lib/grid";
import { CASE_TEMPLATES } from "@/lib/case-templates";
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

/** 我需要表态：正在立场表达，或进行中的极简表决 */
function needsStance(issue: IssueListItem): boolean {
  if (issue.archived) return false;
  return (
    issue.current_stage === "POSITIONING" ||
    (issue.template_type === "quick_poll" && issue.current_stage !== "CLOSED")
  );
}

type FilterKey = "all" | "pending" | "closed";

const FILTERS: Array<{ key: FilterKey; label: string }> = [
  { key: "all", label: "全部" },
  { key: "pending", label: "我需要表态的" },
  { key: "closed", label: "已结案" },
];

/** 议题卡片上的支持 / 反对比例 + 讨论热度（发言数 / 附件数） */
function StanceBar({ issue }: { issue: IssueListItem }) {
  const support = issue.stance_support ?? 0;
  const oppose = issue.stance_oppose ?? 0;
  const abstain = issue.stance_abstain ?? 0;
  const total = support + oppose + abstain;
  const messages = issue.message_count ?? 0;
  const attachments = issue.attachment_count ?? 0;
  const supportPct = total > 0 ? Math.round((support / total) * 100) : 0;
  const opposePct = total > 0 ? Math.round((oppose / total) * 100) : 0;

  return (
    <div className="rounded-2xl bg-gray-50/80 px-3 py-2.5">
      {total === 0 ? (
        <div className="flex items-center gap-2">
          <span className="yj-mascot-float shrink-0">
            <XiaoyiFace size={26} />
          </span>
          <p className="text-[11px] leading-5 text-gray-500">还没有人表态，等你先说第一句。</p>
        </div>
      ) : (
        <>
          <div className="flex items-center justify-between text-[11px]">
            <span className="font-medium text-teal-700">支持 {support}</span>
            <span className="text-gray-400">{abstain > 0 ? `弃权 ${abstain}` : ""}</span>
            <span className="font-medium text-rose-600">反对 {oppose}</span>
          </div>
          <div className="mt-1.5 flex h-1.5 overflow-hidden rounded-full bg-gray-100">
            <span className="bg-teal-500" style={{ width: `${supportPct}%` }} />
            <span className="bg-gray-300" style={{ width: `${Math.max(0, 100 - supportPct - opposePct)}%` }} />
            <span className="bg-rose-400" style={{ width: `${opposePct}%` }} />
          </div>
        </>
      )}
      <div className="mt-2 flex items-center gap-3 text-[11px] text-gray-400">
        <span title="发言数">💬 {messages}</span>
        <span title="附件数">📄 {attachments}</span>
        {total > 0 && <span className="ml-auto">共 {total} 人表态</span>}
      </div>
    </div>
  );
}

export default function IssuesPage() {
  const router = useRouter();
  const [issues, setIssues] = useState<IssueListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [needsLogin, setNeedsLogin] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<FilterKey>("all");

  // 发起议题弹窗
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [template, setTemplate] = useState<string>("resource_allocation");
  const [description, setDescription] = useState("");
  const [threshold, setThreshold] = useState(70);
  const [busy, setBusy] = useState(false);
  const [pollQuestion, setPollQuestion] = useState("");
  const [pollOptions, setPollOptions] = useState<string[]>(["", ""]);
  const [pollMulti, setPollMulti] = useState(false);
  const [budget, setBudget] = useState("");
  // 第六十阶段：紧急直通车
  const [emergency, setEmergency] = useState(false);
  const [scope, setScope] = useState<"community" | "building">("community");
  const [buildings, setBuildings] = useState<string[]>([]);
  const [templateBusy, setTemplateBusy] = useState<string | null>(null);
  const [templateNotice, setTemplateNotice] = useState<string | null>(null);
  // 创建议题前的资源冲突预检
  const [conflicts, setConflicts] = useState<ConflictItem[]>([]);
  const [poolWarning, setPoolWarning] = useState<string | null>(null);
  const [conflictLoading, setConflictLoading] = useState(false);
  const [conflictAcknowledged, setConflictAcknowledged] = useState(false);
  const hasConflict = conflicts.length > 0 || Boolean(poolWarning);
  // 雷区预警：比对历史结案议题
  const [memoryHints, setMemoryHints] = useState<
    Array<{ issue_id: string; title: string; month_label: string; blocked_point: string; url: string }>
  >([]);

  const isPoll = template === "quick_poll";
  const validPollOptions = pollOptions.map((o) => o.trim()).filter(Boolean);

  useEffect(() => {
    let active = true;
    void fetch("/api/issues", { cache: "no-store" })
      .then(async (response) => {
        if (response.status === 401) {
          if (active) setNeedsLogin(true);
          return;
        }
        const payload = (await response.json()) as { issues?: IssueListItem[]; error?: string };
        if (!response.ok) throw new Error(payload.error ?? "议题加载失败");
        if (active) setIssues((payload.issues ?? []).filter((issue) => !issue.archived));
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

  // 从首页跳转过来时：new=1 打开发起弹窗，filter=pending 直接切到「我需要表态的」
  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    if (params.get("new") === "1") setOpen(true);
    const incoming = params.get("filter");
    if (incoming === "pending" || incoming === "closed") setFilter(incoming);
  }, []);

  // 全局向导在广场页说“教我发起”时，不跳页直接打开发起弹窗
  useEffect(() => {
    const handler = () => setOpen(true);
    window.addEventListener("yijian:open-create", handler);
    return () => window.removeEventListener("yijian:open-create", handler);
  }, []);

  // 用户修改标题/描述/预算后，旧的冲突结论失效
  useEffect(() => {
    setConflicts([]);
    setPoolWarning(null);
    setConflictAcknowledged(false);
  }, [title, description, budget]);

  // 雷区预警：输入标题/描述后延迟比对历史结案议题，只提示、不拦截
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
          response.ok ? ((await response.json()) as { memories?: typeof memoryHints }) : null
        )
        .then((payload) => setMemoryHints(payload?.memories ?? []))
        .catch(() => undefined);
    }, 500);
    return () => clearTimeout(handle);
  }, [open, title, description]);

  const filtered = useMemo(() => {
    const keyword = query.trim();
    return issues.filter((issue) => {
      if (filter === "pending" && !needsStance(issue)) return false;
      if (filter === "closed" && issue.current_stage !== "CLOSED") return false;
      if (keyword) {
        const haystack = `${issue.title} ${issue.description ?? ""}`;
        if (!haystack.includes(keyword)) return false;
      }
      return true;
    });
  }, [issues, filter, query]);

  const pendingCount = issues.filter(needsStance).length;

  async function runConflictCheck(): Promise<boolean> {
    setConflictLoading(true);
    try {
      const params = new URLSearchParams({ title: title.trim(), description: description.trim() });
      if (budget.trim()) params.set("budget", budget.trim());
      const response = await fetch(`/api/issues/check-conflict?${params.toString()}`, { cache: "no-store" });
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
    // 资源冲突预检：若与本社区在议议题争预算/场地，先停下让用户确认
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
        if (emergency) {
          payloadBody.emergency = true;
          payloadBody.emergency_reason = description;
        }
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
      router.push(`/issue/${payload.issue.id}/room`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "议题创建失败");
    } finally {
      setBusy(false);
    }
  }

  async function copyCaseTemplate(templateId: string) {
    const caseTemplate = CASE_TEMPLATES.find((item) => item.id === templateId);
    if (!caseTemplate || templateBusy) return;
    const confirmed = window.confirm(
      `将按「${caseTemplate.title}」预设创建议题。\n\n会带入：议题说明、共识阈值 ${Math.round(
        caseTemplate.consensus_threshold * 100
      )}%${caseTemplate.budget ? `、预算上限 ${caseTemplate.budget.toLocaleString("zh-CN")} 元` : ""}、${
        caseTemplate.metrics.length
      } 个量化指标默认值。\n\n不会带入任何立场卡、投票结果或共识结论；创建后仍由相关方自行表达和确认。`
    );
    if (!confirmed) return;
    setTemplateBusy(caseTemplate.id);
    setTemplateNotice(null);
    try {
      const response = await fetch("/api/issues", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          case_template_id: caseTemplate.id,
          title: caseTemplate.title,
          description: caseTemplate.description,
          template_type: caseTemplate.template_type,
          consensus_threshold: caseTemplate.consensus_threshold,
          scope: caseTemplate.scope,
          buildings: caseTemplate.buildings ?? [],
          ...(caseTemplate.budget ? { budget: caseTemplate.budget } : {}),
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
      <main className="mx-auto w-full max-w-[1200px] px-4 pb-16 pt-6 sm:px-6 sm:pt-8">
        {/* 顶部控制栏 */}
        <section className="rounded-3xl border border-orange-100 bg-white p-4 shadow-sm sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <h1 className="text-xl font-semibold tracking-tight text-stone-900 sm:text-2xl">议见厅 · 议题广场</h1>
              <p className="mt-1 text-xs leading-5 text-stone-500 sm:text-sm">
                小区里正在议的事都在这儿。挑一个进去说话，也能发起自己的议题。
              </p>
            </div>
            <button
              type="button"
              data-testid="plaza-create-issue"
              onClick={() => setOpen(true)}
              className="yj-press shrink-0 rounded-full bg-[#FF7A45] px-5 py-2.5 text-sm font-medium text-white shadow-sm transition hover:-translate-y-0.5 hover:bg-[#ff8a5c]"
            >
              + 发起新议题
            </button>
          </div>

          <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center">
            <label className="relative flex-1">
              <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" aria-hidden>
                🔍
              </span>
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="搜索议题标题或关键词"
                className="w-full rounded-full border border-stone-200 bg-gray-50 py-2.5 pl-9 pr-4 text-sm outline-none transition focus:border-orange-300 focus:bg-white"
              />
            </label>
            <div className="flex shrink-0 items-center gap-1 rounded-full bg-gray-100 p-1">
              {FILTERS.map((item) => {
                const active = filter === item.key;
                return (
                  <button
                    key={item.key}
                    type="button"
                    data-testid={`plaza-filter-${item.key}`}
                    onClick={() => setFilter(item.key)}
                    className={`rounded-full px-3 py-1.5 text-xs font-medium transition ${
                      active ? "bg-white text-orange-700 shadow-sm" : "text-stone-500 hover:text-stone-700"
                    }`}
                  >
                    {item.label}
                    {item.key === "pending" && pendingCount > 0 ? ` · ${pendingCount}` : ""}
                  </button>
                );
              })}
            </div>
          </div>
        </section>

        {error && <p className="mt-4 rounded-lg bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}

        {needsLogin && (
          <div className="mt-5 rounded-3xl border border-teal-200 bg-teal-50 p-6 text-sm text-teal-900">
            <p>登录后即可看到你加入的议题和小区正在议的事。</p>
            <Link
              href="/login"
              className="mt-3 inline-flex rounded-xl bg-[#0D9488] px-4 py-2 text-white transition hover:-translate-y-0.5 hover:bg-teal-700"
            >
              去登录 / 快速注册
            </Link>
          </div>
        )}

        {/* 议题网格 */}
        {!needsLogin && (
          <section className="mt-5" data-testid="plaza-grid">
            {loading ? (
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
                {[0, 1, 2, 3, 4, 5].map((index) => (
                  <div key={index} className="h-56 animate-pulse rounded-3xl bg-white/70" />
                ))}
              </div>
            ) : filtered.length === 0 ? (
              <div className="rounded-3xl border border-dashed border-orange-200 bg-white/70 p-8 text-center">
                <div className="yj-mascot-float mx-auto w-fit">
                  <XiaoyiFace size={64} />
                </div>
                <h3 className="mt-3 text-base font-medium text-stone-800">
                  {issues.length === 0 ? "今天小区很平静" : "没有匹配的议题"}
                </h3>
                <p className="mt-2 text-sm leading-6 text-stone-600">
                  {issues.length === 0
                    ? "还没有人开口。买菜、遛狗、停车、修灯，任何一件小事都值得先聊起来。"
                    : "换个关键词，或者切换筛选看看其他议题。"}
                </p>
                <button
                  type="button"
                  onClick={() => setOpen(true)}
                  className="mt-4 rounded-xl bg-[#FF7A45] px-5 py-2.5 text-sm font-medium text-white transition hover:-translate-y-0.5 hover:bg-[#ff8a5c]"
                >
                  发起第一个议题
                </button>
              </div>
            ) : (
              <ul className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
                {filtered.map((issue) => (
                  <li key={issue.id} className="h-full">
                    <article
                      data-testid="plaza-issue-card"
                      className="flex h-full flex-col rounded-3xl bg-white p-5 shadow-sm transition hover:-translate-y-0.5 hover:shadow-md"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2.5">
                          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-orange-50 text-base text-orange-700">
                            {TEMPLATE_ICON[issue.template_type] ?? "议"}
                          </span>
                          <span
                            className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] ${stageStyleOf(issue)}`}
                          >
                            <span className={`h-1.5 w-1.5 rounded-full ${progressOf(issue).dot}`} />
                            {progressOf(issue).label}
                          </span>
                        </div>
                        {issue.scope === "building" && (
                          <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] text-amber-800">
                            {scopeLabel("building", issue.buildings ?? [])}
                          </span>
                        )}
                      </div>

                      <Link href={`/issue/${issue.id}/room`} className="mt-3 block">
                        <h2 className="line-clamp-2 text-base font-semibold leading-6 text-stone-800 transition hover:text-orange-700">
                          {issue.title}
                        </h2>
                      </Link>

                      <p className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-gray-400">
                        <span>{stageLabelOf(issue)}</span>
                        <span aria-hidden>·</span>
                        <span>{issue.member_count} 人参与</span>
                        <span aria-hidden>·</span>
                        <span className="truncate">最新动态：{issue.pending_action}</span>
                      </p>

                      <div className="mt-4">
                        <StanceBar issue={issue} />
                      </div>

                      <Link
                        href={`/issue/${issue.id}/room`}
                        className="mt-4 flex min-h-10 items-center justify-center rounded-xl bg-[#0D9488] px-4 py-2 text-sm font-medium text-white transition hover:bg-teal-700"
                      >
                        进入议事 →
                      </Link>
                    </article>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}

        {/* 案例模板 */}
        <section
          id="case-templates"
          data-testid="case-template-library"
          className="mt-8 rounded-3xl bg-white/70 p-5 shadow-sm sm:p-7"
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="max-w-xl">
              <h2 className="text-sm font-semibold leading-snug text-gray-700">或者，从案例模板开始</h2>
              <p className="mt-1 text-[11px] leading-5 text-gray-400">只带议事结构，不带任何立场与结论。</p>
            </div>
            <span className="rounded-full bg-gray-50 px-3 py-1 text-[11px] text-gray-400">可再修改</span>
          </div>

          {templateNotice && (
            <p className="mt-3 rounded-xl border border-rose-200 bg-rose-50 p-2 text-xs text-rose-800">{templateNotice}</p>
          )}

          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {CASE_TEMPLATES.map((caseTemplate) => (
              <article
                key={caseTemplate.id}
                data-testid={`case-template-${caseTemplate.id}`}
                className="flex flex-col rounded-2xl bg-gray-50 p-4"
              >
                <div className="flex items-start gap-3">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white text-base text-gray-400">
                    {TEMPLATE_ICON[caseTemplate.template_type] ?? "案"}
                  </span>
                  <div className="min-w-0">
                    <h3 className="text-sm font-semibold leading-6 text-gray-700">{caseTemplate.title}</h3>
                    <p className="mt-0.5 text-[11px] leading-5 text-gray-400">{caseTemplate.subtitle}</p>
                  </div>
                </div>
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {caseTemplate.tags.slice(0, 3).map((tag) => (
                    <span key={tag} className="rounded-full bg-white px-2 py-0.5 text-[10px] text-gray-400">
                      {tag}
                    </span>
                  ))}
                </div>
                <button
                  type="button"
                  data-testid={`copy-case-template-${caseTemplate.id}`}
                  onClick={() => void copyCaseTemplate(caseTemplate.id)}
                  disabled={Boolean(templateBusy)}
                  className="mt-auto min-h-10 rounded-xl bg-[#FF7A45] px-4 py-2 text-xs font-medium text-white transition hover:-translate-y-0.5 hover:bg-[#ff8a5c] disabled:opacity-50"
                >
                  {templateBusy === caseTemplate.id ? "正在复制…" : "复制并创建"}
                </button>
              </article>
            ))}
          </div>
        </section>
      </main>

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
                <p className="mt-1 text-xs text-black/50">选择场景后，AI 会按该场景给出不同的分歧结构与议事规则。</p>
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
                        onClick={() =>
                          setBuildings((previous) =>
                            previous.includes(building)
                              ? previous.filter((item) => item !== building)
                              : [...previous, building]
                          )
                        }
                        className={
                          active
                            ? "rounded-full bg-[#FF7A45] px-3 py-1 text-[11px] text-white"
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
              <>
                <label className="mt-3 flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50/70 p-3">
                  <input
                    type="checkbox"
                    data-testid="emergency-toggle"
                    checked={emergency}
                    onChange={(event) => setEmergency(event.target.checked)}
                    className="mt-0.5 h-4 w-4 accent-rose-600"
                  />
                  <span>
                    <span className="block text-xs font-medium text-rose-900">🚨 紧急直通车</span>
                    <span className="mt-0.5 block text-[11px] leading-5 text-rose-900/70">
                      爆管、电梯困人、火灾隐患等极端情况：跳过塑形与立场阶段，直接进入紧急决断。
                      业主选择【紧急同意】或【要求复核】，超过 30% 业主同意后自动归档应急预案，可先处置后补流程。
                    </span>
                  </span>
                </label>
                {emergency && (
                  <p className="mt-2 rounded-lg bg-rose-50 px-3 py-2 text-[11px] leading-5 text-rose-900">
                    会向全小区推送高优先级红点通知。请在上方“议题说明”里写清现场情况与风险，系统会把它作为紧急事由留档。
                  </p>
                )}
              </>
            )}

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
                  用于在方案包里估算成本。方案超出上限时，居民会看到醒目的红色提醒。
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
                <CompanionTextareaGuide scene="issue" placement="top" className="mt-1">
                  <textarea
                    value={description}
                    onChange={(event) => setDescription(event.target.value)}
                    rows={3}
                    placeholder="一句话说明争议点，例如：地面车位固定还是轮换，老住户和新车主怎么分。"
                    className="w-full rounded-lg border border-orange-100 px-3 py-2 text-sm outline-none focus:border-orange-400"
                  />
                </CompanionTextareaGuide>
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
                      className="yj-press rounded-lg bg-[#FF7A45] px-3 py-1.5 text-xs text-white"
                    >
                      已知晓，仍要创建
                    </button>
                  </div>
                )}
              </div>
            )}

            {memoryHints.length > 0 && (
              <div data-testid="memory-hint-banner" className="mt-5 rounded-2xl border border-sky-200 bg-sky-50 p-3 text-sm">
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
                className="rounded-lg bg-[#FF7A45] px-4 py-2 text-sm text-white transition hover:bg-[#ff8a5c] disabled:opacity-50"
              >
                {busy ? "正在创建…" : isPoll ? "发起投票" : "创建并进入议见厅"}
              </button>
            </div>
          </form>
        </div>
      )}
    </>
  );
}
