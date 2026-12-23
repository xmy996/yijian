"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSpeech } from "@/lib/use-speech";
import { BUILDING_LABELS, pickDutyCards, type BuildingStatus } from "@/lib/dashboard-visual";
import { buildDutyInsight } from "@/lib/dashboard-insight";
import { XiaoyiFace } from "@/components/room/xiaoyi-mascot";
import type { ActionCard, AgentId } from "@/lib/agent-router";
import { sourceLabel } from "@/lib/agent-source";

interface BuildingEntry {
  label: string;
  status: BuildingStatus;
  hours_silent: number | null;
  top_issue: { id: string; title: string; stage?: string; hours_silent?: number } | null;
}

interface DashboardPayload {
  community_name: string;
  scope_label?: string;
  generated_at: string;
  empty?: boolean;
  stats: {
    total_issues?: number;
    active_issues: number;
    closed_total?: number;
    closed_with_consensus?: number;
    total_messages?: number;
    month_messages: number;
    today_messages?: number;
    month_closed?: number;
    month_consensus?: number;
    consensus_rate: number | null;
    silent_issues: number;
  };
  hot_issues?: Array<{ id: string; title: string; stage?: string; building?: string; heat?: number }>;
  buildings: BuildingEntry[];
  alerts: Array<{
    id: string;
    issue_id?: string;
    level: "danger" | "warn";
    building?: string;
    title: string;
    hours_silent: number;
    text: string;
  }>;
  latest_events: Array<{ id: string; issue_title: string; body: string; at: string; building?: string }>;
  heroes: Array<{
    id: string;
    name: string;
    role_label?: string;
    deed?: string;
    stat_value?: number;
    stat_label?: string;
  }>;
  warm_moments: Array<{ id: string; title: string; author_name: string; helper_name: string; at: string }>;
  broadcast_seed?: string;
  quote?: string;
}

interface DutyItem {
  id: string;
  agentLabel: string;
  title: string;
  reason: string;
  suggestion: string;
  card?: ActionCard;
}

type DashboardMode = "duty" | "report";

const AGENT_LABEL: Record<AgentId, string> = {
  fidelity: "履约执行",
  director: "主任智能体",
  compliance: "合规证据",
  knowledge: "知识判例",
  xiaoyi: "公共主持",
  companion: "私人议小伴",
};

const STATUS_META: Record<BuildingStatus, { label: string; strong: string; weak: string; badge: string }> = {
  risk: { label: "静默", strong: "border-rose-500/50 bg-rose-500/15 text-white", weak: "", badge: "bg-rose-500 text-white" },
  warn: { label: "转冷", strong: "border-orange-400/45 bg-orange-400/10 text-white", weak: "", badge: "bg-orange-400 text-[#1f1200]" },
  active: { label: "活跃", strong: "", weak: "border-white/5 bg-white/[0.02] text-white/45", badge: "bg-emerald-400/80 text-[#052e1f]" },
  idle: { label: "无议题", strong: "", weak: "border-white/5 bg-white/[0.02] text-white/35", badge: "bg-white/10 text-white/45" },
};

const STATUS_RANK: Record<BuildingStatus, number> = { risk: 0, warn: 1, active: 2, idle: 3 };

function formatEventTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  const now = new Date();
  const hh = String(date.getHours()).padStart(2, "0");
  const mm = String(date.getMinutes()).padStart(2, "0");
  const sameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();
  return sameDay ? `${hh}:${mm}` : `${date.getMonth() + 1}/${date.getDate()} ${hh}:${mm}`;
}

function suggestionForBuilding(entry: BuildingEntry): string {
  if (entry.status === "risk") return "让小议发一条温和提醒（需在主任台确认后才会发出）。";
  if (entry.status === "warn") return "在议题群补一条事实或邀请相关方发言，避免滑向静默。";
  if (entry.status === "active") return "状态正常，保持关注即可。";
  return "暂无进行中议题；可在社区大群 @小议 发起。";
}

