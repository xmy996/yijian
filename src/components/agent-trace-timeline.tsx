"use client";

import { useEffect, useState } from "react";
import {
  HANDOFF_AGENT_LABELS,
  TRIGGER_LABELS,
  type Handoff,
  type HandoffAgent,
  type HandoffStatus,
} from "@/lib/agent-handoff";

interface TraceStep {
  id: string;
  seq: number;
  from: HandoffAgent;
  to: HandoffAgent;
  triggerEvent: string;
  reason: string;
  status: HandoffStatus;
  time: string;
}

const STATUS_META: Record<HandoffStatus, { label: string; className: string }> = {
  pending: { label: "待确认", className: "bg-amber-100 text-amber-900" },
  confirmed: { label: "已确认", className: "bg-teal-100 text-teal-900" },
  executed: { label: "已执行", className: "bg-emerald-100 text-emerald-900" },
  rejected: { label: "已拒绝", className: "bg-rose-100 text-rose-900" },
  skipped: { label: "已跳过", className: "bg-stone-100 text-stone-500" },
};

const DEMO_STEPS: TraceStep[] = [
  {
    id: "demo-1",
    seq: 1,
    from: "human",
    to: "xiaoyi",
    triggerEvent: "issue_launch_requested",
    reason: "居民提出议题线索，交给小议整理",
    status: "executed",
    time: "09:12",
  },
  {
    id: "demo-2",
    seq: 2,
    from: "xiaoyi",
    to: "knowledge",
    triggerEvent: "precedent_lookup_done",
    reason: "查同类判例与规范依据，均带来源锚点",
    status: "executed",
    time: "09:13",
  },
  {
    id: "demo-3",
    seq: 3,
    from: "compliance",
    to: "xiaoyi",
    triggerEvent: "redline_blocked_before_close",
    reason: "结案前红线拦截，提示暂缓结案并核实程序",
    status: "executed",
    time: "09:18",
  },
  {
    id: "demo-4",
    seq: 4,
    from: "director",
    to: "human",
    triggerEvent: "task_overdue_detected",
    reason: "履约发现逾期，主任生成催办卡待确认",
    status: "pending",
    time: "09:20",
  },
];

function formatTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
}

function toTraceStep(handoff: Handoff): TraceStep {
  return {
    id: handoff.id,
    seq: handoff.seq,
    from: handoff.from_agent,
    to: handoff.to_agent,
    triggerEvent: handoff.trigger_event,
    reason: handoff.reason,
    status: handoff.status,
    time: formatTime(handoff.created_at),
  };
}

export function AgentTraceTimeline({ issueId }: { issueId?: string }) {
  const [steps, setSteps] = useState<TraceStep[]>([]);
  const [isDemo, setIsDemo] = useState(true);
  const [loading, setLoading] = useState(Boolean(issueId));

  useEffect(() => {
    if (!issueId) {
      setSteps(DEMO_STEPS);
      setIsDemo(true);
      setLoading(false);
      return;
    }
    let active = true;
    setLoading(true);
    void fetch(`/api/issues/${issueId}/handoffs`, { cache: "no-store" })
      .then(async (response) => (response.ok ? ((await response.json()) as { handoffs?: Handoff[] }) : null))
      .then((payload) => {
        if (!active) return;
        const rows = Array.isArray(payload?.handoffs) ? payload.handoffs : [];
        if (rows.length > 0) {
          setSteps(rows.map(toTraceStep));
          setIsDemo(false);
        } else {
          setSteps(DEMO_STEPS);
          setIsDemo(true);
        }
      })
      .catch(() => {
        if (!active) return;
        setSteps(DEMO_STEPS);
        setIsDemo(true);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [issueId]);

  return (
    <section data-testid="agent-trace-timeline" className="rounded-xl border border-orange-100 bg-orange-50/30 p-2.5">
      <div className="flex flex-wrap items-start justify-between gap-1">
        <h3 className="min-w-0 flex-1 break-words text-[11px] font-semibold text-stone-800">多智能体协同轨迹</h3>
        <span
          data-testid="agent-trace-source"
          className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] ${
            isDemo ? "bg-orange-100 text-orange-800" : "bg-teal-100 text-teal-900"
          }`}
        >
          {isDemo ? "演示记录" : "真实记录"}
        </span>
      </div>

      {loading ? (
        <p className="mt-2 text-[10px] leading-4 text-stone-400">正在加载协同轨迹…</p>
      ) : (
        <ol className="mt-2 space-y-2">
          {steps.map((step) => {
            const status = STATUS_META[step.status] ?? STATUS_META.pending;
            return (
              <li key={step.id} className="rounded-lg bg-white px-2.5 py-2">
                <div className="flex flex-wrap items-center gap-1 text-[10px]">
                  <span className="rounded-full bg-[#123f3b] px-1.5 py-0.5 text-white">步骤 {step.seq}</span>
                  <span className="rounded-full bg-teal-50 px-1.5 py-0.5 font-medium text-teal-900">
                    {HANDOFF_AGENT_LABELS[step.from] ?? step.from} → {HANDOFF_AGENT_LABELS[step.to] ?? step.to}
                  </span>
                  <span className="rounded-full bg-stone-100 px-1.5 py-0.5 text-stone-600">
                    {TRIGGER_LABELS[step.triggerEvent] ?? step.triggerEvent}
                  </span>
                  <span className={`rounded-full px-1.5 py-0.5 ${status.className}`}>{status.label}</span>
                  <span className="ml-auto text-stone-400">{step.time}</span>
                </div>
                <p className="mt-1 break-words text-[10px] leading-4 text-stone-600">{step.reason}</p>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
