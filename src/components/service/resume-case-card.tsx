"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { XiaoyiFace } from "@/components/room/xiaoyi-mascot";
import {
  clearGuestCase,
  clearResumeCase,
  readResumeCase,
  type ResumePayload,
} from "@/lib/service-case";
import { browserUiActionEnv, runUiAction, type UiAction } from "@/lib/ui-actions";

/** 不同委托意图对应的“接着办”动作，全部走 ui-actions 白名单 */
export function resumeActions(intent: ResumePayload["intent"]): UiAction[] {
  switch (intent) {
    case "report_issue":
      return [
        { kind: "scroll_to", target: "new-issue" },
        { kind: "highlight", target: "new-issue" },
      ];
    case "view_public_issues":
      return [{ kind: "navigate", href: "/#lobby-public-issues" }];
    case "try_demo":
      return [{ kind: "navigate", href: "/demo" }];
    default:
      return [{ kind: "navigate", href: "/messages?c=community" }];
  }
}

export interface ResumeCaseCardProps {
  className?: string;
}

/**
 * 小议接手卡：访客在门厅说的事，登录后在消息页顶部由小议接住。
 * 只做交接展示与一次性的下一步，不创建议题、不表态。
 */
export function ResumeCaseCard({ className = "" }: ResumeCaseCardProps) {
  const router = useRouter();
  const [payload, setPayload] = useState<ResumePayload | null>(null);

  useEffect(() => {
    const resume = readResumeCase();
    if (resume) setPayload(resume);
  }, []);

  if (!payload) return null;

  const finish = () => {
    clearResumeCase();
    clearGuestCase();
    setPayload(null);
  };

  const onContinue = () => {
    const env = browserUiActionEnv();
    for (const action of resumeActions(payload.intent)) {
      if (action.kind === "navigate") {
        router.push(action.href);
        break;
      }
      runUiAction(action, env);
    }
    finish();
  };

  return (
    <section
      data-testid="resume-case-card"
      className={`flex items-start gap-2.5 rounded-2xl border border-teal-200 bg-teal-50/70 px-3 py-2.5 ${className}`}
    >
      <span className="shrink-0 rounded-xl bg-white p-0.5 ring-1 ring-teal-200">
        <XiaoyiFace size={30} state="speaking" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-[10px] font-medium tracking-wide text-teal-800">小议 · 接手</p>
        <p data-testid="resume-case-text" className="mt-0.5 text-[12px] leading-5 text-stone-800">
          议管家记下你在关注【{payload.title}】，我接手了。
        </p>
        {payload.summary && payload.summary !== payload.title && (
          <p className="mt-0.5 text-[11px] leading-4 text-stone-500">{payload.summary}</p>
        )}
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            data-testid="resume-continue"
            onClick={onContinue}
            className="rounded-full bg-teal-700 px-3 py-1.5 text-[11px] font-medium text-white transition hover:bg-teal-800"
          >
            接着办
          </button>
          <button
            type="button"
            data-testid="resume-dismiss"
            onClick={finish}
            className="rounded-full border border-stone-200 bg-white px-3 py-1.5 text-[11px] text-stone-600 transition hover:border-stone-300"
          >
            先不用
          </button>
        </div>
      </div>
    </section>
  );
}
