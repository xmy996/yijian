import { NextResponse } from "next/server";

/**
 * 二维码同源代理：只为本站的议见厅 / 纪要链接生成二维码，
 * 避免把接口变成任意内容的开放代理，同时让 Canvas 绘制不被跨域污染。
 */
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const raw = searchParams.get("url") ?? "";
  const sizeParam = Number(searchParams.get("size"));
  const size = Math.min(600, Math.max(120, Number.isFinite(sizeParam) ? Math.round(sizeParam) : 260));

  let target: URL;
  try {
    target = new URL(raw);
  } catch {
    return NextResponse.json({ error: "INVALID_URL" }, { status: 400 });
  }
  const requestHost = new URL(request.url).host;
  const headerHost = (request.headers.get("host") ?? "").trim();
  const forwardedHost = (request.headers.get("x-forwarded-host") ?? "").split(",")[0]?.trim() ?? "";
  const allowedHosts = new Set([requestHost, headerHost, forwardedHost].filter(Boolean));
  if (
    !/^https?:$/.test(target.protocol) ||
    !allowedHosts.has(target.host) ||
    !(
      target.pathname.startsWith("/issue/") ||
      target.pathname.startsWith("/card/") ||
      target.pathname === "/" ||
      target.pathname === "/community" ||
      target.pathname === "/login"
    )
  ) {
    return NextResponse.json({ error: "URL_NOT_ALLOWED", message: "只允许为本站议题与社区页面生成二维码" }, { status: 400 });
  }

  try {
    const response = await fetch(
      `https://api.qrserver.com/v1/create-qr-code/?size=${size}x${size}&margin=10&data=${encodeURIComponent(
        target.toString()
      )}`,
      { next: { revalidate: 86400 } }
    );
    if (!response.ok) throw new Error(`qr service ${response.status}`);
    const buffer = await response.arrayBuffer();
    return new NextResponse(buffer, {
      headers: {
        "Content-Type": response.headers.get("content-type") ?? "image/png",
        "Cache-Control": "public, max-age=86400, s-maxage=86400",
      },
    });
  } catch {
    return NextResponse.json(
      { error: "QR_UNAVAILABLE", message: "二维码服务暂时不可用，长图仍可生成" },
      { status: 502 }
    );
  }
}
