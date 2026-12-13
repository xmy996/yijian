"use client";

import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { playHostChime, vibrateHost } from "@/lib/host-chime";

/** 第四十四阶段：悬浮球拖拽位置（只记边与纵向位置，换屏也不跑偏） */
const MASCOT_POS_KEY = "yijian.mascot-pos";
const MASCOT_WIDTH = 78;
const MASCOT_HEIGHT = 96;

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

/**
 * 小议头像：2.5D 盲盒公仔质感（渐变皮肤、制服高光、柔和投影）。
 * 与悬浮小人共用同一套配色，消息流里也统一。
 */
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
      <defs>
        <linearGradient id="xy-face-bg" x1="0" y1="0" x2="0.5" y2="1">
          <stop offset="0%" stopColor="#fff4e6" />
          <stop offset="100%" stopColor="#ffe0bf" />
        </linearGradient>
        <linearGradient id="xy-face-vest" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#ef4444" />
          <stop offset="100%" stopColor="#b91c1c" />
        </linearGradient>
        <linearGradient id="xy-face-skin" x1="0.2" y1="0" x2="0.8" y2="1">
          <stop offset="0%" stopColor="#ffe2cc" />
          <stop offset="100%" stopColor="#f0bc98" />
        </linearGradient>
        <linearGradient id="xy-face-hair" x1="0" y1="0" x2="0.4" y2="1">
          <stop offset="0%" stopColor="#5c4a3e" />
          <stop offset="100%" stopColor="#2b241f" />
        </linearGradient>
      </defs>
      <rect width="64" height="64" rx="18" fill="url(#xy-face-bg)" />
      <rect x="1" y="1" width="62" height="62" rx="17" fill="none" stroke="#fdba74" strokeOpacity="0.6" />
      <ellipse cx="32" cy="58" rx="21" ry="10" fill="#c2410c" opacity="0.08" />

      <path d="M10 64c1.4-11 9.8-16 22-16s20.6 5 22 16Z" fill="url(#xy-face-vest)" />
      <path d="M25 64c0-6.6 3-10 7-10s7 3.4 7 10Z" fill="#fff7ed" />
      <path d="M14 58c2.6-2.4 5.6-3.4 8.6-3.2" stroke="#ffffff" strokeOpacity="0.3" strokeWidth="2" strokeLinecap="round" fill="none" />

      <path d="M26 47h12v6H26Z" fill="#f0bc98" />
      <ellipse cx="32" cy="30" rx="11.4" ry="11.8" fill="url(#xy-face-skin)" />
      <ellipse cx="27.6" cy="24.4" rx="3.6" ry="2.6" fill="#ffffff" opacity="0.28" />
      <circle cx="20.6" cy="31.4" r="2.6" fill="url(#xy-face-skin)" />
      <circle cx="43.4" cy="31.4" r="2.6" fill="url(#xy-face-skin)" />

      <path
        d="M20.4 28.6c0-8.9 5.4-14 11.6-14s11.6 5.1 11.6 14c0 1.6-.2 3-.7 4.2-1.2-5.6-5-8.6-10.9-8.6s-9.7 3-10.9 8.6c-.5-1.2-.7-2.6-.7-4.2Z"
        fill="url(#xy-face-hair)"
      />
      <path d="M25.4 19.6c2.6-2 6-2.8 9.4-2.4" stroke="#ffffff" strokeOpacity="0.3" strokeWidth="2" strokeLinecap="round" fill="none" />

      <g>
        <circle cx="27.6" cy="31.4" r="4.4" fill="#ffffff" fillOpacity="0.35" stroke="#3b302a" strokeWidth="1.7" />
        <circle cx="36.4" cy="31.4" r="4.4" fill="#ffffff" fillOpacity="0.35" stroke="#3b302a" strokeWidth="1.7" />
        <path d="M32 31.4h0.2" stroke="#3b302a" strokeWidth="1.6" strokeLinecap="round" />
        <circle cx="27.6" cy="31.7" r="1.3" fill="#3b302a" />
        <circle cx="36.4" cy="31.7" r="1.3" fill="#3b302a" />
        <circle cx="28.1" cy="31.1" r="0.45" fill="#ffffff" />
        <circle cx="36.9" cy="31.1" r="0.45" fill="#ffffff" />
      </g>
      <path d="M29.6 37.4c1.6 1.4 3.4 1.4 4.8 0" stroke="#a85f45" strokeWidth="1.5" strokeLinecap="round" fill="none" />
      <circle cx="24" cy="35.4" r="1.7" fill="#f7a58b" opacity="0.45" />
      <circle cx="40" cy="35.4" r="1.7" fill="#f7a58b" opacity="0.45" />
      <circle cx="46.4" cy="54" r="3.2" fill="#facc15" stroke="#fff7ed" strokeWidth="1" />
    </svg>
  );
}

