"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { AvatarFigure } from "@/components/avatar";
import { createClient } from "@/lib/supabase/client";
import type { AvatarConfig } from "@/lib/avatar";

const SENIOR_KEY = "yijian.senior-mode";

const ROLE_LABEL: Record<string, string> = {
  resident: "居民",
  facilitator: "主持人",
  admin: "管理员",
  expert: "专家",
  observer: "观察员",
  committee: "居委会",
};

export function UserMenu({
  displayName,
  role,
  avatar,
}: {
  displayName: string;
  role: string;
  avatar: AvatarConfig;
}) {
  const [open, setOpen] = useState(false);
  const [senior, setSenior] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    try {
      setSenior(window.localStorage.getItem(SENIOR_KEY) === "1");
    } catch {
      // 忽略存储不可用
    }
  }, []);

  // 点击菜单外部关闭
  useEffect(() => {
    if (!open) return;
    function onDocClick(event: MouseEvent) {
      if (wrapRef.current && !wrapRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, [open]);

  function toggleSenior() {
    const next = !senior;
    setSenior(next);
    document.documentElement.classList.toggle("senior-mode", next);
    try {
      window.localStorage.setItem(SENIOR_KEY, next ? "1" : "0");
    } catch {
      // 忽略存储失败
    }
  }

  async function signOut() {
    setOpen(false);
    await createClient().auth.signOut();
    window.location.href = "/login";
  }

  return (
    <div ref={wrapRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="个人菜单"
        data-testid="user-menu-trigger"
        className="flex items-center gap-1.5 rounded-full border border-orange-100 bg-white/90 py-1 pl-1 pr-2.5 transition hover:border-orange-300"
      >
        <AvatarFigure avatar={avatar} size={28} />
        <span className="hidden max-w-[7rem] truncate text-xs text-stone-700 sm:inline">{displayName}</span>
        <span className="text-[10px] text-stone-400">▾</span>
      </button>

      {open && (
        <div
          role="menu"
          data-testid="user-menu-panel"
          className="absolute right-0 top-full z-50 mt-2 w-52 overflow-hidden rounded-2xl border border-orange-100 bg-white shadow-xl"
        >
          <div className="border-b border-orange-50 px-4 py-3">
            <p className="truncate text-sm font-medium text-stone-900">{displayName}</p>
            <p className="text-[11px] text-stone-500">{ROLE_LABEL[role] ?? role}</p>
          </div>
          <Link
            href="/me"
            role="menuitem"
            onClick={() => setOpen(false)}
            className="block px-4 py-2.5 text-sm text-stone-700 transition hover:bg-orange-50"
          >
            我的主页
          </Link>
          <Link
            href="/me#my-tasks"
            role="menuitem"
            onClick={() => setOpen(false)}
            className="block px-4 py-2.5 text-sm text-stone-700 transition hover:bg-orange-50"
          >
            我负责的任务
          </Link>
          <button
            type="button"
            role="menuitem"
            onClick={toggleSenior}
            className="flex w-full items-center justify-between px-4 py-2.5 text-left text-sm text-stone-700 transition hover:bg-orange-50"
          >
            <span>切换长者模式</span>
            <span
              className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full p-0.5 ${
                senior ? "bg-teal-700" : "bg-stone-200"
              }`}
            >
              <span
                className={`block h-4 w-4 rounded-full bg-white shadow-sm transition ${
                  senior ? "translate-x-4" : ""
                }`}
              />
            </span>
          </button>
          <button
            type="button"
            role="menuitem"
            data-testid="user-menu-signout"
            onClick={() => void signOut()}
            className="block w-full border-t border-orange-50 px-4 py-2.5 text-left text-sm text-rose-700 transition hover:bg-rose-50"
          >
            退出登录
          </button>
        </div>
      )}
    </div>
  );
}
