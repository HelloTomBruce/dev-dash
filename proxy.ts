import { NextResponse, type NextRequest } from "next/server";
import { isLocalClient } from "@/lib/http/local-guard";
import { hasValidRemoteSession } from "@/lib/auth/session";
import { getRemoteToken } from "@/lib/config";

/**
 * 全局鉴权代理（Next.js 16 以 proxy.ts 取代 middleware.ts，默认 Node runtime）。
 *
 * 默认部署（-H 127.0.0.1）下所有请求都是本机来源，本代理等于透明。
 * 远程模式（dev:remote / start:remote 绑定 0.0.0.0）下：
 *   - 本机请求 → 放行（桌面端体验不变）
 *   - /remote 页面与 /api/auth/* → 放行（配对入口本身）
 *   - 其余远程请求 → 必须已启用令牌且携带有效会话 Cookie，
 *     否则 API 返回 401、页面重定向到 /remote
 */

/** 无需鉴权的路径前缀 */
const PUBLIC_PATHS = [/^\/remote$/, /^\/api\/auth\//];

function deny(request: NextRequest, reason: string): NextResponse {
  if (request.nextUrl.pathname.startsWith("/api/")) {
    return NextResponse.json({ error: reason }, { status: 401 });
  }
  const url = request.nextUrl.clone();
  url.pathname = "/remote";
  url.search = `?reason=${encodeURIComponent(reason)}`;
  return NextResponse.redirect(url);
}

export default function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // 配对入口放行
  if (PUBLIC_PATHS.some((re) => re.test(pathname))) {
    return NextResponse.next();
  }

  // 本机请求放行（桌面端零变化）
  if (isLocalClient(request)) {
    return NextResponse.next();
  }

  // 远程请求：必须启用远程控制且已完成配对
  if (!getRemoteToken()) {
    return deny(request, "远程访问未启用：请先在本机 DevDash「远程控制」中生成配对令牌");
  }
  if (!hasValidRemoteSession(request)) {
    return deny(request, "未配对：请在下方输入本机 DevDash 生成的配对令牌");
  }
  return NextResponse.next();
}

export const config = {
  /**
   * 排除框架静态资源与 public 文件；
   * /remote 与 /api/auth 在代理体内放行（需要给未配对设备返回页面/接口）。
   */
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|icon.svg|file.svg|globe.svg|next.svg|vercel.svg|window.svg).*)",
  ],
};
