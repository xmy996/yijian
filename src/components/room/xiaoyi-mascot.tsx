"use client";

import { useEffect, useState } from "react";
import { playHostChime, vibrateHost } from "@/lib/host-chime";

export type MascotState = "idle" | "listening" | "thinking" | "speaking";

/** 小议的情绪表情：由议见厅当前氛围驱动，独立于行为状态 */
export type MascotMood = "calm" | "heated" | "celebrate" | "summarizing";

const STATE_META: Record<MascotState, { label: string; detail: string }> = {
  idle: {
    label: "小议在这儿",
    detail: "点我可以展开。需要整理表达或查依据时，我会帮忙，但不会替你决定。",
  },
  listening: {
    label: "我在听",
    detail: "你慢慢写，不着急。不知道怎么反驳，可以先点“我的议小伴”私下聊聊。",
  },
  thinking: {
    label: "让我翻翻资料",
    detail: "正在整理你的原话或检索知识库；只做结构化和溯源，不评价谁对谁错。",
  },
  speaking: {
    label: "小议提醒",
    detail: "我刚刚在议见厅发了一条提醒。",
  },
};

/** 小议头像：议见厅消息流里与悬浮小人保持一致 */
export function XiaoyiFace({ size = 34, className = "" }: { size?: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      role="img"
      aria-label="小议头像"
      className={`shrink-0 rounded-2xl ${className}`}
    >
      <rect width="64" height="64" rx="18" fill="#fff1e6" />
      <rect x="1" y="1" width="62" height="62" rx="17" fill="none" stroke="#fdba74" strokeOpacity="0.7" />
      <path d="M11 64c1.3-10.6 9.6-15.5 21-15.5S51.7 53.4 53 64Z" fill="#dc2626" />
      <path d="M25 64c0-6.8 3-10.4 7-10.4s7 3.6 7 10.4Z" fill="#fff7ed" />
      <circle cx="32" cy="29" r="11.2" fill="#f7d9c4" />
      <circle cx="21" cy="30" r="2.4" fill="#f7d9c4" />
      <circle cx="43" cy="30" r="2.4" fill="#f7d9c4" />
      <path
        d="M20.8 28c0-8.4 5.1-13.6 11.2-13.6S43.2 19.6 43.2 28c0 1.6-.3 2.9-.8 4-1-5.4-4.5-8.3-10.4-8.3s-9.4 2.9-10.4 8.3c-.5-1.1-.8-2.4-.8-4Z"
        fill="#3b302a"
      />
      <circle cx="27.4" cy="31" r="4.3" fill="#ffffff" fillOpacity="0.3" stroke="#3b302a" strokeWidth="1.6" />
      <circle cx="36.6" cy="31" r="4.3" fill="#ffffff" fillOpacity="0.3" stroke="#3b302a" strokeWidth="1.6" />
      <path d="M31.7 31h1.6" stroke="#3b302a" strokeWidth="1.5" strokeLinecap="round" />
      <circle cx="27.4" cy="31.2" r="1.2" fill="#3b302a" />
      <circle cx="36.6" cy="31.2" r="1.2" fill="#3b302a" />
      <path d="M29.8 37c1.4 1.1 3 1.1 4.4 0" stroke="#a85f45" strokeWidth="1.4" strokeLinecap="round" />
      <circle cx="24.2" cy="35.4" r="1.6" fill="#f7a58b" opacity="0.5" />
      <circle cx="39.8" cy="35.4" r="1.6" fill="#f7a58b" opacity="0.5" />
    </svg>
  );
}

/**
 * 小议的拟人化视觉实体：轻量 SVG + CSS 动画。
 * - 倾听：头顶“？”
 * - 思考：翻书图标旋转
 * - 发言：气泡展开 + 轻微提示音 / 震动
 * 手机端（或系统减弱动态）自动关闭持续浮动，只保留状态图标和文字。
 */