/**
 * 第六十八阶段：智能洞察屏两种模式彻底分屏。
 * - 值班模式：只回答“哪里需要人”——3 个指标 + Top3 待处理 + 异常楼栋列表；
 *   不显示共识率、英雄榜、暖邻、金句、AI 态势大卡、最新动态、播报装饰。
 * - 汇报模式：给街道办/领导看——本期治理成效一句话 + 共识率/结案/共识数 + 英雄榜、
 *   暖邻瞬间、社区金句、月度大事记、全部楼栋态势；不显示 Top3 与值班播报。
 */
export default function InsightDashboardPage() {
  const [data, setData] = useState<DashboardPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [agentCards, setAgentCards] = useState<ActionCard[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [communityGate, setCommunityGate] = useState<string | null>(null);
  const [broadcast, setBroadcast] = useState("");
  const [broadcastAi, setBroadcastAi] = useState(false);
  const [broadcastSource, setBroadcastSource] = useState<"ai" | "rule_fallback">("rule_fallback");
  const [broadcastProvider, setBroadcastProvider] = useState("rule");
  const [mode, setMode] = useState<DashboardMode>("duty");
  const [openBuilding, setOpenBuilding] = useState<string | null>(null);
  const [dutyBusyId, setDutyBusyId] = useState<string | null>(null);
  const [dutyNotice, setDutyNotice] = useState<string | null>(null);
  const { supported: ttsSupported, speakingId, speak, stop } = useSpeech();

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const response = await fetch("/api/console/dashboard", { cache: "no-store" });
        const payload = (await response.json()) as DashboardPayload & { message?: string; error?: string };
        if (!response.ok) {
          // 第七十一阶段：未选小区 / 待审批 → 显示明确引导与入口
          if (payload.error === "NEEDS_COMMUNITY" || payload.error === "NOT_JOINED") {
            if (active) {
              setCommunityGate(payload.message ?? "请先选择 / 申请加入小区");
              setError(null);
            }
            return;
          }
          throw new Error(payload.message ?? payload.error ?? "值班屏数据加载失败");
        }
        if (!active) return;
        setCommunityGate(null);
        setData(payload);
        setError(null);
        setBroadcast((prev) => prev || payload.broadcast_seed || "");
      } catch (reason) {
        if (active) setError(reason instanceof Error ? reason.message : "值班屏数据加载失败");
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    const timer = window.setInterval(() => void load(), 20000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    let active = true;
    async function loadDuty() {
      try {
        const response = await fetch("/api/agent?side=management", { cache: "no-store" });
        if (!response.ok) return;
        const payload = (await response.json()) as { cards?: ActionCard[] };
        if (active) setAgentCards(payload.cards ?? []);
      } catch {
        // 行动卡不可用时，用静默预警兜底
      }
    }
    void loadDuty();
    const timer = window.setInterval(() => void loadDuty(), 30000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    let active = true;
    async function loadBroadcast() {
      try {
        const response = await fetch("/api/console/dashboard/broadcast", { cache: "no-store" });
        if (!response.ok) return;
        const payload = (await response.json()) as {
          broadcast?: string;
          ai?: boolean;
          source?: "ai" | "rule_fallback";
          provider?: string;
        };
        if (active && payload.broadcast) {
          setBroadcast(payload.broadcast);
          const ai = Boolean(payload.ai);
          setBroadcastAi(ai);
          setBroadcastSource(payload.source ?? (ai ? "ai" : "rule_fallback"));
          setBroadcastProvider(payload.provider ?? (ai ? "platform" : "rule"));
        }
      } catch {
        // 保持规则底稿
      }
    }
    void loadBroadcast();
    const timer = window.setInterval(loadBroadcast, 5 * 60 * 1000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, []);

  const buildings = useMemo<BuildingEntry[]>(() => {
    if (data?.buildings && data.buildings.length > 0) {
      return BUILDING_LABELS.map((label) => {
        const found = data.buildings.find((item) => item.label === label);
        return found ?? { label, status: "idle" as BuildingStatus, hours_silent: null, top_issue: null };
      });
    }
    return BUILDING_LABELS.map((label) => ({
      label,
      status: "idle" as BuildingStatus,
      hours_silent: null,
      top_issue: null,
    }));
  }, [data]);

  const sortedBuildings = useMemo(
    () =>
      buildings.slice().sort((a, b) => {
        const rank = STATUS_RANK[a.status] - STATUS_RANK[b.status];
        if (rank !== 0) return rank;
        return buildings.indexOf(a) - buildings.indexOf(b);
      }),
    [buildings]
  );
  const abnormalBuildings = useMemo(
    () => sortedBuildings.filter((entry) => entry.status === "risk" || entry.status === "warn"),
    [sortedBuildings]
  );
  const normalCount = buildings.length - abnormalBuildings.length;

  const latestEvents = useMemo(() => (data?.latest_events ?? []).slice(0, 8), [data]);

  const dutyItems = useMemo<DutyItem[]>(() => {
    const picked: DutyItem[] = pickDutyCards(agentCards, 3).map((card) => ({
      id: card.id,
      agentLabel: AGENT_LABEL[card.agent] ?? "主任智能体",
      title: card.title,
      reason: card.basis ?? card.detail,
      suggestion: card.confirm_label ?? card.primary?.label ?? "确认发送",
      card,
    }));
    if (picked.length < 3) {
      for (const alert of data?.alerts ?? []) {
        if (picked.length >= 3) break;
        if (picked.some((item) => item.title.includes(alert.title))) continue;
        picked.push({
          id: `alert-${alert.id}`,
          agentLabel: "主任智能体",
          title: `静默 · ${alert.title}`,
          reason: alert.text || `已静默 ${alert.hours_silent} 小时`,
          suggestion: "让小议发温和提醒（去主任台确认）",
        });
      }
    }
    return picked.slice(0, 3);
  }, [agentCards, data]);

  const insight = useMemo(
    () =>
      buildDutyInsight({
        stats: data?.stats
          ? {
              active_issues: data.stats.active_issues,
              silent_issues: data.stats.silent_issues,
              month_messages: data.stats.month_messages,
            }
          : null,
        buildings,
        duty: dutyItems.map((item) => ({ id: item.id, title: item.title, agentLabel: item.agentLabel, reason: item.reason })),
      }),
    [data, buildings, dutyItems]
  );

  async function handleDuty(item: DutyItem) {
    if (dutyBusyId) return;
    setDutyNotice(null);
    const card = item.card;
    const action = card?.primary?.action;
    if (card && action === "confirm_nudge") {
      setDutyBusyId(item.id);
      try {
        const response = await fetch("/api/agent/action", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action,
            payload: { ...(card.primary?.payload ?? {}), card_id: card.id, agent: card.agent, kind: card.kind },
          }),
        });
        const payload = (await response.json()) as { ok?: boolean; message?: string; error?: string };
        if (!response.ok || !payload.ok) throw new Error(payload.message ?? payload.error ?? "处理失败");
        setAgentCards((prev) => prev.filter((entry) => entry.id !== item.id));
        setDutyNotice(`已确认并处理：${item.title}`);
      } catch (reason) {
        setDutyNotice(reason instanceof Error ? reason.message : "处理失败");
      } finally {
        setDutyBusyId(null);
      }
      return;
    }
    window.location.href = "/console";
  }

  const stats = data?.stats;
  const activeIssues = stats?.active_issues ?? 0;
  const totalMessages = stats?.total_messages ?? stats?.month_messages ?? 0;
  const silentIssues = stats?.silent_issues ?? 0;
  const rawRate = stats?.consensus_rate;
  const consensusRate = rawRate == null ? "—" : `${Math.round(rawRate > 1 ? rawRate : rawRate * 100)}%`;
  const closedTotal = stats?.closed_total ?? stats?.month_closed ?? 0;
  const closedConsensus = stats?.closed_with_consensus ?? stats?.month_consensus ?? 0;
  const totalIssues = stats?.total_issues ?? closedTotal + activeIssues;
  const scopeLabel = data?.scope_label ?? `统计范围：${data?.community_name ?? "当前小区"} · 累计（全部历史）`;

  const dutyMetrics = [
    {
      label: "进行中议题",
      value: activeIssues,
      unit: "个",
      note: `${abnormalBuildings.length} 栋需要人关注`,
      testId: "dashboard-metric-active",
      tone: "text-white",
    },
    {
      label: "静默预警",
      value: silentIssues,
      unit: "个",
      note: "≥72 小时无新发言",
      testId: "dashboard-metric-alerts",
      tone: silentIssues > 0 ? "text-rose-400" : "text-white",
    },
    {
      label: "待处理 Top3",
      value: dutyItems.length,
      unit: "项",
      note: "按紧急度排序",
      testId: "dashboard-metric-todo",
      tone: dutyItems.length > 0 ? "text-orange-300" : "text-white",
    },
  ];

  const reportMetrics = [
    {
      label: "累计共识率",
      value: consensusRate,
      unit: "",
      note: `累计达成 ${closedConsensus} 项共识`,
      testId: "dashboard-metric-consensus",
      tone: "text-emerald-300",
    },
    {
      label: "累计结案",
      value: closedTotal,
      unit: "项",
      note: `共 ${totalIssues} 个议题 · 已形成谈拢卡并确认`,
      testId: "dashboard-metric-closed",
      tone: "text-white",
    },
    {
      label: "累计发言",
      value: totalMessages,
      unit: "条",
      note: `覆盖 ${buildings.filter((item) => item.status !== "idle").length} 栋楼议题`,
      testId: "dashboard-metric-messages",
      tone: "text-white",
    },
    {
      label: "社区金句数",
      value: data?.quote ? 1 : 0,
      unit: "句",
      note: "来自真实议事记录",
      testId: "dashboard-metric-quote",
      tone: "text-amber-200",
    },
  ];

  const governanceSummary = `累计共 ${totalIssues} 个议题，推进中 ${activeIssues} 个，已结案 ${closedTotal} 项、达成共识 ${closedConsensus} 项，共识率 ${consensusRate}；${abnormalBuildings.length > 0 ? `${abnormalBuildings.length} 栋楼仍有静默风险，已安排跟进` : "全部楼栋保持活跃"}。`;

  const renderBuildingList = (list: BuildingEntry[]) => (
    <div className="mt-2 space-y-1.5">
      {list.map((entry) => {
        const abnormal = entry.status === "risk" || entry.status === "warn";
        const meta = STATUS_META[entry.status];
        const open = openBuilding === entry.label;
        return (
          <div key={entry.label} data-testid="dashboard-building-group">
            <button
              type="button"
              data-testid="dashboard-building"
              data-building={entry.label}
              data-status={entry.status}
              aria-expanded={open}
              onClick={() => setOpenBuilding((prev) => (prev === entry.label ? null : entry.label))}
              className={`flex w-full min-w-0 items-center gap-2 rounded-xl border px-3 text-left transition ${
                abnormal ? `py-2.5 ${meta.strong}` : `py-1.5 ${meta.weak} hover:text-white/70`
              } ${open ? "border-white/25" : ""}`}
            >
              <span className={`w-14 shrink-0 font-mono font-bold ${abnormal ? "text-sm md:text-[15px]" : "text-xs"}`}>
                {entry.label}
              </span>
              <span className={`w-14 shrink-0 rounded-full px-1.5 py-0.5 text-center text-[10px] font-bold ${meta.badge}`}>
                {meta.label}
              </span>
              <span className={`w-[4.6rem] shrink-0 text-right font-mono text-[11px] ${abnormal ? "text-white/70" : "text-white/35"}`}>
                {entry.hours_silent == null ? "—" : `静默 ${entry.hours_silent}h`}
              </span>
              <span className={`min-w-0 flex-1 truncate ${abnormal ? "text-xs text-white/90 md:text-[13px]" : "text-[11px]"}`}>
                {entry.top_issue?.title ?? "暂无进行中议题"}
              </span>
              <span className="shrink-0 text-[10px] text-white/30">{open ? "收起" : "下钻"}</span>
            </button>
            {open && (
              <div
                data-testid="dashboard-building-detail"
                className="mt-1 ml-2 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2.5 text-[11px] leading-5"
              >
                <p className="text-white/60">
                  <span className="text-white/35">主要议题：</span>
                  {entry.top_issue?.title ?? "暂无进行中议题"}
                </p>
                <p className="mt-0.5 text-white/60">
                  <span className="text-white/35">建议动作：</span>
                  {suggestionForBuilding(entry)}
                </p>
                <div className="mt-1.5 flex flex-wrap gap-2">
                  {entry.top_issue?.id ? (
                    <Link
                      href={`/messages?c=${entry.top_issue.id}`}
                      data-testid="dashboard-building-issue-link"
                      className="rounded-full border border-white/15 px-2.5 py-1 text-[10px] text-white/75 hover:border-white/30 hover:text-white"
                    >
                      查看议题 →
                    </Link>
                  ) : (
                    <Link
                      href="/messages?c=community"
                      className="rounded-full border border-white/15 px-2.5 py-1 text-[10px] text-white/75 hover:border-white/30 hover:text-white"
                    >
                      去社区大群 →
                    </Link>
                  )}
                  <Link
                    href="/console"
                    className="rounded-full border border-white/15 px-2.5 py-1 text-[10px] text-white/75 hover:border-white/30 hover:text-white"
                  >
                    去主任台处理 →
                  </Link>
                </div>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );

  const renderDutyCards = () => (
    <>
      {dutyNotice && (
        <p className="mt-2 rounded-xl bg-white/[0.06] px-3 py-1.5 text-[11px] text-orange-200" data-testid="dashboard-duty-notice">
          {dutyNotice}
        </p>
      )}
      <div className="mt-2 space-y-2.5">
        {dutyItems.map((item, index) => (
          <article key={item.id} data-testid="dashboard-duty-item" className="rounded-2xl border border-white/10 bg-white/[0.04] p-3.5">
            <div className="flex flex-wrap items-center gap-2 text-[10px]">
              <span className="rounded-full bg-white/10 px-2 py-0.5 font-mono text-white/70">#{index + 1}</span>
              <span className="rounded-full bg-orange-400/15 px-2 py-0.5 text-orange-200/90">{item.agentLabel}</span>
            </div>
            <h3 className="mt-1.5 text-sm font-semibold leading-6 text-white md:text-[15px]">{item.title}</h3>
            <p className="mt-1 text-xs leading-5 text-white/55">
              <span className="text-white/35">原因：</span>
              {item.reason}
            </p>
            <p className="mt-0.5 text-xs leading-5 text-white/55">
              <span className="text-white/35">建议动作：</span>
              {item.suggestion}
            </p>
            <button
              type="button"
              data-testid="dashboard-duty-action"
              disabled={dutyBusyId === item.id}
              onClick={() => void handleDuty(item)}
              className="mt-2.5 inline-flex rounded-full bg-orange-500 px-3.5 py-1.5 text-xs font-medium text-white transition hover:bg-orange-400 disabled:bg-white/20"
            >
              {dutyBusyId === item.id ? "处理中…" : "一键处理"}
            </button>
          </article>
        ))}
        {dutyItems.length === 0 && (
          <p className="rounded-2xl border border-white/10 bg-white/[0.03] px-3.5 py-3 text-xs text-white/40">
            今天没有逾期、静默或红线待处理。
          </p>
        )}
      </div>
    </>
  );

  return (
    <main
      data-testid="dashboard-root"
      data-mode={mode}
      className="relative min-h-screen w-full overflow-x-hidden bg-[#0a0e13] pb-20 text-white"
      style={{ fontFamily: "var(--font-sans, system-ui)" }}
    >
      <header className="flex flex-wrap items-center justify-between gap-2 px-3 py-3 md:px-5">
        <div className="min-w-0">
          <p className="text-[9px] tracking-[0.32em] text-white/35">YIJIAN · INSIGHT SCREEN</p>
          <h1 className="truncate text-lg font-semibold tracking-wide md:text-xl">
            {data?.community_name ?? "议见"} · {mode === "duty" ? "值班模式" : "汇报模式"}
          </h1>
          <p data-testid="stats-scope" className="mt-0.5 text-[10px] text-white/40">
            {scopeLabel}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex rounded-full border border-white/10 bg-white/[0.04] p-0.5" role="tablist" aria-label="大屏模式">
            <button
              type="button"
              role="tab"
              aria-selected={mode === "duty"}
              data-testid="dashboard-mode-duty"
              onClick={() => setMode("duty")}
              className={`rounded-full px-3 py-1 text-[11px] transition ${
                mode === "duty" ? "bg-white text-stone-900" : "text-white/55 hover:text-white"
              }`}
            >
              值班模式
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === "report"}
              data-testid="dashboard-mode-report"
              onClick={() => setMode("report")}
              className={`rounded-full px-3 py-1 text-[11px] transition ${
                mode === "report" ? "bg-white text-stone-900" : "text-white/55 hover:text-white"
              }`}
            >
              汇报模式
            </button>
          </div>
          <Link
            href="/console"
            data-testid="dashboard-exit"
            className="rounded-full border border-white/15 px-3 py-1.5 text-xs text-white/70 transition hover:border-white/30 hover:text-white"
          >
            ← 返回主任台
          </Link>
        </div>
      </header>

      {error && <p className="px-4 pb-2 text-sm text-rose-300 md:px-5">{error}</p>}

      {communityGate && (
        <section
          data-testid="dashboard-community-gate"
          className="mx-3 mt-6 rounded-2xl border border-orange-300/30 bg-orange-500/10 px-4 py-4 text-xs leading-5 text-white/80 md:mx-5"
        >
          <p className="text-sm font-semibold text-white">先选择 / 申请加入小区</p>
          <p className="mt-1">{communityGate}。通过审批后，这里会显示本小区自己的值班与汇报数据。</p>
          <Link
            href="/messages?c=community"
            className="mt-3 inline-flex rounded-full bg-orange-500 px-3.5 py-1.5 text-[11px] font-medium text-white"
          >
            去选择 / 申请加入小区 →
          </Link>
        </section>
      )}

      {data?.empty && (
        <section
          data-testid="dashboard-empty"
          className="mx-3 mb-3 rounded-2xl border border-white/15 bg-white/[0.05] px-4 py-3 text-xs leading-5 text-white/75 md:mx-5"
        >
          <p className="font-medium text-white">本小区还没有数据</p>
          <p className="mt-1">先建立社区信息 / 发起第一个议题，值班与汇报大屏会自动生成本小区自己的内容，不会显示别的小区数据。</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <Link
              href="/console/admin?tab=community"
              className="rounded-full bg-white px-3 py-1 text-[11px] font-medium text-stone-900"
            >
              建立社区信息
            </Link>
            <Link
              href="/messages?c=community"
              className="rounded-full border border-white/25 px-3 py-1 text-[11px] text-white/80"
            >
              去大群发起第一个议题
            </Link>
          </div>
        </section>
      )}

      {loading && !data ? (
        <section
          data-testid="dashboard-loading"
          className="mx-3 mt-4 rounded-2xl border border-white/10 bg-white/[0.04] px-4 py-6 text-center text-xs text-white/60 md:mx-5"
        >
          正在加载本小区值班与汇报数据…
        </section>
      ) : mode === "duty" ? (
        <div data-testid="dashboard-duty-board">
          {/* 值班模式：只保留 3 个“哪里需要人”的指标 */}
          <section data-testid="dashboard-metrics" className="grid grid-cols-3 gap-2 px-3 md:gap-3 md:px-5">
            {dutyMetrics.map((metric) => (
              <div key={metric.testId} className="min-w-0 rounded-2xl border border-white/10 bg-white/[0.03] px-3 py-3 md:px-4">
                <p className="truncate text-[10px] tracking-[0.12em] text-white/45 md:text-xs">{metric.label}</p>
                <p className={`yj-num mt-1 flex items-baseline gap-1 font-black leading-none ${metric.tone}`}>
                  <span data-testid={metric.testId} className="text-3xl md:text-5xl xl:text-6xl">
                    {metric.value}
                  </span>
                  {metric.unit && <span className="text-[10px] font-medium text-white/40 md:text-sm">{metric.unit}</span>}
                </p>
                <p className="mt-1 truncate text-[10px] text-white/35 md:text-[11px]">{metric.note}</p>
              </div>
            ))}
          </section>

          <div className="mt-4 grid gap-4 px-3 md:px-5 lg:grid-cols-2 lg:items-start">
            <section data-testid="dashboard-duty" className="min-w-0">
              <div className="flex items-baseline justify-between gap-2">
                <h2 className="text-sm font-semibold text-white">Top 3 待处理</h2>
                <span className="text-[10px] text-white/35">哪里需要人 · 一键处理</span>
              </div>
              {renderDutyCards()}
            </section>

            <section data-testid="dashboard-buildings" className="min-w-0">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="text-sm font-semibold text-white">楼栋异常列表</h2>
                <span className="text-[10px] text-white/35">
                  {abnormalBuildings.length > 0 ? `${abnormalBuildings.length} 栋异常` : "当前无异常楼栋"}
                </span>
              </div>
              {abnormalBuildings.length > 0 ? (
                renderBuildingList(abnormalBuildings)
              ) : (
                <p className="mt-2 rounded-2xl border border-white/10 bg-white/[0.03] px-3.5 py-3 text-xs text-white/40">
                  没有静默或转冷楼栋，值班员可以休息一下。
                </p>
              )}
              {normalCount > 0 && (
                <p className="mt-2 text-[10px] text-white/25">其余 {normalCount} 栋状态正常，值班模式不占屏；切到汇报模式可看全量楼栋。</p>
              )}
            </section>
          </div>
        </div>
      ) : (
        <div data-testid="dashboard-report-board">
          {/* 汇报模式：给街道办/领导看的「本期治理成效」一句话 */}
          <section
            data-testid="dashboard-governance-summary"
            className="mx-3 rounded-2xl border border-emerald-300/20 bg-emerald-400/[0.06] p-4 md:mx-5"
          >
            <div className="flex items-start gap-3">
              <XiaoyiFace size={36} state="speaking" className="mt-0.5 shrink-0" />
              <div className="min-w-0 flex-1">
                <p className="text-[10px] tracking-[0.2em] text-emerald-200/70">本期治理成效 · 一句话总结</p>
                <p data-testid="dashboard-governance-sentence" className="mt-1 text-base font-semibold leading-6 text-white md:text-lg">
                  {governanceSummary}
                </p>
                <p className="mt-1 text-[11px] leading-5 text-white/45">{insight.summary}</p>
              </div>
            </div>
          </section>

          <section data-testid="dashboard-metrics" className="mt-3 grid grid-cols-2 gap-2 px-3 md:gap-3 md:px-5 lg:grid-cols-4">
            {reportMetrics.map((metric) => (
              <div key={metric.testId} className="min-w-0 rounded-2xl border border-white/10 bg-white/[0.03] px-3 py-3 md:px-4">
                <p className="truncate text-[10px] tracking-[0.12em] text-white/45 md:text-xs">{metric.label}</p>
                <p className={`yj-num mt-1 flex items-baseline gap-1 font-black leading-none ${metric.tone}`}>
                  <span data-testid={metric.testId} className="text-3xl md:text-5xl">
                    {metric.value}
                  </span>
                  {metric.unit && <span className="text-[10px] font-medium text-white/40 md:text-sm">{metric.unit}</span>}
                </p>
                <p className="mt-1 truncate text-[10px] text-white/35 md:text-[11px]">{metric.note}</p>
              </div>
            ))}
          </section>

          <div className="mt-4 grid gap-4 px-3 md:px-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:items-start">
            <section data-testid="dashboard-report-panel" className="min-w-0 space-y-4">
              <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-3.5">
                <h2 className="text-sm font-semibold text-white">社区英雄榜</h2>
                <div className="mt-2 space-y-1.5 text-[11px] leading-5">
                  {(data?.heroes ?? []).slice(0, 5).map((hero) => (
                    <p key={hero.id} className="text-white/65">
                      <span className="font-medium text-white/90">{hero.name}</span>
                      {hero.role_label ? ` · ${hero.role_label}` : ""}
                      {hero.stat_value != null ? ` · ${hero.stat_value}${hero.stat_label ?? ""}` : ""}
                    </p>
                  ))}
                  {(data?.heroes ?? []).length === 0 && <p className="text-white/30">暂无上榜居民。</p>}
                </div>
              </div>

              <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-3.5">
                <h2 className="text-sm font-semibold text-white">暖邻瞬间</h2>
                <div className="mt-2 space-y-1.5 text-[11px] leading-5">
                  {(data?.warm_moments ?? []).slice(0, 5).map((moment) => (
                    <p key={moment.id} className="text-white/65">
                      {moment.helper_name} 帮 {moment.author_name} 完成了“{moment.title}”
                    </p>
                  ))}
                  {(data?.warm_moments ?? []).length === 0 && <p className="text-white/30">暂无暖邻瞬间。</p>}
                </div>
              </div>

              <div className="rounded-2xl border border-amber-200/20 bg-amber-200/[0.05] p-3.5">
                <h2 className="text-[10px] tracking-wide text-amber-200/70">社区金句</h2>
                <p className="mt-1 text-sm leading-6 text-white/80">{data?.quote ?? "议见，直到谈拢。"}</p>
              </div>
            </section>

            <section data-testid="dashboard-report-milestones" className="min-w-0 space-y-4">
              <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-3.5">
                <h2 className="text-sm font-semibold text-white">近期大事记</h2>
                <div className="mt-2 space-y-2.5">
                  {latestEvents.slice(0, 5).map((event) => (
                    <article key={event.id} data-testid="dashboard-event" className="border-l border-white/15 pl-2.5">
                      <div className="flex items-baseline justify-between gap-2">
                        <p className="truncate text-xs font-medium text-white/80">{event.issue_title}</p>
                        <span className="shrink-0 font-mono text-[9px] text-white/30">{formatEventTime(event.at)}</span>
                      </div>
                      <p className="mt-0.5 line-clamp-2 text-[11px] leading-4 text-white/40">{event.body || "（无文字内容）"}</p>
                    </article>
                  ))}
                  {latestEvents.length === 0 && <p className="text-[11px] text-white/30">本月暂无议事动态。</p>}
                </div>
              </div>

              <div data-testid="dashboard-buildings" className="min-w-0 rounded-2xl border border-white/10 bg-white/[0.03] p-3.5">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h2 className="text-sm font-semibold text-white">全量楼栋态势</h2>
                  <span className="text-[10px] text-white/35">{abnormalBuildings.length} 栋异常 / {normalCount} 栋正常</span>
                </div>
                {renderBuildingList(sortedBuildings)}
              </div>
            </section>
          </div>

          {/* 汇报模式专属播报小条 */}
          <div
            data-testid="dashboard-broadcast"
            className="fixed bottom-3 right-3 z-30 w-[min(86vw,320px)] rounded-xl border border-white/10 bg-[#11161d]/95 px-3 py-2 shadow-xl"
          >
            <div className="flex items-center gap-2">
              <span className="text-[10px] tracking-[0.18em] text-orange-300/80">汇报口播稿</span>
              <span className="ml-auto text-[9px] text-white/40" data-testid="dashboard-broadcast-source">
                {sourceLabel(broadcastSource, broadcastProvider)}
                {broadcastAi ? "" : " · 可能不够贴合"}
              </span>
              {ttsSupported && (
                <button
                  type="button"
                  data-testid="dashboard-broadcast-speak"
                  aria-label={speakingId === "broadcast" ? "停止播报" : "语音播报这条动态"}
                  onClick={() => {
                    if (speakingId === "broadcast") {
                      stop();
                      return;
                    }
                    speak(broadcast, "broadcast");
                  }}
                  className="rounded-full border border-white/15 px-2 py-0.5 text-[10px] text-white/70 hover:bg-white/10"
                >
                  {speakingId === "broadcast" ? "⏹" : "🔊"}
                </button>
              )}
            </div>
            <p className="mt-0.5 line-clamp-2 text-[11px] leading-4 text-white/55">{broadcast || "正在整理汇报口播稿…"}</p>
          </div>
        </div>
      )}
    </main>
  );
}
