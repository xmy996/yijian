"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import type { NotificationItem } from "@/lib/notifications";

const TYPE_ICON: Record<string, string> = {
  task: "📌",
  update: "📣",
  vote: "🗳️",
};

export function NotificationBell() {
  const router = useRouter();
  const [data, setData] = useState<{ items: NotificationItem[]; unread_count: number } | null>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const response = await fetch("/api/notifications", { cache: "no-store" });
      if (response.status === 401) {
        setData(null);
        return;
      }
      if (response.ok) setData((await response.json()) as { items: NotificationItem[]; unread_count: number });
    } catch {
      // 断网时保留上一次结果
    }
  }, []);

  useEffect(() => {
    void load();
    const timer = window.setInterval(() => void load(), 30000);
    const onVisible = () => {
      if (document.visibilityState === "visible") void load();
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    window.addEventListener("yijian:notifications-refresh", onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
      window.removeEventListener("yijian:notifications-refresh", onVisible);
    };
  }, [load]);

  async function markRead(ids: string[]) {
    if (ids.length === 0) return;
    await fetch("/api/notifications/read", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ids }),
    }).catch(() => null);
    setData((previous) => {
      if (!previous) return previous;
      const target = new Set(ids);
      const items = previous.items.map((item) => (target.has(item.id) ? { ...item, unread: false } : item));
      return { items, unread_count: items.filter((item) => item.unread).length };
    });
  }

  function openItem(item: NotificationItem) {
    setOpen(false);
    if (item.unread) void markRead([item.id]);
    router.push(item.href);
  }

  async function markAll() {
    if (!data) return;
    const ids = data.items.filter((item) => item.unread).map((item) => item.id);
    setBusy(true);
    try {
      await markRead(ids);
    } finally {
      setBusy(false);
    }
  }

  // 未登录或被接口拒绝时不显示入口
  if (!data) return null;

  const unread = data.unread_count;

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-label="通知中心"
        data-testid="notification-bell"
        className="relative rounded-full border border-orange-100 bg-white/90 px-2.5 py-1.5 text-base leading-none hover:border-orange-300"
      >
        🔔
        {unread > 0 && (
          <span
            data-testid="notification-dot"
            className="absolute -right-0.5 -top-0.5 flex h-4 min-w-[1rem] items-center justify-center rounded-full bg-rose-600 px-1 text-[10px] font-medium text-white"
          >
            {unread > 9 ? "9+" : unread}
          </span>
        )}
      </button>

      {open && (
        <>
          <button
            type="button"
            aria-label="关闭通知"
            className="fixed inset-0 z-40 cursor-default"
            onClick={() => setOpen(false)}
          />
          <div
            data-testid="notification-panel"
            className="absolute right-0 top-full z-50 mt-2 w-[min(22rem,calc(100vw-2rem))] overflow-hidden rounded-2xl border border-orange-100 bg-white shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-orange-100 px-4 py-2.5">
              <span className="text-sm font-medium">通知中心</span>
              <button
                type="button"
                disabled={busy || unread === 0}
                onClick={() => void markAll()}
                className="text-xs text-orange-700 disabled:text-stone-300"
              >
                全部标为已读
              </button>
            </div>
            <ul className="max-h-[60dvh] overflow-y-auto">
              {data.items.length === 0 ? (
                <li className="px-4 py-8 text-center text-xs text-stone-400">暂时没有新通知</li>
              ) : (
                data.items.map((item) => (
                  <li key={item.id}>
                    <button
                      type="button"
                      onClick={() => openItem(item)}
                      className={`flex w-full items-start gap-2 px-4 py-3 text-left hover:bg-orange-50/60 ${
                        item.unread ? "bg-orange-50/40" : ""
                      }`}
                    >
                      <span className="mt-0.5 text-base leading-none">{TYPE_ICON[item.type] ?? "🔔"}</span>
                      <span className="min-w-0">
                        <span className="block text-xs font-medium text-stone-800">
                          {item.title}
                          {item.unread && <span className="ml-1 inline-block h-1.5 w-1.5 rounded-full bg-rose-500" />}
                        </span>
                        <span className="mt-0.5 block truncate text-[11px] text-stone-500">{item.body}</span>
                        <span className="mt-0.5 block text-[10px] text-stone-400">
                          {new Date(item.created_at).toLocaleString("zh-CN", { hour12: false })}
                        </span>
                      </span>
                    </button>
                  </li>
                ))
              )}
            </ul>
          </div>
        </>
      )}
    </div>
  );
}
