"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { BrandLogo } from "@/components/brand-logo";
import { NotificationBell } from "@/components/notification-bell";
import { UserMenu } from "@/components/user-menu";
import { LocationOnboardingModal } from "@/components/location-onboarding-modal";
import type { AvatarConfig } from "@/lib/avatar";

/** 视为「管理端」的角色：居委会/主持人/管理员可进入工作台 */
const MANAGEMENT_ROLES = new Set(["admin", "facilitator", "committee"]);
/** 小区选择弹窗「稍后再说」的当日记录 key，避免每次刷新都弹 */
const DISMISS_KEY = "yijian.location.dismissed";

interface SessionLocation {
  province: string;
  city: string;
  district: string;
  street: string;
  community_label: string;
  community_name: string;
  building: string;
}

interface SessionUser {
  id: string;
  display_name: string;
  role: string;
  avatar: AvatarConfig;
  community_id: string;
  community_name: string;
  building: string;
  location_short: string;
  location_full: string;
  location: SessionLocation;
}

interface SessionPayload {
  logged_in: boolean;
  user?: SessionUser;
}

function isManagementRole(role: string): boolean {
  return MANAGEMENT_ROLES.has(role);
}

function todayKey(): string {
  return new Date().toISOString().slice(0, 10);
}

/**
 * 全局顶部导航：按登录态与角色渲染不同动线。
 * - 居民端（第六十三阶段极简壳）：会话 / 群聊 / 议小伴 / 我的（绝不出现治理台入口）
 * - 管理端（admin / facilitator / committee）：居民导航 + 醒目的「治理台 · 主任台」按钮
 * - 访客（未登录）：公开导航 + 醒目「登录 / 注册」按钮
 * 登录态与个人资料统一走 /api/session，不再在每个页面分散判断。
 *
 * 移动端（<768px）默认隐藏顶部栏，由 MobileTabBar 接管导航；
 * 治理台等不在居民 Tab 体系内的页面传 mobileHidden={false} 保留顶部栏，避免手机上失去出口。
 */
export function AppNav({ mobileHidden = true }: { mobileHidden?: boolean }) {
  const pathname = usePathname();
  const [user, setUser] = useState<SessionUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [locationOpen, setLocationOpen] = useState(false);

  useEffect(() => {
    let active = true;
    void fetch("/api/session", { cache: "no-store" })
      .then(async (response) => (response.ok ? ((await response.json()) as SessionPayload) : null))
      .then((payload) => {
        if (!active || !payload) return;
        setUser(payload.logged_in && payload.user ? payload.user : null);
      })
      .catch(() => {
        // 网络异常时按未登录渲染，不阻塞页面
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  // 已登录但尚未选择小区 → 首次弹出定位（当天已「稍后再说」则不重复弹）
  useEffect(() => {
    if (loading || !user || user.location?.community_name) return;
    let dismissed = false;
    try {
      dismissed = window.localStorage.getItem(DISMISS_KEY) === todayKey();
    } catch {
      // 忽略存储不可用
    }
    if (!dismissed) setLocationOpen(true);
  }, [loading, user]);

  // 允许首页 / 我的页通过事件手动打开「修改位置」
  useEffect(() => {
    const handler = () => setLocationOpen(true);
    window.addEventListener("yijian:open-location", handler);
    return () => window.removeEventListener("yijian:open-location", handler);
  }, []);

  // 第七十四阶段：总管家「切换小区」确认卡跳到 /?open=location 时自动打开切换面板
  useEffect(() => {
    try {
      const url = new URL(window.location.href);
      if (url.searchParams.get("open") !== "location") return;
      setLocationOpen(true);
      url.searchParams.delete("open");
      window.history.replaceState({}, "", `${url.pathname}${url.search}${url.hash}`);
    } catch {
      // 忽略 URL 解析失败
    }
  }, []);

  function dismissLocation() {
    try {
      window.localStorage.setItem(DISMISS_KEY, todayKey());
    } catch {
      // 忽略存储失败
    }
    setLocationOpen(false);
  }

  function locationSaved() {
    setLocationOpen(false);
    // 保存后整页刷新，让导航、首页位置条与议题隔离都基于最新归属重新加载
    window.location.reload();
  }

  const loggedIn = Boolean(user);
  const management = user ? isManagementRole(user.role) : false;

  // 第六十四阶段：顶部导航收敛——普通角色只有「消息」「我的」，不再并列「会话 / 群聊 / 议小伴」
  const residentLinks = [
    { href: "/messages", label: "消息" },
    { href: "/me", label: "我的" },
  ];

  // 未登录：只保留「服务大厅」和「登录 / 注册」，其余入口不再强制跳登录
  const guestLinks: Array<{ href: string; label: string; highlight?: boolean }> = [
    { href: "/", label: "服务大厅" },
    { href: "/login?redirectTo=%2Fmessages", label: "登录 / 注册", highlight: true },
  ];

  const links = loggedIn ? residentLinks : guestLinks;

  /** 消息包含 /messages 与旧 /issue/* 对话流；我的包含 /me 及其子页 */
  function isActive(href: string): boolean {
    if (href === "/") return pathname === "/";
    if (href === "/messages") {
      return (
        pathname === "/messages" ||
        pathname === "/issues" ||
        pathname === "/community" ||
        pathname.startsWith("/issue/") ||
        pathname === "/me/companion"
      );
    }
    if (href === "/me") {
      return pathname === "/me" || (pathname.startsWith("/me/") && pathname !== "/me/companion");
    }
    return pathname === href || pathname.startsWith(`${href}/`);
  }

  return (
    <>
      <header
        className={`sticky top-0 z-40 border-b border-orange-100/80 bg-[#fffbf5]/90 backdrop-blur ${
          mobileHidden ? "hidden md:block" : ""
        }`}
      >
      <div className="mx-auto flex max-w-[1200px] flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2.5">
        <BrandLogo />
        <div className="ml-auto flex items-center gap-2 sm:order-3">
          {loggedIn && user ? (
            <>
              {management && (
                <Link
                  href="/console"
                  data-testid="nav-management-entry"
                  className="rounded-full bg-[#FF7A45] px-3 py-1.5 text-xs font-medium text-white shadow-sm transition hover:-translate-y-0.5 hover:bg-[#ff8a5c]"
                >
                  主任台
                </Link>
              )}
              <NotificationBell />
              <UserMenu displayName={user.display_name} role={user.role} avatar={user.avatar} />
            </>
          ) : null}
        </div>
        <nav className="order-3 w-full sm:order-2 sm:ml-auto sm:w-auto">
          <div className="flex flex-wrap items-center gap-0.5 text-sm">
            {links.map((link) => {
              const active = isActive(link.href);
              const highlight = "highlight" in link && link.highlight;
              return (
                <Link
                  key={link.href}
                  href={link.href}
                  data-testid={link.href === "/login?redirectTo=%2Fmessages" ? "nav-login-entry" : undefined}
                  aria-current={active ? "page" : undefined}
                  className={`rounded-full px-3 py-1.5 transition ${
                    highlight
                      ? "bg-[#FF7A45] font-medium text-white shadow-sm hover:bg-[#ff8a5c]"
                      : active
                        ? "bg-orange-50 font-medium text-orange-700"
                        : "text-stone-600 hover:bg-orange-50 hover:text-orange-700"
                  }`}
                >
                  {link.label}
                </Link>
              );
            })}
          </div>
        </nav>
      </div>
      </header>

      <LocationOnboardingModal
        open={locationOpen}
        onClose={dismissLocation}
        onSaved={locationSaved}
        initialLocation={user?.location}
      />
    </>
  );
}