/**
 * 小议的拟人化视觉实体：2.5D SVG + 微表情。
 * - 默认：微笑眨眼
 * - 倾听：轻微点头 + “？”
 * - 思考：手托下巴 + 翻书
 * - 火药味：冒汗 + 蹙眉
 * - 结案：撒花 + 弯眼
 * - 发言：气泡展开 + 提示音 / 震动
 * 手机端（或系统减弱动态）自动关闭持续浮动，只保留状态图标和文字。
 */
export function XiaoyiMascot({
  state,
  speech,
  speechKey,
  keyboardOffset = 0,
  onOpenCompanion,
  onOpenPanel,
  edgeOffset = 0,
  mood = "calm",
  dot = false,
  onActivate,
}: {
  state: MascotState;
  speech?: string;
  speechKey?: string;
  keyboardOffset?: number;
  onOpenCompanion?: () => void;
  /** 桌面端：点击悬浮球时展开右栏的小议工具面板 */
  onOpenPanel?: () => void;
  /** 桌面端：右栏展开时把悬浮球向左让开，避免糊住面板 */
  edgeOffset?: number;
  mood?: MascotMood;
  /** 小议有新工具 / 建议时，悬浮球上方亮起红点 */
  dot?: boolean;
  /** 用户与悬浮球交互（点开气泡 / 展开面板）后调用，用于熄灭红点 */
  onActivate?: () => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const [dismissedKey, setDismissedKey] = useState<string | null>(null);
  const [lite, setLite] = useState(false);
  // 拖拽后的位置（left/top 像素）；null 表示用默认的右下角吸附
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const [dragging, setDragging] = useState(false);
  const dragRef = useRef<{
    startX: number;
    startY: number;
    originLeft: number;
    originTop: number;
    moved: boolean;
  } | null>(null);
  const suppressClickRef = useRef(false);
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

  // 还原上次拖拽的位置，并保证不越出视口
  useEffect(() => {
    const clamp = (left: number, top: number) => ({
      left: Math.min(Math.max(left, 8), Math.max(8, window.innerWidth - MASCOT_WIDTH - 8)),
      top: Math.min(Math.max(top, 8), Math.max(8, window.innerHeight - MASCOT_HEIGHT - 8)),
    });
    try {
      const raw = window.localStorage.getItem(MASCOT_POS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as { side?: string; top?: number };
        if ((parsed.side === "left" || parsed.side === "right") && typeof parsed.top === "number") {
          const left = parsed.side === "left" ? 12 : window.innerWidth - MASCOT_WIDTH - 12;
          setPos(clamp(left, parsed.top));
        }
      }
    } catch {
      // 忽略存储不可用
    }
    const onResize = () => setPos((current) => (current ? clamp(current.left, current.top) : current));
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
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

  function handlePointerDown(event: ReactPointerEvent<HTMLButtonElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    dragRef.current = {
      startX: event.clientX,
      startY: event.clientY,
      originLeft: rect.left,
      originTop: rect.top,
      moved: false,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function handlePointerMove(event: ReactPointerEvent<HTMLButtonElement>) {
    const drag = dragRef.current;
    if (!drag) return;
    const dx = event.clientX - drag.startX;
    const dy = event.clientY - drag.startY;
    if (!drag.moved && Math.hypot(dx, dy) < 6) return;
    drag.moved = true;
    setDragging(true);
    setPos({
      left: Math.min(Math.max(drag.originLeft + dx, 8), Math.max(8, window.innerWidth - MASCOT_WIDTH - 8)),
      top: Math.min(Math.max(drag.originTop + dy, 8), Math.max(8, window.innerHeight - MASCOT_HEIGHT - 8)),
    });
  }

  function handlePointerUp() {
    const drag = dragRef.current;
    dragRef.current = null;
    setDragging(false);
    if (!drag?.moved) return;
    suppressClickRef.current = true;
    setPos((current) => {
      if (!current) return current;
      // 松手吸附到最近的一侧屏幕边缘
      const nearLeft = current.left + MASCOT_WIDTH / 2 < window.innerWidth / 2;
      const left = nearLeft ? 12 : window.innerWidth - MASCOT_WIDTH - 12;
      const top = Math.min(Math.max(current.top, 8), Math.max(8, window.innerHeight - MASCOT_HEIGHT - 8));
      try {
        window.localStorage.setItem(MASCOT_POS_KEY, JSON.stringify({ side: nearLeft ? "left" : "right", top }));
      } catch {
        // 忽略存储失败
      }
      return { left, top };
    });
  }

  function handleClick() {
    if (suppressClickRef.current) {
      suppressClickRef.current = false;
      return;
    }
    onActivate?.();
    if (onOpenPanel && window.matchMedia("(min-width: 1024px)").matches) {
      onOpenPanel();
      return;
    }
    if (expanded) closeBubble();
    else setExpanded(true);
  }

  return (
    <div
      data-testid="xiaoyi-mascot"
      data-state={state}
      data-mood={mood}
      className={`fixed z-40 ${pos ? "" : "bottom-44 right-3 sm:right-6"} ${lite ? "yj-mascot-lite" : ""} ${
        dragging ? "" : "transition-all duration-200"
      }`}
      style={
        pos
          ? { left: pos.left, top: pos.top }
          : {
              bottom: keyboardOffset > 0 ? keyboardOffset + 96 : undefined,
              right: edgeOffset > 0 ? edgeOffset : undefined,
            }
      }
    >
      {showBubble && (
        <div className="yj-mascot-pop yj-bubble-in absolute bottom-full right-0 mb-2 w-[min(82vw,310px)] rounded-2xl bg-white p-3 shadow-[0_10px_30px_-12px_rgba(0,0,0,0.25)] sm:bottom-auto sm:right-full sm:top-0 sm:mb-0 sm:mr-4">
          <div className="flex items-start gap-2">
            <XiaoyiFace size={28} />
            <div className="min-w-0 flex-1">
              <p className="text-[11px] font-semibold text-gray-800">小议</p>
              <p className="mt-0.5 text-sm leading-5 text-gray-600">
                {state === "speaking" && speech ? speech : meta.detail}
              </p>
              {onOpenCompanion && (
                <button
                  type="button"
                  onClick={onOpenCompanion}
                  className="mt-2 rounded-full bg-gray-100 px-2.5 py-1 text-[11px] text-gray-700"
                >
                  私聊议小伴
                </button>
              )}
            </div>
            <button
              type="button"
              onClick={closeBubble}
              aria-label="收起小议"
              className="shrink-0 rounded-full px-1 text-sm text-gray-300 hover:text-gray-500"
            >
              ×
            </button>
          </div>
        </div>
      )}

      <button
        type="button"
        onClick={handleClick}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        style={{ touchAction: "none" }}
        aria-label={showBubble ? "收起小议" : `展开小议（${meta.label}）`}
        aria-expanded={showBubble}
        className={`relative flex h-[88px] w-[78px] items-end justify-center rounded-3xl bg-gradient-to-b from-[#fff7ed] to-white pt-1 shadow-[0_14px_28px_-18px_rgba(120,70,20,0.45)] transition hover:-translate-y-0.5 hover:shadow-lg ${
          dragging ? "cursor-grabbing shadow-xl" : ""
        }`}
      >
        {!showBubble && (
          <span className="absolute bottom-full left-1/2 mb-1 hidden -translate-x-1/2 whitespace-nowrap rounded-full bg-white px-2 py-0.5 text-[10px] text-gray-500 shadow-sm sm:block">
            <span
              className={`mr-1 inline-block h-1.5 w-1.5 rounded-full align-middle ${
                state === "thinking"
                  ? "animate-pulse bg-amber-500"
                  : state === "speaking"
                    ? "animate-pulse bg-rose-500"
                    : state === "listening"
                      ? "bg-teal-500"
                      : "bg-gray-300"
              }`}
            />
            {meta.label}
          </span>
        )}
        {dot && (
          <span
            className="yj-dot pointer-events-none absolute -top-1 right-1.5 z-10 flex h-2.5 w-2.5 items-center justify-center"
            aria-hidden="true"
          >
            <span className="yj-dot-ring absolute inset-0 rounded-full bg-rose-500" />
            <span className="relative h-2.5 w-2.5 rounded-full bg-rose-500 ring-2 ring-white" />
          </span>
        )}
        <MascotBody state={state} mood={mood} />
      </button>
    </div>
  );
}

/** 供预览页 / 空状态展示使用的小议公仔（非悬浮） */
export function XiaoyiMascotFigure({
  state = "idle",
  mood = "calm",
  width = 120,
}: {
  state?: MascotState;
  mood?: MascotMood;
  width?: number;
}) {
  return <MascotBody state={state} mood={mood} width={width} />;
}

/** 2.5D 公仔本体：所有渐变 id 加前缀，避免与页面上其他 SVG 冲突 */
function MascotBody({
  state,
  mood = "calm",
  width = 72,
}: {
  state: MascotState;
  mood?: MascotMood;
  width?: number;
}) {
  const sweating = mood === "heated";
  return (
    <svg viewBox="0 0 120 140" width={width} height={Math.round((width * 140) / 120)} aria-hidden="true">
      <defs>
        <linearGradient id="xyBodyVest" x1="0" y1="0" x2="0.3" y2="1">
          <stop offset="0%" stopColor="#f05252" />
          <stop offset="55%" stopColor="#dc2626" />
          <stop offset="100%" stopColor="#a71d1d" />
        </linearGradient>
        <linearGradient id="xyBodySkin" x1="0.2" y1="0" x2="0.8" y2="1">
          <stop offset="0%" stopColor="#ffe4d1" />
          <stop offset="100%" stopColor="#f2bd99" />
        </linearGradient>
        <linearGradient id="xyBodyHair" x1="0.1" y1="0" x2="0.5" y2="1">
          <stop offset="0%" stopColor="#5f4b3d" />
          <stop offset="100%" stopColor="#2a231e" />
        </linearGradient>
        <linearGradient id="xyBodyPants" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#3d4a60" />
          <stop offset="100%" stopColor="#242e40" />
        </linearGradient>
        <radialGradient id="xyBodyGround" cx="0.5" cy="0.5" r="0.5">
          <stop offset="0%" stopColor="#3f2d1c" stopOpacity="0.22" />
          <stop offset="100%" stopColor="#3f2d1c" stopOpacity="0" />
        </radialGradient>
      </defs>

      <ellipse cx="60" cy="132" rx="27" ry="6" fill="url(#xyBodyGround)" />
      <g className={state === "idle" ? "yj-mascot-float" : undefined}>
        {/* 腿 */}
        <rect x="45" y="100" width="10" height="24" rx="5" fill="url(#xyBodyPants)" />
        <rect x="65" y="100" width="10" height="24" rx="5" fill="url(#xyBodyPants)" />
        <ellipse cx="50" cy="125" rx="7.5" ry="3.4" fill="#1f2937" />
        <ellipse cx="70" cy="125" rx="7.5" ry="3.4" fill="#1f2937" />

        {/* 身体：红马甲 + 白衬衫 */}
        <path d="M31 82c0-12.6 12.4-19.6 29-19.6S89 69.4 89 82v17c0 8-6.4 10.4-29 10.4S31 107 31 99Z" fill="url(#xyBodyVest)" />
        <path d="M50 62h20l-6 39h-8Z" fill="#fff7ed" />
        <path d="M54 64l6 17 6-17" fill="#fde68a" opacity="0.9" />
        <path d="M37 76c4-4 8.6-5.6 13.4-5" stroke="#ffffff" strokeOpacity="0.28" strokeWidth="3" strokeLinecap="round" fill="none" />
        <rect x="34" y="92" width="12" height="3" rx="1.5" fill="#fde68a" opacity="0.9" />
        <rect x="74" y="92" width="12" height="3" rx="1.5" fill="#fde68a" opacity="0.9" />
        <circle cx="60" cy="72" r="1.8" fill="#fde68a" />

        {/* 手臂 */}
        <path d="M30 79c-5 2.4-8 7.6-8 14.6 0 4.4 1 7.4 3 9.4" stroke="url(#xyBodyVest)" strokeWidth="11" strokeLinecap="round" fill="none" />
        <circle cx="25" cy="105" r="5.4" fill="url(#xyBodySkin)" />
        <path d="M90 79c5 2.4 8 7.6 8 14.6 0 4.4-1 7.4-3 9.4" stroke="url(#xyBodyVest)" strokeWidth="11" strokeLinecap="round" fill="none" />
        <circle cx="95" cy="105" r="5.4" fill="url(#xyBodySkin)" />

        <g className={state === "listening" ? "yj-mascot-nod" : undefined}>
          {/* 头 */}
          <circle cx="60" cy="42" r="27" fill="url(#xyBodySkin)" />
          <ellipse cx="51" cy="30" rx="9" ry="6" fill="#ffffff" opacity="0.24" />
          <circle cx="32.6" cy="45" r="5.2" fill="url(#xyBodySkin)" />
          <circle cx="87.4" cy="45" r="5.2" fill="url(#xyBodySkin)" />
          <circle cx="32.6" cy="45" r="2.2" fill="#e3a982" opacity="0.5" />
          <circle cx="87.4" cy="45" r="2.2" fill="#e3a982" opacity="0.5" />

          {/* 头发 */}
          <path
            d="M33.4 41.6c0-17.4 12-25.6 26.6-25.6s26.6 8.2 26.6 25.6c0 3-.7 5.6-2 7.8-2.2-11-10.2-16.6-24.6-16.6S37.6 38.4 35.4 49.4c-1.3-2.2-2-4.8-2-7.8Z"
            fill="url(#xyBodyHair)"
          />
          <path d="M42 22.6c5-4 11.6-5.6 18-4.6" stroke="#ffffff" strokeOpacity="0.28" strokeWidth="3" strokeLinecap="round" fill="none" />

          {/* 眼睛：默认眨眼 */}
          <g className={state === "idle" || state === "speaking" ? "yj-eye-blink" : undefined}>
            <MascotEyes state={state} mood={mood} />
          </g>

          {/* 嘴 */}
          {state === "speaking" ? (
            <ellipse cx="60" cy="57" rx="5.2" ry="3.8" fill="#a85f45" className="yj-mascot-talk" />
          ) : mood === "celebrate" ? (
            <path d="M51 55c3.2 5 14.8 5 18 0" stroke="#a85f45" strokeWidth="2.4" strokeLinecap="round" fill="none" />
          ) : sweating ? (
            <path d="M55 59c2.4-1.4 7.6-1.4 10 0" stroke="#a85f45" strokeWidth="2.2" strokeLinecap="round" fill="none" />
          ) : (
            <path d="M54 56c2.6 2 9.4 2 12 0" stroke="#a85f45" strokeWidth="2.2" strokeLinecap="round" fill="none" />
          )}

          {/* 腮红 */}
          <circle cx="41" cy="54" r="3.4" fill="#f7a58b" opacity="0.42" />
          <circle cx="79" cy="54" r="3.4" fill="#f7a58b" opacity="0.42" />

          {/* 思考：手托下巴 */}
          {state === "thinking" && (
            <g>
              <path d="M83 100c-4-6-6-12-6-18 0-4 2-7 6-7" stroke="#f2bd99" strokeWidth="7" strokeLinecap="round" fill="none" />
              <circle cx="84" cy="74" r="5.6" fill="url(#xyBodySkin)" />
              <circle cx="84" cy="73" r="2" fill="#e8a87f" opacity="0.5" />
            </g>
          )}

          {/* 火药味：冒汗 */}
          {sweating && (
            <g className="yj-sweat">
              <path d="M88 34c2.4 3.4 3.8 5.8 3.8 7.6a3.8 3.8 0 1 1-7.6 0c0-1.8 1.4-4.2 3.8-7.6Z" fill="#7dd3fc" opacity="0.9" />
              <circle cx="87" cy="40" r="1" fill="#ffffff" opacity="0.8" />
            </g>
          )}
        </g>

        {/* 倾听：问号 */}
        {state === "listening" && (
          <g>
            <circle cx="97" cy="18" r="10.5" fill="#0f766e" />
            <circle cx="97" cy="18" r="10.5" fill="none" stroke="#ffffff" strokeOpacity="0.3" />
            <text x="97" y="23" textAnchor="middle" fontSize="13" fontWeight="700" fill="#fff">
              ?
            </text>
          </g>
        )}

        {/* 思考：头顶翻书 */}
        {state === "thinking" && (
          <g transform="translate(80 10)">
            <g className="yj-mascot-think" style={{ transformOrigin: "10px 10px" }}>
              <path d="M0 4c4-2.6 8-2.6 12 0v10c-4-2.4-8-2.4-12 0Z" fill="#0f766e" />
              <path d="M12 4c4-2.6 8-2.6 12 0v10c-4-2.4-8-2.4-12 0Z" fill="#115e59" />
              <path d="M4 7.4h4M4 10.4h4M16 7.4h4M16 10.4h4" stroke="#a7f3d0" strokeWidth="1.3" strokeLinecap="round" />
            </g>
          </g>
        )}

        {/* 结案：撒花 */}
        {mood === "celebrate" && (
          <g>
            {[
              { x: 20, y: 22, c: "#f59e0b" },
              { x: 100, y: 30, c: "#22c55e" },
              { x: 26, y: 52, c: "#3b82f6" },
              { x: 96, y: 60, c: "#ec4899" },
              { x: 60, y: 8, c: "#a855f7" },
            ].map((piece, index) => (
              <rect
                key={index}
                x={piece.x}
                y={piece.y}
                width="4"
                height="2.4"
                rx="1"
                fill={piece.c}
                className="yj-fete"
                style={{ animationDelay: `${index * 0.18}s` }}
              />
            ))}
          </g>
        )}
      </g>
    </svg>
  );
}

/** 眼部微表情：思考时上看，生气时蹙眉，结案时弯眼，其余普通眼 */
function MascotEyes({ state, mood }: { state: MascotState; mood: MascotMood }) {
  if (mood === "heated") {
    return (
      <g>
        <path d="M44 42l7 2M76 42l-7 2" stroke="#3b302a" strokeWidth="2.4" strokeLinecap="round" />
        <circle cx="50" cy="47" r="2" fill="#3b302a" />
        <circle cx="70" cy="47" r="2" fill="#3b302a" />
      </g>
    );
  }
  if (mood === "celebrate") {
    return (
      <path
        d="M43 48c2.6-3.8 7.4-3.8 10 0M67 48c2.6-3.8 7.4-3.8 10 0"
        stroke="#3b302a"
        strokeWidth="2.5"
        strokeLinecap="round"
        fill="none"
      />
    );
  }
  if (state === "thinking") {
    return (
      <g>
        <circle cx="50" cy="44.6" r="2.2" fill="#3b302a" />
        <circle cx="70" cy="44.6" r="2.2" fill="#3b302a" />
        <path d="M43 44c2-2 4.6-2.6 7-1.8M77 44c-2-2-4.6-2.6-7-1.8" stroke="#3b302a" strokeWidth="1.6" strokeLinecap="round" fill="none" opacity="0.7" />
      </g>
    );
  }
  return (
    <g>
      <circle cx="50" cy="45.6" r="7.8" fill="#ffffff" fillOpacity="0.38" stroke="#3b302a" strokeWidth="2.3" />
      <circle cx="70" cy="45.6" r="7.8" fill="#ffffff" fillOpacity="0.38" stroke="#3b302a" strokeWidth="2.3" />
      <circle cx="50" cy="46" r="2.4" fill="#3b302a" />
      <circle cx="70" cy="46" r="2.4" fill="#3b302a" />
      <circle cx="50.8" cy="45" r="0.9" fill="#ffffff" opacity="0.9" />
      <circle cx="70.8" cy="45" r="0.9" fill="#ffffff" opacity="0.9" />
    </g>
  );
}

/**
 * 全局 Loading 动画：小议翻书查阅卷宗。
 * 所有等待大模型的场景复用，替代普通骨架屏。
 */
export function XiaoyiLoadingFigure({ size = 64 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" aria-hidden="true">
      <defs>
        <linearGradient id="xyLoadSkin" x1="0.2" y1="0" x2="0.8" y2="1">
          <stop offset="0%" stopColor="#ffe4d1" />
          <stop offset="100%" stopColor="#f2bd99" />
        </linearGradient>
        <linearGradient id="xyLoadHair" x1="0" y1="0" x2="0.4" y2="1">
          <stop offset="0%" stopColor="#5f4b3d" />
          <stop offset="100%" stopColor="#2a231e" />
        </linearGradient>
        <linearGradient id="xyLoadVest" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#f05252" />
          <stop offset="100%" stopColor="#a71d1d" />
        </linearGradient>
      </defs>
      <ellipse cx="50" cy="92" rx="24" ry="5" fill="#3f2d1c" opacity="0.12" />
      <path d="M27 88c1.2-10.6 10-15.6 23-15.6s21.8 5 23 15.6Z" fill="url(#xyLoadVest)" />
      <path d="M43 88c0-5.4 2.6-8.2 7-8.2s7 2.8 7 8.2Z" fill="#fff7ed" />
      <circle cx="50" cy="38" r="21" fill="url(#xyLoadSkin)" />
      <ellipse cx="43" cy="29" rx="7" ry="4.6" fill="#ffffff" opacity="0.24" />
      <path
        d="M29.6 38c0-13.4 9.2-20 20.4-20s20.4 6.6 20.4 20c0 2.4-.5 4.4-1.6 6.2-1.8-8.6-7.8-13-18.8-13s-17 4.4-18.8 13c-1.1-1.8-1.6-3.8-1.6-6.2Z"
        fill="url(#xyLoadHair)"
      />
      <g className="yj-eye-blink">
        <circle cx="42.6" cy="40" r="1.9" fill="#3b302a" />
        <circle cx="57.4" cy="40" r="1.9" fill="#3b302a" />
      </g>
      <path d="M45 47c2 1.6 8 1.6 10 0" stroke="#a85f45" strokeWidth="1.8" strokeLinecap="round" fill="none" />
      <circle cx="35" cy="45" r="2.6" fill="#f7a58b" opacity="0.4" />
      <circle cx="65" cy="45" r="2.6" fill="#f7a58b" opacity="0.4" />

      {/* 翻开的卷宗 */}
      <g transform="translate(24 58)">
        <path d="M0 6C9 2 19 2 26 6v18C19 20 9 20 0 24Z" fill="#fff7ed" stroke="#e7d2b5" strokeWidth="1" />
        <path d="M52 6C43 2 33 2 26 6v18c7-4 17-4 26-8Z" fill="#fdf1df" stroke="#e7d2b5" strokeWidth="1" />
        <g className="yj-book-page" style={{ transformOrigin: "26px 6px" }}>
          <path d="M26 6c5 1.6 9.4 2.6 13 3v15c-4-1.4-8.4-2.4-13-3Z" fill="#ffffff" stroke="#e7d2b5" strokeWidth="0.8" />
        </g>
        <path d="M6 11h12M6 15h12M6 19h9" stroke="#d6b98c" strokeWidth="1" strokeLinecap="round" />
        <path d="M34 12h9M34 16h11" stroke="#d6b98c" strokeWidth="1" strokeLinecap="round" opacity="0.8" />
      </g>
    </svg>
  );
}
