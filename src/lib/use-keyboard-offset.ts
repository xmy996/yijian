"use client";

import { useEffect, useState } from "react";

/**
 * 键盘遮挡高度判定（纯函数，可单测）：
 * 视口被压缩超过 80px 才视为软键盘弹起——小于该值的波动多为地址栏收缩，忽略。
 */
export function computeKeyboardOffset(
  innerHeight: number,
  viewportHeight: number,
  viewportOffsetTop: number
): number {
  const hidden = innerHeight - viewportHeight - viewportOffsetTop;
  return hidden > 80 ? Math.round(hidden) : 0;
}

/**
 * 移动端软键盘遮挡修复：监听 visualViewport，计算出键盘遮住的高度，
 * 让底部输入框整体上浮，避免被键盘挡住。
 */
export function useKeyboardOffset() {
  const [offset, setOffset] = useState(0);

  useEffect(() => {
    const viewport = typeof window !== "undefined" ? window.visualViewport : null;
    if (!viewport) return;

    const recompute = () => {
      setOffset(computeKeyboardOffset(window.innerHeight, viewport.height, viewport.offsetTop));
    };

    viewport.addEventListener("resize", recompute);
    viewport.addEventListener("scroll", recompute);
    recompute();
    return () => {
      viewport.removeEventListener("resize", recompute);
      viewport.removeEventListener("scroll", recompute);
    };
  }, []);

  return offset;
}
