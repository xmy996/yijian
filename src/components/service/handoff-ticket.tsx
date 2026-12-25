"use client";

import { useEffect, useState } from "react";
import { HANDOFF_AGENT_LABELS, TRIGGER_LABELS, type Handoff } from "@/lib/agent-handoff";
import { getWaiterProfile } from "@/lib/agent-persona";
import type { ServiceHandoff } from "@/lib/service-relay";

const STATUS_LABELS: Record<string, string> = {
  pending: "待确认",
  confirmed: "已确认",
  executed: "已执行",
  rejected: "已拒绝",
  skipped: "已跳过",
};

export interface HandoffTicketProps {
  issueId?: string;
  /** 已拿到的交接记录；传入后不再请求接口 */
  items?: Handoff[];
  /** 服务窗本次会话的交接票（没有议题时不落库，只在这里展示） */
  relay?: ServiceHandoff | null;
}

/**
 * 交接票：展示「议管家 → 小议」以及议题已有的交接记录。
 * 纯只读，不修改服务端数据。
 */
export function HandoffTicket({ issueId, items, relay }: HandoffTicketProps) {
  const [rows, setRows] = useState<Handoff[]>(items ?? []);
  const [state, setState] = useState<"idle" | "loading" | "empty" | "error">(items || relay ? "idle" : "loading");

  useEffect(() => {
    if (relay) {
      setState("idle");
      return;
    }
    if (items) {
      setRows(items);
      return;
    }
    if (!issueId) {
      setState("empty");
      return;
    }
    let active = true;
    setState("loading");
    void fetch(`/api/issues/${issueId}/handoffs`, { cache: "no-store" })
      .then(async (response) => (response.ok ? ((await response.json()) as { handoffs?: Handoff[] }) : null))
      .then((payload) => {
        if (!active) return;
        const list = Array.isArray(payload?.handoffs) ? payload?.handoffs ?? [] : [];
        setRows(list);
        setState(list.length > 0 ? "idle" : "empty");
      })
      .catch(() => {
        if (active) setState("error");
      });
    return () => {
      active = false;
    };
  }, [issueId, items, relay]);

  if (relay) {
    return (
      <section
        data-testid="handoff-ticket"
        data-relay="true"
        className="rounded-2xl border border-teal-200 bg-teal-50/60 px-3 py-2.5"
      >
        <p className="text-[10px] font-medium tracking-wide text-teal-800">交接票 · 本次服务窗</p>
        <p data-testid="handoff-ticket-relay" className="mt-1 text-[11px] leading-5 text-stone-800">
          <span className="font-medium">{getWaiterProfile(relay.from).name}</span>
          <span className="mx-1 text-stone-400">→</span>
          <span className="font-medium">{getWaiterProfile(relay.to).name}</span>
          <span className="mx-1 rounded-full bg-white px-1.5 py-0.5 text-[9px] text-teal-800 ring-1 ring-teal-200">
            {TRIGGER_LABELS[relay.trigger] ?? relay.trigger}
          </span>
        </p>
        <p data-testid="handoff-ticket-summary" className="mt-1 text-[11px] leading-5 text-stone-600">
          {relay.summary}
        </p>
        <p className="mt-1 text-[10px] leading-4 text-stone-500">
          下一步：{relay.next_action.label}
          {relay.handoff_id ? "（已登记到议题协同轨迹）" : "（本次只在服务窗显示，不写社区记录）"}
        </p>
      </section>
    );
  }

  return (
    <section data-testid="handoff-ticket" className="rounded-2xl border border-stone-200 bg-white px-3 py-2.5">
      <p className="text-[10px] font-medium tracking-wide text-stone-500">交接票（只读）</p>
      {state === "loading" && <p className="mt-1 text-[11px] text-stone-400">正在读交接记录…</p>}
      {state === "empty" && (
        <p data-testid="handoff-ticket-empty" className="mt-1 text-[11px] leading-5 text-stone-500">
          还没有交接记录。访客阶段的“议管家 → 小议”会在你登记后出现在这里。
        </p>
      )}
      {state === "error" && (
        <p className="mt-1 text-[11px] leading-5 text-amber-700">暂时读不到交接记录，稍后再试。</p>
      )}
      {rows.length > 0 && (
        <ol className="mt-1.5 space-y-1.5">
          {rows.map((row) => (
            <li
              key={row.id}
              data-testid="handoff-ticket-item"
              className="rounded-xl bg-stone-50 px-2 py-1.5 text-[11px] leading-5 text-stone-700"
            >
              <span className="mr-1 text-[9px] text-stone-400">#{row.seq}</span>
              <span className="font-medium">
                {HANDOFF_AGENT_LABELS[row.from_agent]} → {HANDOFF_AGENT_LABELS[row.to_agent]}
              </span>
              <span className="mx-1 text-stone-300">·</span>
              <span>{TRIGGER_LABELS[row.trigger_event] ?? row.trigger_event}</span>
              <span className="ml-1 rounded-full bg-white px-1.5 py-0.5 text-[9px] text-stone-500 ring-1 ring-stone-200">
                {STATUS_LABELS[row.status] ?? row.status}
              </span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
