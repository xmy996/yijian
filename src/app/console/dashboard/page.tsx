"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useSpeech } from "@/lib/use-speech";
import type { BuildingStatus } from "@/lib/dashboard-visual";

interface DashboardPayload {
  community_name: string;
  generated_at: string;
  stats: {
    active_issues: number;
    month_messages: number;
    today_messages: number;
    month_closed: number;
    month_consensus: number;
    consensus_rate: number;
    silent_issues: number;
    warm_moments: number;
  };
  hot_issues: Array<{
    id: string;
    title: string;
    stage: string;
    messages: number;
    hours_silent: number;
    heat: number;
    building: string;
  }>;
  buildings: Array<{
    label: string;
    status: BuildingStatus;
    messages: number;
    active_count: number;
    warn_count: number;
    risk_count: number;
    hours_silent: number | null;
    top_issue: { id: string; title: string; stage: string; messages: number; hours_silent: number } | null;
    issues: Array<{ id: string; title: string; stage: string; messages: number; hours_silent: number }>;
    ownership: {
      owners: number;
      tenants: number;
      family: number;
      total: number;
      tenant_share: number;
      warning: boolean;
    };
  }>;
  alerts: Array<{
    id: string;
    issue_id: string;
    level: "danger" | "warn";
    building: string;
    title: string;
    stage: string;
    hours_silent: number;
    text: string;
  }>;
  latest_events: Array<{
    id: string;
    issue_id: string;
    issue_title: string;
    body: string;
    at: string;
    building: string;
  }>;
  heroes: Array<{
    id: string;
    name: string;
    role_label: string;
    stat_value: number;
    stat_label: string;
    deed: string;
    score: number;
    avatar_seed: string;
  }>;
  warm_moments: Array<{
    id: string;
    title: string;
    author_name: string;
    helper_name: string;
    at: string;
  }>;
  broadcast_seed: string;
  quote: string;
}

const STAGE_LABEL: Record<string, string> = {
  DRAFT: "发起准入",
  FRAMING: "议题塑形",
  POSITIONING: "立场表达",
  HYBRIDIZING: "方案盲评",
  CONSOLIDATING: "共识固化",
  PAUSED: "休会",
  PAUSED_REPORT: "阶段报告",
};

const STATUS_META: Record<
  BuildingStatus,
  { label: string; dot: string; ring: string; tile: string; text: string; glow: string }
> = {
  active: {
    label: "活跃",
    dot: "bg-emerald-400",
    ring: "ring-emerald-400/35",
    tile: "border-emerald-400/25 bg-emerald-400/[0.06]",
    text: "text-emerald-300",
    glow: "0 0 26px -6px rgba(52,211,153,.55)",
  },
  warn: {
    label: "转冷",
    dot: "bg-orange-400",
    ring: "ring-orange-400/40",
    tile: "border-orange-400/30 bg-orange-400/[0.07]",
    text: "text-orange-300",
    glow: "0 0 26px -6px rgba(251,146,60,.6)",
  },
  risk: {
    label: "静默预警",
    dot: "bg-rose-500",
    ring: "ring-rose-500/45",
    tile: "border-rose-500/40 bg-rose-500/[0.09]",
    text: "text-rose-300",
    glow: "0 0 30px -4px rgba(244,63,94,.65)",
  },
  idle: {
    label: "无议题",
    dot: "bg-cyan-200/40",
    ring: "ring-cyan-400/10",
    tile: "border-cyan-400/10 bg-[#04121d]/40",
    text: "text-cyan-100/35",
    glow: "none",
  },
};

function formatTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleTimeString("zh-CN", { hour12: false, hour: "2-digit", minute: "2-digit" });
}

function heroTint(seed: string): string {
  let hash = 0;
  for (let index = 0; index < seed.length; index += 1) hash = (hash * 31 + seed.charCodeAt(index)) >>> 0;
  const hue = 160 + (hash % 60);
  return `linear-gradient(145deg, hsl(${hue} 70% 42%), hsl(${hue + 40} 80% 30%))`;
}

