"use client";

import { CASE_STEP_LABELS, nextStepForIntent, type GuestCase } from "@/lib/service-case";
import { getWaiterProfile, type WaiterId } from "@/lib/agent-persona";

export interface CaseTicketProps {
  caseInfo: GuestCase;
  /** 服务员接力轨迹，例如 ["议管家", "小议"]；不传则按当前服务员推导 */
  trail?: string[];
  nextLabel?: string;
  onNext?: () => void;
  compact?: boolean;
}

const WAITER_TRAIL: Record<WaiterId, string> = {
  concierge: "议管家",
  xiaoyi: "小议",
  companion: "议小伴",
  director: "主任智能体",
  knowledge: "知识判例智能体",
  compliance: "合规证据智能体",
  fidelity: "履约执行智能体",
};

/**
 * 委托单卡片（只读展示 + 可选的下一步按钮）。
 * 只展示本地委托信息，不写入任何社区业务表。
 */
export function CaseTicket({ caseInfo, trail, nextLabel, onNext, compact = false }: CaseTicketProps) {
  const waiter = getWaiterProfile(caseInfo.last_waiter);
  const steps = trail && trail.length > 0 ? trail : ["议管家", WAITER_TRAIL[caseInfo.last_waiter]];
  const next = nextLabel ?? nextStepForIntent(caseInfo.intent);

  return (
    <section
      data-testid="case-ticket"
      className={`rounded-2xl border border-orange-200 bg-orange-50/60 ${
        compact ? "px-2.5 py-2" : "px-3 py-2.5"
      }`}
    >
      <div className="flex items-start justify-between gap-2">
        <p className="text-[10px] font-medium tracking-wide text-orange-700">当前委托</p>
        <span data-testid="case-step" className="rounded-full bg-white px-1.5 py-0.5 text-[9px] text-orange-800">
          {CASE_STEP_LABELS[caseInfo.step]}
        </span>
      </div>
      <p
        data-testid="case-title"
        className={`mt-1 font-medium text-stone-800 ${compact ? "text-[12px] leading-5" : "text-[13px] leading-5"}`}
      >
        {caseInfo.title}
      </p>
      <p className="mt-1 text-[11px] leading-5 text-stone-600">
        当前服务员：{waiter.name}（{waiter.post}）
      </p>
      <p data-testid="case-next" className="mt-0.5 text-[11px] leading-5 text-stone-600">
        下一步：{next}
      </p>
      <div className="mt-1.5 flex flex-wrap items-center gap-1">
        {steps.map((step, index) => (
          <span key={`${step}-${index}`} className="flex items-center gap-1">
            {index > 0 && <span className="text-[9px] text-orange-300">→</span>}
            <span className="rounded-full bg-white px-1.5 py-0.5 text-[9px] text-stone-600 ring-1 ring-orange-100">
              {step}
            </span>
          </span>
        ))}
      </div>
      {onNext && (
        <button
          type="button"
          data-testid="case-next-action"
          onClick={onNext}
          className="mt-2 rounded-full bg-[#FF7A45] px-3 py-1.5 text-[11px] font-medium text-white transition hover:bg-[#ff8a5c]"
        >
          {next}
        </button>
      )}
      <p className="mt-1.5 text-[9px] leading-4 text-stone-400">
        委托只记在这台设备上，不会写入社区记录；创建议题与表态要登记后由你确认。
      </p>
    </section>
  );
}