export function XiaoyiMascot({
  state,
  speech,
  speechKey,
  keyboardOffset = 0,
  onOpenCompanion,
  mood = "calm",
}: {
  state: MascotState;
  speech?: string;
  speechKey?: string;
  keyboardOffset?: number;
  onOpenCompanion?: () => void;
  mood?: MascotMood;
}) {
  const [expanded, setExpanded] = useState(false);
  const [dismissedKey, setDismissedKey] = useState<string | null>(null);
  const [lite, setLite] = useState(false);
  const meta = STATE_META[state];
  const speakingVisible = state === "speaking" && dismissedKey !== speechKey;
  const showBubble = expanded || speakingVisible;

  // 手机端：降低动画强度，但保留状态反馈
  useEffect(() => {
    const query = window.matchMedia("(max-width: 767px)");
    const apply = () => setLite(query.matches);
    apply();
    query.addEventListener("change", apply);
    return () => query.removeEventListener("change", apply);
  }, []);

  // 小议发言：展开气泡 + 提示音 / 震动；7 秒后自动收起
  useEffect(() => {
    if (state !== "speaking") return;
    setDismissedKey(null);
    setExpanded(true);
    playHostChime();
    vibrateHost();
    const timer = window.setTimeout(() => setExpanded(false), 7000);
    return () => window.clearTimeout(timer);
  }, [state, speechKey]);

  function closeBubble() {
    setExpanded(false);
    if (state === "speaking") setDismissedKey(speechKey ?? null);
  }

  return (
    <div
      data-testid="xiaoyi-mascot"
      data-state={state}
      className={`fixed bottom-44 right-3 z-40 sm:right-6 ${lite ? "yj-mascot-lite" : ""}`}
      style={{
        bottom: keyboardOffset > 0 ? keyboardOffset + 96 : undefined,
      }}
    >
      {showBubble && (
        <div className="yj-mascot-pop absolute bottom-full right-0 mb-2 w-[min(82vw,310px)] rounded-2xl border border-teal-200 bg-white/95 p-3 shadow-xl backdrop-blur">
          <div className="flex items-start gap-2">
            <XiaoyiFace size={30} />
            <div className="min-w-0 flex-1">
              <p className="text-[11px] font-medium text-teal-800">小议 · AI 主持</p>
              <p className="mt-0.5 text-sm leading-5 text-stone-700">
                {state === "speaking" && speech ? speech : meta.detail}
              </p>
              {state === "speaking" && speech && (
                <p className="mt-1 text-[11px] text-black/45">这条提醒已同步到议见厅。</p>
              )}
              {onOpenCompanion && (
                <button
                  type="button"
                  onClick={onOpenCompanion}
                  className="mt-2 rounded-full border border-orange-200 bg-orange-50 px-2.5 py-1 text-[11px] text-orange-900"
                >
                  拿不准？找我的议小伴私下聊聊 →
                </button>
              )}
              <p className="mt-1.5 text-[10px] leading-4 text-black/35">
                小议只整理、查依据，不替你表态，也不替你发送。
              </p>
            </div>
            <button
              type="button"
              onClick={closeBubble}
              aria-label="收起小议"
              className="shrink-0 rounded-full px-1 text-sm text-black/35 hover:text-black/70"
            >
              ×
            </button>
          </div>
          <span className="absolute -bottom-1.5 right-8 h-3 w-3 rotate-45 border-b border-r border-teal-200 bg-white" />
        </div>
      )}

      <button
        type="button"
        onClick={() => {
          if (expanded) closeBubble();
          else setExpanded(true);
        }}
        aria-label={showBubble ? "收起小议" : `展开小议（${meta.label}）`}
        aria-expanded={showBubble}
        className="relative flex h-[84px] w-[74px] items-end justify-center rounded-3xl border border-orange-200 bg-gradient-to-b from-[#fff7ed] to-white/95 pt-1 shadow-lg transition hover:-translate-y-0.5 hover:shadow-xl"
      >
        <span className="absolute -top-1 right-1 flex items-center gap-1 rounded-full border border-teal-200 bg-white px-1.5 py-0.5 text-[10px] text-teal-800">
          <span
            className={`h-1.5 w-1.5 rounded-full ${
              state === "thinking"
                ? "animate-pulse bg-amber-500"
                : state === "speaking"
                  ? "animate-pulse bg-rose-500"
                  : state === "listening"
                    ? "bg-teal-500"
                    : "bg-stone-300"
            }`}
          />
          {meta.label}
        </span>
        <MascotBody state={state} mood={mood} />
      </button>
    </div>
  );
}

