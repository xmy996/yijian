"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";

interface BehaviorNudge {
  kind: string;
  severity: "low" | "medium" | "high";
  title: string;
  detail: string;
  suggested_line: string;
  evidence: string[];
}

interface BundleRow {
  id: string;
  bundle_label: string;
  stats?: {
    total: number;
    acceptable: number;
    discussable: number;
    unacceptable: number;
  };
}

const STAGE_LABEL: Record<string, string> = {
  DRAFT: "草稿",
  FRAMING: "梳理分歧",
  POSITIONING: "亮立场",
  HYBRIDIZING: "方案讨论",
  CONSOLIDATING: "确认共识",
  PAUSED: "休会中",
  PAUSED_REPORT: "阶段报告",
  CLOSED: "已结案",
};

const STAGE_HINT: Record<string, string> = {
  DRAFT: "先补事实和关切，再拆分歧；不知道怎么开口，去议小伴私聊。",
  FRAMING: "把分歧拆成「要不要做 / 怎么做 / 谁承担」三层。",
  POSITIONING: "每人亮出主张、理由和可接受边界；立场卡必须本人确认。",
  HYBRIDIZING: "看方案包、做盲评、记录条件交换。",
  CONSOLIDATING: "逐项确认谈拢卡；未采纳的少数意见必须保留。",
  PAUSED: "休会中，先补缺失的信息。",
  PAUSED_REPORT: "阶段报告已生成，补齐信息后可重启。",
  CLOSED: "已结案，可到履约台账查看任务兑现。",
};

const STAGE_TASKS: Record<string, string[]> = {
  DRAFT: ["补事实和关切", "确认模板与参与方"],
  FRAMING: ["补充事实", "表达初步关切", "对齐三层分歧"],
  POSITIONING: ["提交立场卡（主张+理由+边界）", "完成至少一轮交叉质询"],
  HYBRIDIZING: ["查看方案包", "完成盲评", "记录条件交换"],
  CONSOLIDATING: ["逐项确认谈拢卡", "保留未采纳少数意见"],
  PAUSED: ["补充缺失信息", "等待主持人复会"],
  PAUSED_REPORT: ["先看阶段分歧报告", "补齐信息后申请重启"],
  CLOSED: ["按谈拢卡履约", "查看任务兑现"],
};

interface NeutralSummary {
  title: string;
  common_ground: string;
  compromise: string;
  sides: Array<{ label: string; need: string; concern: string }>;
}

function parseBridgeSummary(payload: unknown): NeutralSummary | null {
  if (!payload || typeof payload !== "object") return null;
  const record = payload as Record<string, unknown>;
  if (record.kind !== "bridge_summary") return null;
  const summary = (record.summary ?? {}) as Record<string, unknown>;
  const toSide = (value: unknown, fallback: string) => {
    const side = (value ?? {}) as Record<string, unknown>;
    return {
      label: typeof side.label === "string" ? side.label : fallback,
      need: typeof side.need === "string" ? side.need : "被认真听见",
      concern: typeof side.concern === "string" ? side.concern : "自己的意见被忽略",
    };
  };
  return {
    title: typeof summary.title === "string" ? summary.title : "把话说开：这件事其实卡在哪",
    common_ground: typeof summary.common_ground === "string" ? summary.common_ground : "",
    compromise: typeof summary.compromise === "string" ? summary.compromise : "",
    sides: [toSide(summary.side_a, "更谨慎的一方"), toSide(summary.side_b, "更想推进的一方")],
  };
}

const MOVED_TOOLS: Array<{ key: string; label: string; hint: string }> = [
  { key: "fidelity", label: "任务 / 履约台账", hint: "承诺项、截止时间、兑现率" },
  { key: "compliance", label: "合规自查", hint: "双过半、比价、留痕红线" },
  { key: "precedent", label: "判例参考", hint: "本小区已核实判例与全国案例" },
  { key: "kb", label: "政策依据", hint: "规范层 / 案例层 / 程序层" },
];

