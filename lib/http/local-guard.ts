/**
 * 请求来源判定（本机 vs 远程）。
 *
 * 关键事实（实测 Next.js 16 dev/start 直连场景）：
 *   - x-forwarded-for / x-real-ip 等转发头**可被客户端伪造**且原样透传，
 *     Next 仅在头缺失时才注入真实 socket 地址 —— 因此这些头一律不可信；
 *   - App Router 的 Request/NextRequest 没有公开的 socket 访问 API。
 *
 * 解决方案：instrumentation.ts 在 HTTP server 最早点（request 事件）把
 * `socket.remoteAddress` 强制写入 `x-devdash-peer`（覆盖客户端任何伪造值）。
 * 此处只信任该注入头；头缺失（异常部署）时按远程处理，由会话鉴权兜底（fail-closed）。
 */

import { hasValidRemoteSession } from "@/lib/auth/session";

/** 由 instrumentation.ts 从 TCP socket 注入的对端地址头（唯一可信来源） */
export const PEER_HEADER = "x-devdash-peer";

/** 判断 IP 是否回环地址（含 IPv4-mapped IPv6 形式与整个 127/8 段） */
function isLoopbackIp(ip: string): boolean {
  return (
    ip === "::1" ||
    ip === "::ffff:127.0.0.1" ||
    ip.startsWith("127.")
  );
}

/** 取可信对端地址（未经注入时为 null） */
export function getPeerAddress(request: Request): string | null {
  return request.headers.get(PEER_HEADER);
}

/** 判断请求是否来自本机回环地址 */
export function isLocalClient(request: Request): boolean {
  const peer = getPeerAddress(request);
  if (peer === null) return false; // 未见注入头 → 按远程处理（fail-closed）
  return isLoopbackIp(peer);
}

/**
 * 受信任请求 = 本机请求 或 已配对的远程会话。
 * 动作执行类接口（/api/action 等）据此放行远程已认证设备。
 */
export function isTrustedRequest(request: Request): boolean {
  return isLocalClient(request) || hasValidRemoteSession(request);
}
