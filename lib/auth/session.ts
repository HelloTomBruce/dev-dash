import { createHash, timingSafeEqual } from "node:crypto";
import { getRemoteToken } from "@/lib/config";

/**
 * 远程控制会话：配对令牌换 HttpOnly Cookie。
 *
 * 模型：桌面端（localhost）永远免鉴权；远程设备在 /remote 页输入一次令牌，
 * 服务端 Set-Cookie（HttpOnly，浏览器 JS 不可读），有效期 90 天。
 * 会话值即令牌本体，与 ~/.dev-dash/config.json 中存储值恒时比较。
 */

export const SESSION_COOKIE = "dd_session";
export const SESSION_MAX_AGE_S = 90 * 24 * 3600;

/** 从 Cookie 头解析指定项（不引入依赖） */
export function getCookie(request: Request, name: string): string | null {
  const header = request.headers.get("cookie");
  if (!header) return null;
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    if (part.slice(0, idx).trim() === name) {
      try {
        return decodeURIComponent(part.slice(idx + 1).trim());
      } catch {
        return null;
      }
    }
  }
  return null;
}

/** 恒时字符串比较：先做 SHA-256 摘要再 timingSafeEqual，避免长度信息泄露 */
export function safeEqualStrings(a: string, b: string): boolean {
  const ha = createHash("sha256").update(a).digest();
  const hb = createHash("sha256").update(b).digest();
  return timingSafeEqual(ha, hb);
}

/** 校验令牌是否正确（配对接口用） */
export function isValidToken(input: string): boolean {
  const token = getRemoteToken();
  if (!token || !input) return false;
  return safeEqualStrings(input, token);
}

/** 请求是否携带有效的远程会话 Cookie */
export function hasValidRemoteSession(request: Request): boolean {
  const token = getRemoteToken();
  if (!token) return false;
  const session = getCookie(request, SESSION_COOKIE);
  if (!session) return false;
  return safeEqualStrings(session, token);
}

/** 配对成功后的 Set-Cookie 值 */
export function buildSessionCookie(token: string): string {
  return `${SESSION_COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_MAX_AGE_S}`;
}

/** 退出登录的 Set-Cookie 值（立即过期） */
export function buildClearCookie(): string {
  return `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`;
}