/**
 * 第六十六阶段：议题群右栏「议题上下文」。
 * 从公屏移出的方案支持度、行为智能提醒、阶段任务、任务/履约/合规/判例提示
 * 全部收进这里，默认折叠、按需展开；行为提醒必须由用户确认才会发到群里。
 */
export function IssueContextPanel({
  issueId,
  stage,
  templateType,
  pendingCount = 0,
  onOpenTool,
  onOpenCompanion,
}: {
  issueId: string;
  stage: string | null;
  templateType?: string | null;
  pendingCount?: number;
  onOpenTool: (tool: string) => void;
  onOpenCompanion: () => void;
}) {
  const [nudges, setNudges] = useState<BehaviorNudge[]>([]);
  const [behaviorLoaded, setBehaviorLoaded] = useState(false);
  const [busyKind, setBusyKind] = useState<string | null>(null);
  const [behaviorNotice, setBehaviorNotice] = useState<string | null>(null);
  const [bundles, setBundles] = useState<BundleRow[]>([]);
  const [neutralSummary, setNeutralSummary] = useState<NeutralSummary | null>(null);

  useEffect(() => {
    let active = true;
    fetch(`/api/issues/${issueId}/behavior`, { cache: "no-store" })
      .then(async (response) => (response.ok ? ((await response.json()) as { nudges?: BehaviorNudge[] }) : null))
      .then((payload) => {
        if (active && payload) setNudges(payload.nudges ?? []);
      })
      .catch(() => null)
      .finally(() => {
        if (active) setBehaviorLoaded(true);
      });
    fetch(`/api/issues/${issueId}/bundles`, { cache: "no-store" })
      .then(async (response) => (response.ok ? ((await response.json()) as { bundles?: BundleRow[] }) : null))
      .then((payload) => {
        if (active && payload) setBundles(payload.bundles ?? []);
      })
      .catch(() => null);
    fetch(`/api/issues/${issueId}/messages?limit=100`, { cache: "no-store" })
      .then(async (response) =>
        response.ok
          ? ((await response.json()) as { messages?: Array<{ payload?: unknown; created_at?: string }> })
          : null
      )
      .then((payload) => {
        if (!active || !payload?.messages) return;
        let latest: NeutralSummary | null = null;
        for (const row of payload.messages) {
          const parsed = parseBridgeSummary(row.payload);
          if (parsed) latest = parsed;
        }
        setNeutralSummary(latest);
      })
      .catch(() => null);
    return () => {
      active = false;
    };
  }, [issueId]);

  const applyNudge = useCallback(
    async (nudge: BehaviorNudge) => {
      if (busyKind) return;
      setBusyKind(nudge.kind);
      setBehaviorNotice(null);
      try {
        const response = await fetch(`/api/issues/${issueId}/behavior`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ kind: nudge.kind }),
        });
        const payload = (await response.json()) as { ok?: boolean; message?: string; error?: string };
        if (!response.ok) throw new Error(payload.message ?? payload.error ?? "发送失败");
        setNudges((prev) => prev.filter((item) => item.kind !== nudge.kind));
        setBehaviorNotice("已确认，小议已经把这句话发到群里了。");
      } catch (reason) {
        setBehaviorNotice(reason instanceof Error ? reason.message : "发送失败");
      } finally {
        setBusyKind(null);
      }
    },
    [busyKind, issueId]
  );

  const nextNudge = nudges[0] ?? null;
  const stageLabel = stage ? STAGE_LABEL[stage] ?? stage : "加载中";
  const hint = stage ? STAGE_HINT[stage] ?? "按阶段指引继续推进。" : "加载中…";
  const stageTasks = stage ? STAGE_TASKS[stage] ?? [] : [];

  return (
    <div data-testid="issue-context-panel" className="space-y-4">
      <section className="rounded-xl bg-stone-50 px-2.5 py-2" data-testid="issue-context-summary">
        <p className="text-[10px] tracking-wide text-stone-400">当前摘要</p>
        <p className="mt-0.5 text-xs font-semibold text-stone-800">
          {stageLabel} · 待你处理 {Math.max(0, pendingCount)} 项
        </p>
        {templateType ? <p className="mt-0.5 text-[10px] text-stone-400">{templateType}</p> : null}
      </section>

      <section className="rounded-xl bg-stone-50 px-2.5 py-2" data-testid="issue-stage-tasks">
        <p className="text-[10px] tracking-wide text-stone-400">本阶段任务</p>
        <p className="mt-0.5 text-xs font-semibold text-stone-800">{stageLabel}</p>
        <p className="mt-1 text-[11px] leading-5 text-stone-500">{hint}</p>
        {stageTasks.length > 0 && (
          <ul className="mt-1.5 space-y-1">
            {stageTasks.map((task) => (
              <li key={task} className="flex items-start gap-1.5 text-[11px] leading-4 text-stone-600">
                <span className="mt-[3px] h-1.5 w-1.5 shrink-0 rounded-full bg-orange-400" aria-hidden="true" />
                {task}
              </li>
            ))}
          </ul>
        )}
      </section>

      <details data-testid="issue-neutral-summary" className="rounded-xl border border-teal-100 bg-teal-50/40 px-2.5 py-2">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-xs font-medium text-stone-700">
          <span>议见翻译官 · 中立总结</span>
          <span className="text-[10px] text-teal-700/70">{neutralSummary ? "已生成" : "暂无"}</span>
        </summary>
        {neutralSummary ? (
          <div className="mt-2 rounded-lg bg-white p-2 ring-1 ring-teal-100">
            <p className="text-[11px] font-medium text-stone-800">{neutralSummary.title}</p>
            <div className="mt-1.5 space-y-1">
              {neutralSummary.sides.map((side, index) => (
                <p key={index} className="text-[10px] leading-4 text-stone-600">
                  <span className="font-medium text-teal-800">{side.label}</span>：需要 {side.need}；担心 {side.concern}
                </p>
              ))}
            </div>
            {neutralSummary.common_ground && (
              <p className="mt-1 text-[10px] leading-4 text-stone-600">
                <span className="text-teal-800">共同点：</span>
                {neutralSummary.common_ground}
              </p>
            )}
            {neutralSummary.compromise && (
              <p className="mt-0.5 text-[10px] leading-4 text-stone-600">
                <span className="text-orange-700">折中建议：</span>
                {neutralSummary.compromise}
              </p>
            )}
            <p className="mt-1 text-[9px] leading-4 text-stone-400">只整理公开表达，不代表任何一方已经同意。</p>
          </div>
        ) : (
          <p className="mt-1.5 text-[11px] text-stone-400">群里出现两种以上明显担心时，小议会整理到这里，不占公屏。</p>
        )}
      </details>

      <details data-testid="issue-behavior-panel" className="rounded-xl border border-amber-100 bg-amber-50/40 px-2.5 py-2">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-xs font-medium text-stone-700">
          <span>议小伴私下提醒</span>
          <span className="text-[10px] text-amber-700/70">{nextNudge ? "有 1 条待确认" : "暂无"}</span>
        </summary>
        <p className="mt-1.5 text-[10px] leading-4 text-stone-500">
          行为智能默认只在私聊里提醒，不主动占公屏；只有你点确认，才会以小议身份发到群里。
        </p>
        {!behaviorLoaded && <p className="mt-1.5 text-[11px] text-stone-400">正在听群里的气氛…</p>}
        {behaviorLoaded && !nextNudge && (
          <p className="mt-1.5 text-[11px] text-stone-400">群里目前没有需要台阶的信号，保持安静不打扰。</p>
        )}
        {nextNudge && (
          <div className="mt-2 rounded-lg bg-white p-2 ring-1 ring-amber-100">
            <p className="text-[11px] font-medium text-stone-800">{nextNudge.title}</p>
            <p className="mt-0.5 text-[10px] leading-4 text-stone-500">{nextNudge.detail}</p>
            <p className="mt-1.5 rounded-md bg-amber-50 px-2 py-1 text-[11px] leading-4 text-stone-700">
              {nextNudge.suggested_line}
            </p>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              <button
                type="button"
                disabled={busyKind === nextNudge.kind}
                data-testid="issue-behavior-confirm"
                onClick={() => void applyNudge(nextNudge)}
                className="rounded-full bg-amber-600 px-2.5 py-1 text-[10px] font-medium text-white disabled:bg-stone-300"
              >
                {busyKind === nextNudge.kind ? "发送中…" : "让小议发到群里"}
              </button>
              <button
                type="button"
                onClick={onOpenCompanion}
                className="rounded-full border border-stone-200 bg-white px-2.5 py-1 text-[10px] text-stone-600"
              >
                去议小伴私聊
              </button>
            </div>
          </div>
        )}
        {behaviorNotice && <p className="mt-1.5 text-[10px] text-amber-800">{behaviorNotice}</p>}
      </details>

      <details data-testid="issue-bundles-panel" className="rounded-xl border border-stone-200 bg-white px-2.5 py-2">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-xs font-medium text-stone-700">
          <span>方案支持度</span>
          <span className="text-[10px] text-stone-400">{bundles.length} 个方案包</span>
        </summary>
        {bundles.length === 0 ? (
          <p className="mt-1.5 text-[11px] text-stone-400">还没有方案包；到方案阶段后会出现支持度条。</p>
        ) : (
          <div className="mt-2 space-y-2">
            {bundles.map((bundle) => {
              const stats = bundle.stats;
              const total = stats?.total ?? 0;
              return (
                <div key={bundle.id}>
                  <div className="flex items-center justify-between gap-2 text-[10px]">
                    <span className="truncate text-stone-600">{bundle.bundle_label}</span>
                    <span className="shrink-0 text-stone-400">
                      {stats && total > 0 ? `${total} 人已评` : "盲评后可见"}
                    </span>
                  </div>
                  <div className="mt-1 flex h-1.5 overflow-hidden rounded-full bg-stone-100">
                    {stats && total > 0 ? (
                      <>
                        <span className="bg-emerald-500" style={{ width: `${(stats.acceptable / total) * 100}%` }} />
                        <span className="bg-amber-400" style={{ width: `${(stats.discussable / total) * 100}%` }} />
                        <span className="bg-rose-400" style={{ width: `${(stats.unacceptable / total) * 100}%` }} />
                      </>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </details>

      <details data-testid="issue-tools-moved" className="rounded-xl border border-stone-200 bg-white px-2.5 py-2">
        <summary className="cursor-pointer text-xs font-medium text-stone-700">
          任务 / 履约 / 合规 / 判例（收进议小伴）
        </summary>
        <p className="mt-1.5 text-[10px] leading-4 text-stone-400">
          这些提示不再刷在聊天流里；需要时点一下，由议小伴在私聊里带你去查。
        </p>
        <div className="mt-2 grid gap-1.5">
          {MOVED_TOOLS.map((tool) => (
            <button
              key={tool.key}
              type="button"
              data-testid={`issue-tool-${tool.key}`}
              onClick={() => onOpenTool(tool.key)}
              className="rounded-lg border border-stone-200 bg-stone-50/60 px-2.5 py-1.5 text-left transition hover:border-orange-300 hover:bg-orange-50/40"
            >
              <span className="block text-[11px] font-medium text-stone-700">{tool.label}</span>
              <span className="block text-[10px] text-stone-400">{tool.hint}</span>
            </button>
          ))}
        </div>
      </details>

      <Link
        href={`/issue/${issueId}/room`}
        className="block rounded-xl border border-orange-200 bg-orange-50/60 px-2.5 py-2 text-xs text-orange-800 hover:bg-orange-100"
      >
        打开完整议题页（兼容旧路由）→
      </Link>
      <p className="text-[10px] leading-4 text-stone-400">
        阶段机、RLS、合规指纹、判例库、履约台账等治理引擎全部保留为后台能力，只换入口不删能力。
      </p>
    </div>
  );
}
