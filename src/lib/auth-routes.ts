/**
 * 认证路由规则（纯函数，供 middleware 与登录页复用）。
 * 只放“哪些路径要登录、登录后回跳哪里”这类可测试的判断。
 */

const PROTECTED_PATTERN = /^\/(messages|me|console)(\/|$)/;

export function isProtectedPath(pathname: string): boolean {
  return PROTECTED_PATTERN.test(pathname);
}

/** 防开放重定向：只允许站内绝对路径，且不允许回到登录页 */
export function safeRedirectPath(value: string | null | undefined, fallback = "/"): string {
  if (!value) return fallback;
  const path = value.trim();
  if (!path.startsWith("/") || path.startsWith("//")) return fallback;
  if (path.startsWith("/login")) return fallback;
  return path;
}

export function loginUrlFor(pathname: string, search = ""): string {
  return `/login?redirectTo=${encodeURIComponent(`${pathname}${search}`)}`;
}
