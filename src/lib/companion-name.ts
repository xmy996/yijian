"use client";

import { useCallback, useEffect, useState } from "react";

export const DEFAULT_COMPANION_NAME = "议小伴";
const STORAGE_PREFIX = "yijian.companion-name.v1";
const CHANGE_EVENT = "yijian:companion-name-changed";

function storageKey(ownerId?: string | null) {
  return `${STORAGE_PREFIX}.${ownerId || "guest"}`;
}

/** 名字只用于界面称呼，不进入公开发言，也不改变 AI 主持“小议”的身份 */
export function normalizeCompanionName(value: string): string | null {
  const name = value.trim().replace(/\s+/g, " ").slice(0, 12);
  if (!name || /[<>{}\[\]\\/]/.test(name)) return null;
  return name;
}

export function useCompanionName(ownerId?: string | null) {
  const [state, setState] = useState({ name: DEFAULT_COMPANION_NAME, stored: false, loaded: false });

  useEffect(() => {
    const read = () => {
      try {
        const saved = window.localStorage.getItem(storageKey(ownerId));
        const name = saved ? normalizeCompanionName(saved) : null;
        setState({ name: name ?? DEFAULT_COMPANION_NAME, stored: Boolean(name), loaded: true });
      } catch {
        setState({ name: DEFAULT_COMPANION_NAME, stored: false, loaded: true });
      }
    };
    setState((previous) => ({ ...previous, loaded: false }));
    read();
    window.addEventListener(CHANGE_EVENT, read);
    window.addEventListener("storage", read);
    return () => {
      window.removeEventListener(CHANGE_EVENT, read);
      window.removeEventListener("storage", read);
    };
  }, [ownerId]);

  const save = useCallback(
    (value: string) => {
      const name = normalizeCompanionName(value);
      if (!name) return null;
      try {
        window.localStorage.setItem(storageKey(ownerId), name);
      } catch {
        // 存储不可用时仍让本次会话生效
      }
      setState({ name, stored: true, loaded: true });
      window.dispatchEvent(new CustomEvent(CHANGE_EVENT));
      return name;
    },
    [ownerId]
  );

  return { ...state, save };
}
