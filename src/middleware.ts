import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { isProtectedPath, loginUrlFor, safeRedirectPath } from "@/lib/auth-routes";

/**
 * 路由守卫：
 * - /me、/console 未登录 → /login?redirectTo=<原路径>
 * - 已登录访问 /login → 首页
 * - 只匹配这三类路径，避免拖慢公开页面的首屏。
 */
/**
 * 明显的脚本 / 爬虫 UA：在 API 层直接拒绝，避免被批量刷接口。
 * 只拦 API，不拦页面（页面仍由登录守卫控制）。
 */
const BOT_UA = /python-requests|python-urllib|scrapy|curl\/|wget\/|go-http-client|java\/|okhttp|libwww-perl|axios\//i;

export async function middleware(request: NextRequest) {
  const { pathname, search } = request.nextUrl;

  // API 层 UA 过滤：curl / python-requests 等脚本直接 403
  if (pathname.startsWith("/api/")) {
    const ua = request.headers.get("user-agent") ?? "";
    if (BOT_UA.test(ua)) {
      return NextResponse.json(
        { error: "BOT_BLOCKED", message: "检测到自动化脚本访问，请使用浏览器正常使用议见。" },
        { status: 403 }
      );
    }
    return NextResponse.next();
  }

  const isLogin = pathname === "/login";
  if (!isLogin && !isProtectedPath(pathname)) return NextResponse.next();

  const hasAuthCookie = request.cookies
    .getAll()
    .some((cookie) => cookie.name.startsWith("sb-") && cookie.name.includes("auth-token"));

  if (!hasAuthCookie) {
    if (isLogin) return NextResponse.next();
    return NextResponse.redirect(new URL(loginUrlFor(pathname, search), request.url));
  }

  let response = NextResponse.next({ request });
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anon) return response;

  const supabase = createServerClient(url, anon, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (items: Array<{ name: string; value: string; options?: Record<string, unknown> }>) => {
        items.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        items.forEach(({ name, value, options }) =>
          response.cookies.set(name, value, options as Parameters<typeof response.cookies.set>[2])
        );
      },
    },
  });

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    if (isLogin) return response;
    return NextResponse.redirect(new URL(loginUrlFor(pathname, search), request.url));
  }

  if (isLogin) {
    // 已登录访问登录页：尊重 redirectTo（例如 /login?redirectTo=%2Fme），不把“我的”弹回消息页
    const target = safeRedirectPath(request.nextUrl.searchParams.get("redirectTo"), "/");
    return NextResponse.redirect(new URL(target, request.url));
  }
  return response;
}

export const config = {
  matcher: ["/api/:path*", "/login", "/messages/:path*", "/me/:path*", "/console/:path*"],
};
