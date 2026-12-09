"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { useKeyboardOffset } from "@/lib/use-keyboard-offset";
import type { AvatarConfig } from "@/lib/avatar";

/** 视为「管理端」的角色：居委会 / 主持人 / 管理员可看到悬浮工作台入口 */
const MANAGEMENT_ROLES = new Set(["admin", "facilitator", "committee"]);

/** 底部 Tab 不出现的路由：治理台、登录、纯展示页（海报/纪要/公约/报告） */
function shouldShowOn(pathname: string): boolean {
  if (pathname.startsWith("/console")) return false;
  if (pathname.startsWith("/login")) return false;
  if (pathname.includes("/poster") || pathname.includes("/minutes") || pathname.includes("/covenant") || pathname.includes("/report")) {
    return false;
  }
  return true;
}

interface SessionUser {
  id: string;
  display_name: string;
  role: string;
  avatar: AvatarConfig;
}
interface SessionPayload {
  logged_in: boolean;
  user?: SessionUser;
}
interface IssueItem {
  id: string;
  archived?: boolean;
  current_stage?: string;
}

export function MobileTabBar() {
  const pathname = usePathname();
  const keyboardOffset = useKeyboardOffset();
  const [loggedIn, setLoggedIn] = useState(false);
  const [management, setManagement] = useState(false);
  const [roomHref, setRoomHref] = useState("/#issues");
  const [mounted, setMounted] = useState(false);

  // 首次挂载后再读取窗口尺寸，避免 SSR 与客户端不一致
  useEffect(() => setMounted(true), []);

  // 软键盘弹起时给 body 打标，全局 CSS 据此隐藏底部栏并收回底部留白，
  // 确保议见厅输入框不会被底部导航挡住
  useEffect(() => {
    document.body.classList.toggle("yj-keyboard-open", keyboardOffset > 0);
    return () => document.body.classList.remove("yj-keyboard-open");
  }, [keyboardOffset]);

  // 拉取登录态、角色与「当前正在参与」的议题，决定 Tab 高亮与议见厅跳转目标
  useEffect(() => {
    let active = true;
    void fetch("/api/session", { cache: "no-store" })
      .then(async (response) => (response.ok ? ((await response.json()) as SessionPayload) : null))
      .then(async (session) => {
        if (!active) return;
        if (session?.logged_in && session.user) {
          setLoggedIn(true);
          setManagement(MANAGEMENT_ROLES.has(session.user.role));
          try {
            const response = await fetch("/api/issues", { cache: "no-store" });
            if (!response.ok) return;
            const payload = (await response.json()) as { issues?: IssueItem[] };
            const issues = payload.issues ?? [];
            const ongoing = issues.find((issue) => !issue.archived);
            if (ongoing) setRoomHref(`/issue/${ongoing.id}/room`);
          } catch {
            // 拉取失败时回退到首页议题列表
          }
        } else {
          setLoggedIn(false);
          setManagement(false);
        }
      })
      .catch(() => {
        // 网络异常按访客渲染
      });
    return () => {
      active = false;
    };
  }, []);

  // 只有真正渲染底部栏的路由才预留 body 底部留白，避免治理台/登录页多出空白
  useEffect(() => {
    const show = mounted && shouldShowOn(pathname);
    document.body.classList.toggle("yj-has-tabbar", show);
    return () => document.body.classList.remove("yj-has-tabbar");
  }, [mounted, pathname]);

  if (!mounted || !shouldShowOn(pathname)) return null;

  const keyboardOpen = keyboardOffset > 0;
  const inRoom = pathname.startsWith("/issue/");
  const tabs = [
    { key: "home", href: "/", label: "首页", icon: HomeIcon, active: pathname === "/" },
    { key: "room", href: roomHref, label: "议见厅", icon: RoomIcon, active: inRoom },
    { key: "community", href: "/community", label: "社区", icon: CommunityIcon, active: pathname === "/community" },
    { key: "me", href: loggedIn ? "/me" : "/login", label: "我的", icon: MeIcon, active: pathname === "/me" },
  ];

  return (
    <>
      {management && (
        <Link
          href="/console/admin"
          aria-label="进入治理台"
          data-testid="mobile-management-fab"
          className={`yj-tabbar-fab fixed bottom-[calc(var(--yj-tabbar-h)+env(safe-area-inset-bottom)+0.75rem)] right-4 z-40 flex h-12 w-12 items-center justify-center rounded-full bg-orange-600 text-white shadow-lg transition-all duration-300 hover:bg-orange-700 md:hidden ${
            keyboardOpen ? "translate-y-24 opacity-0" : "translate-y-0 opacity-100"
          }`}
        >
          <ConsoleIcon className="h-5 w-5" />
        </Link>
      )}

      <nav
        data-testid="mobile-tab-bar"
        className={`yj-tabbar fixed inset-x-0 bottom-0 z-40 flex items-stretch justify-around border-t border-orange-100/80 bg-[#fffbf5]/95 backdrop-blur transition-transform duration-300 md:hidden ${
          keyboardOpen ? "translate-y-full" : "translate-y-0"
        }`}
        style={{ height: "calc(var(--yj-tabbar-h) + env(safe-area-inset-bottom))" }}
        aria-label="底部导航"
      >
        {tabs.map((tab) => {
          const Icon = tab.icon;
          return (
            <Link
              key={tab.key}
              href={tab.href}
              aria-current={tab.active ? "page" : undefined}
              className={`flex flex-1 flex-col items-center justify-center gap-0.5 yj-press ${
                tab.active ? "text-orange-600" : "text-stone-500"
              }`}
            >
              <span className={`flex h-6 w-6 items-center justify-center ${tab.active ? "scale-110" : ""} transition-transform`}>
                <Icon className="h-5 w-5" />
              </span>
              <span className="text-[10px] leading-none">{tab.label}</span>
            </Link>
          );
        })}
      </nav>
    </>
  );
}

function HomeIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <path d="M3 11.5 12 4l9 7.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M5 10.5V20h14v-9.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M10 20v-5h4v5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function RoomIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <path d="M21 12a8 8 0 0 1-11.3 7.3L4 21l1.7-5.7A8 8 0 1 1 21 12Z" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function CommunityIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <path d="M3 20v-6l3-2.5V20M10 20v-9l3-2.5v11.5M17 20v-7l4-3v10" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function MeIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <circle cx="12" cy="8" r="4" stroke="currentColor" strokeWidth="1.8" />
      <path d="M4 21a8 8 0 0 1 16 0" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}

function ConsoleIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <rect x="3" y="4" width="18" height="13" rx="2" stroke="currentColor" strokeWidth="1.8" />
      <path d="M8 21h8M12 17v4" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
      <path d="M7 9l3 3-3 3M13 15h4" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
