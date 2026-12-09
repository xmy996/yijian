"use client";

import { useEffect, useMemo, useState } from "react";

const CONFETTI_COLORS = ["#ea580c", "#0f766e", "#f59e0b", "#10b981", "#f43f5e", "#6366f1"];

interface ConfettiProps {
  /** 触发键变化时重新播放一次彩带（例如议题首次达成共识结案） */
  trigger?: string | number | null;
  /** 自动消失的毫秒数 */
  duration?: number;
}

/**
 * 轻量结案彩带：只用 CSS 动画，不引入依赖。
 * trigger 变化时播放一次，duration 后自动卸载；prefers-reduced-motion 下仅展示静态彩屑一帧。
 */
export function Confetti({ trigger, duration = 6000 }: ConfettiProps) {
  const [visible, setVisible] = useState(false);

  const pieces = useMemo(
    () =>
      Array.from({ length: 36 }, (_, index) => ({
        id: index,
        left: Math.random() * 100,
        delay: Math.random() * 0.8,
        fall: 2.4 + Math.random() * 2.2,
        color: CONFETTI_COLORS[index % CONFETTI_COLORS.length],
        rotate: Math.random() * 360,
        size: 6 + Math.random() * 8,
      })),
    // trigger 变化时重新生成随机位置，形成新一轮彩带
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [trigger]
  );

  useEffect(() => {
    if (trigger === undefined || trigger === null) return;
    setVisible(true);
    const timer = window.setTimeout(() => setVisible(false), duration);
    return () => window.clearTimeout(timer);
  }, [trigger, duration]);

  if (!visible) return null;

  return (
    <div className="yj-confetti-layer" aria-hidden="true" data-testid="confetti-layer">
      {pieces.map((piece) => (
        <span
          key={piece.id}
          className="yj-confetti-piece"
          style={{
            left: `${piece.left}%`,
            background: piece.color,
            width: `${piece.size}px`,
            height: `${piece.size * 1.6}px`,
            animationDelay: `${piece.delay}s`,
            animationDuration: `${piece.fall}s`,
            transform: `rotate(${piece.rotate}deg)`,
          }}
        />
      ))}
    </div>
  );
}