function MascotBody({ state, mood = "calm" }: { state: MascotState; mood?: MascotMood }) {
  return (
    <svg viewBox="0 0 120 140" width="70" height="80" aria-hidden="true">
      <ellipse cx="60" cy="132" rx="25" ry="5" fill="rgba(60,40,20,0.10)" />
      <g className={state === "idle" ? "yj-mascot-float" : undefined}>
        <rect x="46" y="102" width="9" height="22" rx="4.5" fill="#334155" />
        <rect x="65" y="102" width="9" height="22" rx="4.5" fill="#334155" />
        <path d="M32 80c0-12 12-19 28-19s28 7 28 19v18c0 8-6 10-28 10s-28-2-28-10Z" fill="#dc2626" />
        <path d="M51 63h18l-5 38h-8Z" fill="#fff7ed" />
        <rect x="23" y="79" width="10" height="27" rx="5" fill="#dc2626" />
        <rect x="87" y="79" width="10" height="27" rx="5" fill="#dc2626" />
        <circle cx="28" cy="108" r="5" fill="#f7d9c4" />
        <circle cx="92" cy="108" r="5" fill="#f7d9c4" />

        <g className={state === "listening" ? "yj-mascot-nod" : undefined}>
          <circle cx="60" cy="44" r="26" fill="#f7d9c4" />
          <circle cx="34" cy="46" r="5" fill="#f7d9c4" />
          <circle cx="86" cy="46" r="5" fill="#f7d9c4" />
          <path
            d="M34 42c0-17 12-25 26-25s26 8 26 25c0 3-1 5.5-2 7.5-2-11-10-16.5-24-16.5s-22 5.5-24 16.5c-1-2-2-4.5-2-7.5Z"
            fill="#3b302a"
          />
          <MascotEyes mood={mood} />
          {state === "speaking" ? (
            <>
              <ellipse cx="60" cy="58" rx="5" ry="3.6" fill="#a85f45" className="yj-mascot-talk" />
              <path d="M86 55c4-2 6-1 8 1M86 61c4 2 6 1 8-1" stroke="#f59e0b" strokeWidth="2" strokeLinecap="round" fill="none" />
            </>
          ) : mood === "celebrate" ? (
            <path d="M52 56c3 4.5 13 4.5 16 0" stroke="#a85f45" strokeWidth="2.2" strokeLinecap="round" fill="none" />
          ) : mood === "heated" ? (
            <path d="M55 60c2.4-1.4 5.6-1.4 8 0" stroke="#a85f45" strokeWidth="2" strokeLinecap="round" fill="none" />
          ) : (
            <path d="M55 58c2.4 1.8 5.6 1.8 8 0" stroke="#a85f45" strokeWidth="2" strokeLinecap="round" fill="none" />
          )}
          <circle cx="42" cy="55" r="3" fill="#f7a58b" opacity="0.45" />
          <circle cx="78" cy="55" r="3" fill="#f7a58b" opacity="0.45" />
        </g>

        {state === "listening" && (
          <g>
            <circle cx="95" cy="20" r="10" fill="#0f766e" />
            <text x="95" y="25" textAnchor="middle" fontSize="13" fontWeight="700" fill="#fff">
              ?
            </text>
          </g>
        )}

        {state === "thinking" && (
          <g className="yj-mascot-think" style={{ transformOrigin: "95px 22px" }}>
            <rect x="85" y="14" width="20" height="15" rx="3" fill="#0f766e" />
            <path d="M95 14v15M88 19h4M88 23h4M98 19h4M98 23h4" stroke="#ecfdf5" strokeWidth="1.4" strokeLinecap="round" />
          </g>
        )}
      </g>
    </svg>
  );
}

/** 眼部表情随议见厅氛围切换：平静戴眼镜微笑 / 吵架叹气 / 结案开心 / 生成总结时打字机光标 */
function MascotEyes({ mood }: { mood: MascotMood }) {
  if (mood === "heated") {
    return (
      <g>
        <path d="M45 46h7M68 46h7" stroke="#3b302a" strokeWidth="2.4" strokeLinecap="round" />
        <path d="M82 33c-2-3-5-3-5 1 0 3 2.5 3 2.5 6 2.5-3 2.5-5 2.5-7z" fill="#7dd3fc" opacity="0.85" />
      </g>
    );
  }
  if (mood === "celebrate") {
    return (
      <path
        d="M45 48c2.5-3.5 7-3.5 9.5 0M65.5 48c2.5-3.5 7-3.5 9.5 0"
        stroke="#3b302a"
        strokeWidth="2.4"
        strokeLinecap="round"
        fill="none"
      />
    );
  }
  if (mood === "summarizing") {
    return (
      <g>
        <circle cx="50" cy="46" r="2" fill="#3b302a" />
        <circle cx="70" cy="46" r="2" fill="#3b302a" />
        <rect x="58.5" y="40.5" width="3" height="11" rx="1" fill="#0f766e" className="yj-cursor-blink" />
      </g>
    );
  }
  return (
    <g>
      <circle cx="50" cy="46" r="8.4" fill="#ffffff" fillOpacity="0.32" stroke="#3b302a" strokeWidth="2.4" />
      <circle cx="70" cy="46" r="8.4" fill="#ffffff" fillOpacity="0.32" stroke="#3b302a" strokeWidth="2.4" />
      <path d="M58.4 46h3.2" stroke="#3b302a" strokeWidth="2.2" strokeLinecap="round" />
      <path d="M41.6 45.4h-5.2M78.4 45.4h5.2" stroke="#3b302a" strokeWidth="2" strokeLinecap="round" />
      <circle cx="50" cy="46.4" r="2" fill="#3b302a" />
      <circle cx="70" cy="46.4" r="2" fill="#3b302a" />
    </g>
  );
}
