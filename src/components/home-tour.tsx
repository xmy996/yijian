"use client";

import { useCallback, useEffect, useState } from "react";

const TOUR_KEY = "yijian.guide-tour.v1";

interface TourStep {
  target: string;
  title: string;
  detail: string;
}

/** 三步新手引导：只管“先干什么”，不解释产品理念 */
const STEPS: TourStep[] = [
  {
    target: '[data-testid="home-location-switch"]',
    title: "先告诉我你住哪？",
    detail: "点右上角「切换小区」，选好小区和楼栋，我才能把你们楼里的事和用过的钱找给你。",
  },
  {
    target: '[data-testid="home-todo"]',
    title: "这里会告诉你每天该干嘛。",
    detail: "每天先看这张卡：几个议题等你表态、几个任务待处理，一眼就知道今天该做什么。",
  },
  {
    target: '[data-testid="home-goto-square"]',
    title: "有不满？去这里开个会。",
    detail: "议题广场是所有议事的入口。选个模板、写清事实和诉求，就能发起第一场业主大会。",
  },
];

interface Rect {
  left: number;
  top: number;
  width: number;
  height: number;
}

function measure(selector: string): Rect | null {
  const element = document.querySelector(selector);
  if (!element) return null;
  const box = element.getBoundingClientRect();
  if (box.width === 0 && box.height === 0) return null;
  return { left: box.left, top: box.top, width: box.width, height: box.height };
}

export function HomeTour() {
  const [stepIndex, setStepIndex] = useState(0);
  const [rect, setRect] = useState<Rect | null>(null);
  const [active, setActive] = useState(false);
  const [ready, setReady] = useState(false);

  // 首次进入首页才启动；等首页数据渲染完再开始，避免框错位置
  useEffect(() => {
    try {
      if (window.localStorage.getItem(TOUR_KEY) === "done") return;
    } catch {
      return;
    }
    let attempts = 0;
    const timer = window.setInterval(() => {
      attempts += 1;
      const allReady = STEPS.every((step) => document.querySelector(step.target));
      if (allReady || attempts > 25) {
        window.clearInterval(timer);
        if (!allReady) return;
        setReady(true);
        setActive(true);
        document.body.classList.add("yj-tour-active");
      }
    }, 240);
    return () => {
      window.clearInterval(timer);
      document.body.classList.remove("yj-tour-active");
    };
  }, []);

  const finish = useCallback(() => {
    try {
      window.localStorage.setItem(TOUR_KEY, "done");
    } catch {
      // 存储不可用时本次仍然关闭
    }
    document.body.classList.remove("yj-tour-active");
    setActive(false);
  }, []);

  // 滚动到目标并测量；滚动 / 缩放后重新对齐
  useEffect(() => {
    if (!active) return;
    const step = STEPS[stepIndex];
    const element = document.querySelector(step.target);
    element?.scrollIntoView({ block: "center", behavior: "smooth" });
    const sync = () => setRect(measure(step.target));
    const first = window.setTimeout(sync, 360);
    sync();
    window.addEventListener("resize", sync);
    window.addEventListener("scroll", sync, { passive: true });
    return () => {
      window.clearTimeout(first);
      window.removeEventListener("resize", sync);
      window.removeEventListener("scroll", sync);
    };
  }, [active, stepIndex]);

  if (!active || !ready) return null;

  const step = STEPS[stepIndex];
  const last = stepIndex === STEPS.length - 1;
  const bubbleWidth = 320;
  const viewportWidth = typeof window === "undefined" ? 1024 : window.innerWidth;
  const viewportHeight = typeof window === "undefined" ? 768 : window.innerHeight;
  const left = rect ? Math.min(Math.max(12, rect.left), Math.max(12, viewportWidth - bubbleWidth - 12)) : 12;
  const placeAbove = rect ? rect.top > viewportHeight - 240 : false;
  const bubbleStyle = rect
    ? placeAbove
      ? { left, top: Math.max(12, rect.top - 190) }
      : { left, top: Math.min(viewportHeight - 200, rect.top + rect.height + 14) }
    : { left: 12, top: viewportHeight - 220 };

  return (
    <div
      data-testid="home-tour"
      className="fixed inset-0 z-[90]"
      role="dialog"
      aria-modal="true"
      aria-label="新手引导"
    >
      {rect && (
        <div
          className="pointer-events-none absolute rounded-2xl ring-4 ring-orange-400/90 transition-all duration-300"
          style={{
            left: rect.left - 6,
            top: rect.top - 6,
            width: rect.width + 12,
            height: rect.height + 12,
            boxShadow: "0 0 0 9999px rgba(28,25,23,0.62)",
          }}
        />
      )}

      <div
        data-testid="home-tour-card"
        className="yj-bubble-in absolute w-[min(92vw,320px)] rounded-3xl bg-white p-4 shadow-[0_24px_50px_-20px_rgba(0,0,0,0.45)] ring-1 ring-orange-100 transition-all duration-300"
        style={bubbleStyle}
      >
        <div className="flex items-center justify-between">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-orange-50 px-2 py-0.5 text-[10px] font-medium text-orange-700">
            <span className="h-1.5 w-1.5 rounded-full bg-orange-500" />
            小议带你走 {stepIndex + 1} / {STEPS.length}
          </span>
          <button
            type="button"
            data-testid="home-tour-skip"
            onClick={finish}
            className="text-[11px] text-stone-400 transition hover:text-stone-600"
          >
            跳过
          </button>
        </div>
        <p className="mt-2 text-[15px] font-semibold leading-6 text-stone-900">{step.title}</p>
        <p className="mt-1 text-[12px] leading-5 text-stone-600">{step.detail}</p>
        <div className="mt-3 flex items-center justify-between">
          <div className="flex items-center gap-1">
            {STEPS.map((item, index) => (
              <span
                key={item.target}
                className={`h-1.5 rounded-full transition-all ${
                  index === stepIndex ? "w-5 bg-orange-500" : "w-1.5 bg-stone-200"
                }`}
              />
            ))}
          </div>
          <div className="flex items-center gap-2">
            {stepIndex > 0 && (
              <button
                type="button"
                onClick={() => setStepIndex((index) => Math.max(0, index - 1))}
                className="rounded-full px-2.5 py-1.5 text-[11px] text-stone-500 transition hover:text-stone-700"
              >
                上一步
              </button>
            )}
            <button
              type="button"
              data-testid="home-tour-next"
              onClick={() => (last ? finish() : setStepIndex((index) => index + 1))}
              className="yj-press rounded-full bg-[#FF7A45] px-4 py-1.5 text-[12px] font-medium text-white shadow-sm transition hover:bg-[#ff8a5c]"
            >
              {last ? "知道了，开始用" : "下一步"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
