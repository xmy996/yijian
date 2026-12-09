"use client";

import { useEffect, useState } from "react";

/**
 * 全局弱网兜底：断网时顶部常驻横幅，恢复后短暂提示。
 * 草稿由各页面 localStorage 自动保存，这里只负责“让人知道发生了什么”。
 */
export function OfflineBanner() {
  const [online, setOnline] = useState(true);
  const [recovered, setRecovered] = useState(false);

  useEffect(() => {
    if (typeof navigator !== "undefined") setOnline(navigator.onLine);
    let timer: number | null = null;
    const handleOnline = () => {
      setOnline(true);
      setRecovered(true);
      if (timer) window.clearTimeout(timer);
      timer = window.setTimeout(() => setRecovered(false), 3200);
    };
    const handleOffline = () => {
      setOnline(false);
      setRecovered(false);
    };
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
      if (timer) window.clearTimeout(timer);
    };
  }, []);

  if (online && !recovered) return null;

  return (
    <div
      role="status"
      data-testid="offline-banner"
      className={
        online
          ? "fixed inset-x-0 top-0 z-[90] bg-emerald-700 px-3 py-1.5 text-center text-xs text-white shadow-sm"
          : "fixed inset-x-0 top-0 z-[90] bg-amber-600 px-3 py-1.5 text-center text-xs text-white shadow-sm"
      }
    >
      {online
        ? "网络已恢复：可以继续发送，未发出的内容会保留在输入框。"
        : "网络已断开：你的输入会自动保存在本机，恢复网络后可直接重发。"}
    </div>
  );
}