/** 让列表缓慢自动上滚：主任不操作也能轮播到最新一条 */
function useAutoScroll<T extends HTMLElement>(dependency: unknown) {
  const ref = useRef<T | null>(null);
  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    const timer = window.setInterval(() => {
      const max = node.scrollHeight - node.clientHeight;
      if (max <= 8) return;
      const next = node.scrollTop + Math.max(36, node.clientHeight * 0.22);
      node.scrollTo({ top: next >= max - 4 ? 0 : next, behavior: "smooth" });
    }, 4200);
    return () => window.clearInterval(timer);
  }, [dependency]);
  return ref;
}

function MetricCard({
  label,
  value,
  unit,
  note,
  tone,
  testId,
}: {
  label: string;
  value: number | string;
  unit: string;
  note: string;
  tone: string;
  testId: string;
}) {
  return (
    <div className="min-w-0 rounded-xl border border-cyan-400/12 bg-[#04121d]/60 px-3 py-2">
      <p className="text-[11px] tracking-[0.28em] text-cyan-100/45">{label}</p>
      <p className={`yj-num mt-1 flex items-baseline gap-1 font-black leading-none ${tone}`}>
        <span data-testid={testId} className="text-5xl xl:text-6xl">
          {value}
        </span>
        <span className="text-sm font-medium text-cyan-100/45">{unit}</span>
      </p>
      <p className="mt-1 truncate text-[10px] text-cyan-100/35">{note}</p>
    </div>
  );
}

function BuildingTile({
  entry,
  focused,
  onFocus,
}: {
  entry: DashboardPayload["buildings"][number];
  focused: boolean;
  onFocus: () => void;
}) {
  const meta = STATUS_META[entry.status];
  return (
    <button
      type="button"
      data-testid="dashboard-building"
      data-status={entry.status}
      onClick={onFocus}
      title={entry.top_issue ? `${entry.top_issue.title}｜已静默 ${entry.top_issue.hours_silent} 小时` : "这栋楼暂无进行中议题"}
      className={`group relative min-h-0 rounded-xl border p-2.5 text-left transition ${meta.tile} ${
        focused ? `ring-2 ${meta.ring}` : "ring-1 ring-transparent hover:ring-cyan-400/25"
      }`}
      style={{ boxShadow: meta.glow }}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="font-mono text-sm font-semibold tracking-wider text-white/90">{entry.label}</span>
        <span className="flex items-center gap-1.5">
          <span
            className={`h-2.5 w-2.5 rounded-full ${meta.dot}`}
            style={entry.status === "idle" ? undefined : { animation: "yj-breathe 2.4s ease-in-out infinite" }}
          />
          <span className={`text-[10px] ${meta.text}`}>{meta.label}</span>
        </span>
      </div>
      <p className="mt-1.5 text-[11px] leading-4 text-cyan-100/55">
        {entry.issues.length > 0 ? (
          <>
            <b className="text-base text-white/90">{entry.issues.length}</b> 个议题
            {entry.messages > 0 && <span className="ml-1.5 text-cyan-100/35">近7天 {entry.messages} 条</span>}
          </>
        ) : (
          <span className="text-cyan-100/25">暂无议题</span>
        )}
      </p>
      <p className="mt-1 line-clamp-2 min-h-[2rem] text-[11px] leading-4 text-cyan-50/70">
        {entry.top_issue?.title ?? "—"}
      </p>
      <div className="mt-1 flex items-center justify-between gap-2 font-mono text-[9px]">
        <span className="text-cyan-100/30">
          {entry.hours_silent === null ? "—" : `静默 ${entry.hours_silent}h`}
        </span>
        <span className="flex gap-1">
          {entry.active_count > 0 && <span className="text-emerald-300/80">●{entry.active_count}</span>}
          {entry.warn_count > 0 && <span className="text-orange-300/90">●{entry.warn_count}</span>}
          {entry.risk_count > 0 && <span className="text-rose-400">●{entry.risk_count}</span>}
        </span>
      </div>
      {entry.ownership.total > 0 && (
        <div className="mt-1.5 border-t border-white/5 pt-1.5">
          <div className="flex h-1.5 overflow-hidden rounded-full bg-white/10">
            <span
              className="bg-emerald-400/75"
              style={{ width: `${(entry.ownership.owners / entry.ownership.total) * 100}%` }}
            />
            <span
              className="bg-amber-400/85"
              style={{ width: `${(entry.ownership.tenants / entry.ownership.total) * 100}%` }}
            />
            <span
              className="bg-cyan-300/60"
              style={{ width: `${(entry.ownership.family / entry.ownership.total) * 100}%` }}
            />
          </div>
          <p className="mt-0.5 flex items-center justify-between font-mono text-[9px]">
            <span className="text-emerald-300/70">业主 {entry.ownership.owners}</span>
            <span className={entry.ownership.warning ? "text-rose-300" : "text-amber-300/80"}>
              租户 {entry.ownership.tenants}
              {entry.ownership.warning ? " · 业主缺席" : ""}
            </span>
          </p>
        </div>
      )}
    </button>
  );
}

