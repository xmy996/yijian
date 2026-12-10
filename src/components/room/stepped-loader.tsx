"use client";

import { useEffect, useState } from "react";
import { XiaoyiLoadingFigure } from "@/components/room/xiaoyi-mascot";

/**
 * 带步进动画的骨架屏：AI 真实等待 2—3 秒时，用可读的步骤消除“卡住了”的焦虑。
 * 统一由小议“翻书查阅卷宗”的动画承担等待反馈，不伪造结果。
 */
export function SteppedLoader({ steps, title }: { steps: string[]; title?: string }) {
  const [index, setIndex] = useState(0);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setIndex((current) => Math.min(current + 1, steps.length - 1));
    }, 850);
    return () => window.clearInterval(timer);
  }, [steps.length]);

  return (
    <div data-testid="stepped-loader" className="mt-3 rounded-xl border border-orange-100 bg-orange-50/70 p-3">
      <div className="flex items-center gap-3">
        <XiaoyiLoadingFigure size={62} />
        <div className="min-w-0 flex-1">
          <p className="text-xs font-medium text-orange-900">
            {title ?? "小议正在查阅卷宗……"}
          </p>
          <p className="mt-0.5 text-[11px] leading-4 text-orange-900/60">
            只整理、查依据、做结构化，不替你表态。
          </p>
          <div className="mt-2 h-1 w-full overflow-hidden rounded-full bg-orange-100">
            <div
              className="h-full rounded-full bg-orange-500 transition-all duration-700"
              style={{ width: `${((index + 1) / steps.length) * 100}%` }}
            />
          </div>
        </div>
      </div>
      <ul className="mt-2 space-y-1.5 text-xs">
        {steps.map((step, i) => (
          <li
            key={step}
            className={
              i <= index ? "text-orange-900" : "text-orange-900/35"
            }
          >
            <span className="mr-1.5 inline-block w-3">{i < index ? "✓" : i === index ? "•" : "○"}</span>
            {step}
          </li>
        ))}
      </ul>
      <div className="mt-2 space-y-1.5">
        <div className="h-2.5 w-3/4 animate-pulse rounded bg-orange-100" />
        <div className="h-2.5 w-1/2 animate-pulse rounded bg-orange-100" />
      </div>
    </div>
  );
}
