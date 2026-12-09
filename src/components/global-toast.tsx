"use client";

import { useEffect, useState } from "react";

/**
 * 全局提示：统一拦截 403，避免普通居民看到冷冰冰的接口报错或白屏。
 * 其他业务代码也可以通过 window.dispatchEvent(new CustomEvent("yijian:toast", { detail: { message } })) 触发。
 */
export function GlobalToast() {
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    let timer: number | null = null;
    const show = (text: string) => {
      if (!text) return;
      setMessage(text);
      if (timer) window.clearTimeout(timer);
      timer = window.setTimeout(() => setMessage(null), 3200);
    };
    const handleForbidden = () => show("您没有权限执行此操作");
    const handleToast = (event: Event) => {
      const detail = (event as CustomEvent<{ message?: string }>).detail;
      show(detail?.message ?? "");
    };

    const originalFetch = window.fetch.bind(window);
    window.fetch = async (...args: Parameters<typeof fetch>) => {
      const response = await originalFetch(...args);
      // 访客预览等“预期内的 403”用响应头静默，不打扰用户
      if (response.status === 403 && response.headers.get("x-yijian-silent") !== "1") {
        window.dispatchEvent(new CustomEvent("yijian:forbidden"));
      }
      return response;
    };

    window.addEventListener("yijian:forbidden", handleForbidden);
    window.addEventListener("yijian:toast", handleToast);
    return () => {
      window.fetch = originalFetch;
      window.removeEventListener("yijian:forbidden", handleForbidden);
      window.removeEventListener("yijian:toast", handleToast);
      if (timer) window.clearTimeout(timer);
    };
  }, []);

  if (!message) return null;
  return (
    <div
      role="status"
      data-testid="global-toast"
      className="fixed bottom-5 left-1/2 z-[120] max-w-[calc(100vw-2rem)] -translate-x-1/2 rounded-full bg-stone-900/90 px-4 py-2 text-center text-xs text-white shadow-lg"
    >
      {message}
    </div>
  );
}