export default function HolographicDashboardPage() {
  const [data, setData] = useState<DashboardPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [heroIndex, setHeroIndex] = useState(0);
  const [warmIndex, setWarmIndex] = useState(0);
  const [clock, setClock] = useState(() => new Date());
  const [broadcast, setBroadcast] = useState("");
  const [broadcastAi, setBroadcastAi] = useState(false);
  const [typed, setTyped] = useState("");
  const [focusBuilding, setFocusBuilding] = useState<string | null>(null);
  const { supported: ttsSupported, speakingId, speak, stop } = useSpeech();

  async function load() {
    try {
      const response = await fetch("/api/console/dashboard", { cache: "no-store" });
      const payload = (await response.json()) as DashboardPayload & { message?: string; error?: string };
      if (!response.ok) throw new Error(payload.message ?? payload.error ?? "大屏数据加载失败");
      setData(payload);
      setError(null);
      if (!broadcast) setBroadcast(payload.broadcast_seed);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "大屏数据加载失败");
    }
  }

  useEffect(() => {
    void load();
    const timer = window.setInterval(() => void load(), 20000);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const timer = window.setInterval(() => setClock(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!data || data.heroes.length <= 1) return;
    const timer = window.setInterval(() => {
      setHeroIndex((current) => (current + 1) % data.heroes.length);
    }, 9000);
    return () => window.clearInterval(timer);
  }, [data]);

  useEffect(() => {
    if (!data || data.warm_moments.length <= 1) return;
    const timer = window.setInterval(() => {
      setWarmIndex((current) => (current + 1) % data.warm_moments.length);
    }, 7000);
    return () => window.clearInterval(timer);
  }, [data]);

  // AI 播报：先展示规则底稿，模型返回后替换
  useEffect(() => {
    let active = true;
    async function loadBroadcast() {
      try {
        const response = await fetch("/api/console/dashboard/broadcast", { cache: "no-store" });
        if (!response.ok) return;
        const payload = (await response.json()) as { broadcast?: string; ai?: boolean };
        if (active && payload.broadcast) {
          setBroadcast(payload.broadcast);
          setBroadcastAi(Boolean(payload.ai));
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

  useEffect(() => {
    if (!broadcast) return;
    setTyped("");
    let cursor = 0;
    const timer = window.setInterval(() => {
      cursor += 1;
      setTyped(broadcast.slice(0, cursor));
      if (cursor >= broadcast.length) window.clearInterval(timer);
    }, 42);
    return () => window.clearInterval(timer);
  }, [broadcast]);

  const latestEvents = data?.latest_events ?? [];
  const alerts = data?.alerts ?? [];
  const eventScrollRef = useAutoScroll<HTMLDivElement>(latestEvents.length);
  const alertScrollRef = useAutoScroll<HTMLDivElement>(alerts.length);
  const hero = data?.heroes[heroIndex % Math.max(1, data.heroes.length)] ?? null;
  const warm = data?.warm_moments[warmIndex % Math.max(1, data.warm_moments.length)] ?? null;

  const rate = data?.stats.consensus_rate ?? 0;
  const focus = useMemo(
    () => data?.buildings.find((item) => item.label === focusBuilding && item.top_issue) ?? null,
    [data, focusBuilding]
  );
  const dangerCount = alerts.filter((alert) => alert.level === "danger").length;
  const warnCount = alerts.filter((alert) => alert.level === "warn").length;

  return (
    <main
      data-testid="dashboard-root"
      className="relative min-h-screen overflow-hidden bg-[#02070e] text-white"
      style={{ fontFamily: "var(--font-sans, system-ui)" }}
    >
      <style>{`
        @keyframes yj-breathe { 0%,100% { opacity: .35; transform: scale(.92); } 50% { opacity: 1; transform: scale(1.12); } }
        @keyframes yj-rise { from { opacity: 0; transform: translateY(12px); } to { opacity: 1; transform: translateY(0); } }
        @keyframes yj-marquee { 0% { transform: translateX(0); } 100% { transform: translateX(-50%); } }
        @keyframes yj-sweep { 0% { transform: translateY(-40%); opacity: 0; } 30% { opacity: .7; } 100% { transform: translateY(340%); opacity: 0; } }
        .yj-grid-bg {
          background-image: linear-gradient(rgba(34,211,238,.045) 1px, transparent 1px),
            linear-gradient(90deg, rgba(34,211,238,.045) 1px, transparent 1px);
          background-size: 46px 46px;
          mask-image: radial-gradient(ellipse at 50% 40%, black 10%, transparent 82%);
        }
        .yj-num { font-variant-numeric: tabular-nums; letter-spacing: -0.03em; }
        .yj-label { font-size: 11px; letter-spacing: .3em; color: rgba(207,250,254,.5); }
        .yj-panel { border: 1px solid rgba(34,211,238,.12); background: rgba(4,18,29,.62); backdrop-filter: blur(4px); }
        .yj-scroll { scrollbar-width: none; }
        .yj-scroll::-webkit-scrollbar { display: none; }
      `}</style>

      <div className="pointer-events-none absolute inset-0 yj-grid-bg" aria-hidden />
      <div
        className="pointer-events-none absolute inset-x-0 top-0 h-24 bg-gradient-to-b from-cyan-400/10 to-transparent"
        style={{ animation: "yj-sweep 9s linear infinite" }}
        aria-hidden
      />

      <header className="relative z-20 flex items-center justify-between gap-4 px-5 py-2.5">
        <div className="flex min-w-0 items-center gap-3">
          <span className="flex h-9 w-9 items-center justify-center rounded-lg border border-cyan-400/40 bg-cyan-400/10 text-cyan-300">
            ◈
          </span>
          <div className="min-w-0">
            <p className="text-[9px] tracking-[0.5em] text-cyan-400/50">YIJIAN · COMMUNITY COMMAND</p>
            <h1 className="truncate text-lg font-semibold tracking-wide">
              {data?.community_name ?? "议见"} · 社区治理作战沙盘
            </h1>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-5">
          <span className="flex items-center gap-2 text-[10px] tracking-widest text-cyan-300/75">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" style={{ animation: "yj-breathe 1.8s infinite" }} />
            LIVE
          </span>
          <div className="text-right">
            <p className="font-mono text-xl leading-5 tracking-[0.18em] text-cyan-200">
              {clock.toLocaleTimeString("zh-CN", { hour12: false })}
            </p>
            <p className="text-[9px] text-cyan-100/35">
              {clock.toLocaleDateString("zh-CN", { year: "numeric", month: "long", day: "numeric", weekday: "long" })}
            </p>
          </div>
          <a
            href="/console/admin"
            className="rounded-md border border-cyan-400/25 px-3 py-1.5 text-[10px] tracking-wider text-cyan-200/70 transition hover:border-cyan-300 hover:text-cyan-100"
          >
            退出沙盘
          </a>
        </div>
      </header>

      {error && <p className="relative z-20 px-8 py-2 text-sm text-rose-300">{error}</p>}

      <div className="relative z-10 grid gap-3 px-4 pb-12 xl:h-[calc(100vh-92px)] xl:grid-cols-[300px_minmax(0,1fr)_360px] xl:overflow-hidden">
        {/* 左：最新议事动态 */}
        <section className="yj-panel flex min-h-0 min-w-0 flex-col rounded-xl p-3">
          <div className="flex items-center justify-between">
            <h2 className="yj-label">最新议事动态</h2>
            <span className="text-[9px] text-cyan-100/30">自动滚动</span>
          </div>
          <div ref={eventScrollRef} className="yj-scroll mt-2 min-h-0 flex-1 space-y-2 overflow-y-auto pr-1">
            {latestEvents.map((event, rowIndex) => (
              <article
                key={event.id}
                className="border-l-2 border-cyan-400/25 pl-2.5"
                style={{ animation: `yj-rise .45s ease ${Math.min(rowIndex, 6) * 0.04}s both` }}
              >
                <div className="flex items-baseline justify-between gap-2">
                  <p className="truncate text-[13px] font-medium text-cyan-50/90">{event.issue_title}</p>
                  <span className="shrink-0 font-mono text-[9px] text-cyan-400/50">{formatTime(event.at)}</span>
                </div>
                <p className="mt-0.5 line-clamp-2 text-[11px] leading-4 text-cyan-100/45">
                  {event.body || "（无文字内容）"}
                </p>
                <p className="mt-0.5 font-mono text-[9px] tracking-widest text-orange-300/50">{event.building}</p>
              </article>
            ))}
            {latestEvents.length === 0 && (
              <p className="text-[11px] leading-5 text-cyan-100/30">暂无动态。安静，也是社区的一种状态。</p>
            )}
          </div>

          <div className="mt-2 shrink-0 border-t border-cyan-400/10 pt-2">
            <h2 className="text-[10px] tracking-[0.3em] text-orange-300/60">暖邻瞬间</h2>
            <p key={warm?.id ?? "empty"} className="mt-1 min-h-[2.5rem] text-[11px] leading-5 text-cyan-100/55" style={{ animation: "yj-rise .5s ease" }}>
              {warm ? (
                <>
                  <span className="text-orange-300/90">{warm.helper_name}</span> 帮{" "}
                  <span className="text-cyan-200/90">{warm.author_name}</span> 完成了“{warm.title}”
                  <span className="mt-0.5 block font-mono text-[9px] text-cyan-100/25">{formatTime(warm.at)}</span>
                </>
              ) : (
                "还没有记录。等第一次搭把手，这里就会亮起来。"
              )}
            </p>
          </div>
        </section>

        {/* 中：超大指标 + 楼栋态势图 */}
        <section className="flex min-h-0 min-w-0 flex-col gap-3">
          <div className="grid shrink-0 grid-cols-2 gap-2 xl:grid-cols-4">
            <MetricCard
              label="进行中议题"
              value={data?.stats.active_issues ?? 0}
              unit="个"
              note={`今日新增发言 ${data?.stats.today_messages ?? 0} 条`}
              tone="text-cyan-300"
              testId="dashboard-metric-active"
            />
            <MetricCard
              label="本月发言"
              value={data?.stats.month_messages ?? 0}
              unit="条"
              note={`本月结案 ${data?.stats.month_closed ?? 0} 件`}
              tone="text-cyan-100"
              testId="dashboard-metric-messages"
            />
            <MetricCard
              label="静默预警"
              value={dangerCount}
              unit="件"
              note={warnCount > 0 ? `另有 ${warnCount} 件转冷待推` : "暂无转冷议题"}
              tone="text-rose-400"
              testId="dashboard-metric-alerts"
            />
            <MetricCard
              label="本月共识率"
              value={rate}
              unit="%"
              note={`有共识 ${data?.stats.month_consensus ?? 0} 件`}
              tone="text-orange-300"
              testId="dashboard-gauge"
            />
          </div>

          <div className="yj-panel flex min-h-0 flex-1 flex-col rounded-xl p-3">
            <div className="flex items-center justify-between gap-3">
              <h2 className="yj-label">楼栋态势图 · 一屏观全域</h2>
              <div className="flex items-center gap-3 font-mono text-[9px] text-cyan-100/40">
                <span className="flex items-center gap-1"><i className="h-2 w-2 rounded-full bg-emerald-400" />活跃</span>
                <span className="flex items-center gap-1"><i className="h-2 w-2 rounded-full bg-orange-400" />转冷</span>
                <span className="flex items-center gap-1"><i className="h-2 w-2 rounded-full bg-rose-500" />静默预警</span>
              </div>
            </div>
            <div className="mt-2 grid min-h-0 flex-1 grid-cols-2 gap-2 sm:grid-cols-4">
              {(data?.buildings ?? []).map((entry) => (
                <BuildingTile
                  key={entry.label}
                  entry={entry}
                  focused={focusBuilding === entry.label}
                  onFocus={() => setFocusBuilding(entry.label)}
                />
              ))}
              {!data && (
                <p className="col-span-full self-center text-center text-[11px] text-cyan-100/30">正在加载楼栋态势…</p>
              )}
            </div>
            <div className="mt-2 flex shrink-0 items-center gap-3 rounded-lg border border-cyan-400/10 bg-[#04121d]/60 px-3 py-2">
              <span className="shrink-0 rounded-full border border-orange-400/30 bg-orange-400/10 px-2 py-0.5 font-mono text-[9px] tracking-widest text-orange-300">
                {focus ? focus.label : "焦点"}
              </span>
              <p className="min-w-0 flex-1 truncate text-sm font-medium text-white/90">
                {focus?.top_issue?.title ?? "点击任意楼栋，查看这栋楼最需要被看见的议题"}
              </p>
              {focus?.top_issue && (
                <span className="shrink-0 font-mono text-[10px] text-cyan-100/45">
                  {STAGE_LABEL[focus.top_issue.stage] ?? focus.top_issue.stage} · 静默 {focus.top_issue.hours_silent}h
                </span>
              )}
            </div>
          </div>

          <div className="grid shrink-0 grid-cols-3 gap-2">
            {(data?.hot_issues ?? []).slice(0, 3).map((issue) => (
              <div key={issue.id} className="rounded-lg border border-cyan-400/10 bg-[#04121d]/55 px-2.5 py-1.5">
                <p className="truncate text-[11px] font-medium text-cyan-50/85">{issue.title}</p>
                <p className="mt-0.5 font-mono text-[9px] text-cyan-100/35">
                  {issue.building} · {STAGE_LABEL[issue.stage] ?? issue.stage} · 热度 {issue.heat}
                </p>
              </div>
            ))}
          </div>
        </section>

        {/* 右：预警 + 英雄榜 + 值班播报 */}
        <section className="flex min-h-0 min-w-0 flex-col gap-3">
          <div className="yj-panel flex min-h-0 flex-[1.35] flex-col rounded-xl border-rose-500/20 p-3">
            <div className="flex items-center justify-between">
              <h2 className="text-[10px] tracking-[0.3em] text-rose-300/80">静默 / 风险预警</h2>
              <span className="font-mono text-[9px] text-rose-200/40">
                {dangerCount} 急 · {warnCount} 缓
              </span>
            </div>
            <div ref={alertScrollRef} className="yj-scroll mt-2 min-h-0 flex-1 space-y-2 overflow-y-auto pr-1">
              {alerts.map((alert) => (
                <article
                  key={`${alert.id}-${alert.level}`}
                  data-testid="dashboard-alert"
                  className={`rounded-lg border px-2.5 py-2 ${
                    alert.level === "danger"
                      ? "border-rose-500/35 bg-rose-500/[0.08]"
                      : "border-orange-400/25 bg-orange-400/[0.06]"
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <span
                      className={`h-2 w-2 shrink-0 rounded-full ${alert.level === "danger" ? "bg-rose-500" : "bg-orange-400"}`}
                      style={{ animation: "yj-breathe 2.2s ease-in-out infinite" }}
                    />
                    <p className="truncate text-[12px] font-medium text-white/90">{alert.title}</p>
                    <span className="ml-auto shrink-0 font-mono text-[10px] text-rose-200/60">{alert.hours_silent}h</span>
                  </div>
                  <p className="mt-1 text-[11px] leading-4 text-cyan-100/55">{alert.text}</p>
                </article>
              ))}
              {alerts.length === 0 && (
                <p className="text-[11px] leading-5 text-cyan-100/30">
                  暂时没有需要催办的议题。所有议题都在近期有人接话。
                </p>
              )}
            </div>
          </div>

          <div className="shrink-0 rounded-xl border border-orange-400/15 bg-[#120a06]/60 p-3">
            <div className="flex items-center justify-between">
              <h2 className="text-[10px] tracking-[0.3em] text-orange-300/60">社区英雄榜</h2>
              <span className="text-[9px] text-orange-200/30">本月</span>
            </div>
            {hero ? (
              <div key={hero.id} className="mt-2" style={{ animation: "yj-rise .5s ease" }}>
                <div className="flex items-center gap-3">
                  <span
                    className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-lg font-semibold text-white ring-1 ring-orange-300/40"
                    style={{ background: heroTint(hero.avatar_seed) }}
                  >
                    {hero.name.slice(0, 1)}
                  </span>
                  <div className="min-w-0">
                    <p className="truncate text-base font-semibold text-white">{hero.name}</p>
                    <p className="text-[10px] tracking-widest text-orange-300/70">{hero.role_label}</p>
                  </div>
                  <div className="ml-auto text-right">
                    <p className="yj-num text-2xl font-bold text-orange-300">{hero.stat_value}</p>
                    <p className="text-[9px] text-orange-200/35">{hero.stat_label}</p>
                  </div>
                </div>
                <p className="mt-1.5 line-clamp-2 border-l border-orange-400/25 pl-2.5 text-[11px] leading-5 text-orange-50/60">
                  {hero.deed}
                </p>
              </div>
            ) : (
              <p className="mt-3 text-[11px] leading-5 text-orange-100/30">
                这个月还没有人上榜。等第一句话被说出来，英雄榜就会亮。
              </p>
            )}
          </div>

          {/* AI 值班播报员：右下角，语音 + 文字同步 */}
          <div className="shrink-0 rounded-xl border border-orange-400/30 bg-[#160c07]/92 p-3 shadow-[0_0_40px_-18px_rgba(255,122,69,.8)]">
            <div className="flex items-center gap-2">
              <span className="flex h-5 w-5 items-center justify-center rounded-full bg-orange-500/20 text-[10px] text-orange-300">
                ▶
              </span>
              <p className="text-[10px] tracking-[0.3em] text-orange-300/70">AI 值班播报</p>
              <span className="ml-auto text-[9px] text-orange-200/30">{broadcastAi ? "AI 实时生成" : "规则底稿"}</span>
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
                  className="rounded-full border border-orange-400/40 px-2 py-0.5 text-[10px] text-orange-200 hover:bg-orange-400/15"
                >
                  {speakingId === "broadcast" ? "⏹" : "🔊"}
                </button>
              )}
            </div>
            <p
              data-testid="dashboard-broadcast"
              className="mt-1.5 min-h-[3.5rem] text-[11px] leading-5 text-orange-50/85 line-clamp-4"
            >
              {typed}
              <span className="ml-0.5 inline-block h-3 w-1 animate-pulse bg-orange-400 align-middle" />
            </p>
          </div>
        </section>
      </div>

      <footer className="fixed inset-x-0 bottom-0 z-20 overflow-hidden border-t border-cyan-400/10 bg-[#030b13]/92 py-1.5">
        <div className="flex w-[200%]" style={{ animation: "yj-marquee 42s linear infinite" }}>
          {[0, 1].map((copy) => (
            <p key={copy} className="w-1/2 whitespace-nowrap px-8 text-[12px] tracking-wide text-cyan-100/50">
              <span className="mr-2 text-orange-400">◆</span>
              {data?.quote ?? "正在整理社区治理金句……"}
              <span className="mx-8 text-cyan-400/15">|</span>
              本月 {data?.stats.month_messages ?? 0} 条真实发言
              <span className="mx-8 text-cyan-400/15">|</span>
              议见，直到谈拢。
            </p>
          ))}
        </div>
      </footer>
    </main>
  );
}
