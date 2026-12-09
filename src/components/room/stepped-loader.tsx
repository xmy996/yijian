"use client";

import { useEffect, useState } from "react";

/**
 * 带步进动画的骨架屏：AI 真实等待 2—3 秒时，用可读的步骤消除“卡住了”的焦虑。
 * 不伪造结果，只在等待期间展示当前在做什么。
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
      {title && <p className="text-xs font-medium text-orange-900">{title}</p>}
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
      <div className="mt-2 h-1 w-full overflow-hidden rounded-full bg-orange-100">
        <div
          className="h-full rounded-full bg-orange-500 transition-all duration-700"
          style={{ width: `${((index + 1) / steps.length) * 100}%` }}
        />
      </div>
      <div className="mt-2 space-y-1.5">
        <div className="h-2.5 w-3/4 animate-pulse rounded bg-orange-100" />
        <div className="h-2.5 w-1/2 animate-pulse rounded bg-orange-100" />
      </div>
    </div>
  );
}
