"use client";

import { useEffect, useRef } from "react";

/**
 * 输入草稿本地自动保存：误触刷新、断网或切走页面后，重新打开仍能找回。
 * 仅保存在本机 localStorage，不上传服务端，符合“本地防丢”的预期。
 */
export function useDraftAutosave(key: string, value: string, setValue: (next: string) => void) {
  const loadedRef = useRef(false);

  // 首次挂载：恢复本地草稿
  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(key);
      if (saved && saved.length > 0) setValue(saved);
    } catch {
      // 隐私模式等场景忽略
    }
    loadedRef.current = true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  // 内容变化：防抖写入
  useEffect(() => {
    if (!loadedRef.current) return;
    const timer = window.setTimeout(() => {
      try {
        if (value) window.localStorage.setItem(key, value);
        else window.localStorage.removeItem(key);
      } catch {
        // 存储不可用时静默忽略
      }
    }, 400);
    return () => window.clearTimeout(timer);
  }, [key, value]);
}

export function clearDraft(key: string) {
  try {
    window.localStorage.removeItem(key);
  } catch {
    // 忽略
  }
}
