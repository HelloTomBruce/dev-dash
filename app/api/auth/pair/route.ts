import { NextResponse } from "next/server";
import { buildSessionCookie, isValidToken } from "@/lib/auth/session";
import { checkRateLimit, rateLimitKeyFromRequest } from "@/lib/auth/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** 配对尝试限流：每客户端 5 分钟 10 次 */
const RATE_LIMIT = 10;
const RATE_WINDOW_MS = 5 * 60_000;

/**
 * 远程设备配对：提交配对令牌换取会话 Cookie。
 * 恒时比较 + 按客户端 IP 限流，防止爆破。
 */
export async function POST(request: Request) {
  const rl = checkRateLimit(rateLimitKeyFromRequest(request), RATE_LIMIT, RATE_WINDOW_MS);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: `尝试过于频繁，请 ${Math.ceil(rl.retryAfterMs / 1000)}s 后再试` },
      { status: 429, headers: { "Retry-After": String(Math.ceil(rl.retryAfterMs / 1000)) } }
    );
  }

  let body: { token?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "请求体必须是 JSON" }, { status: 400 });
  }

  const token = body.token?.trim() ?? "";
  if (!token) {
    return NextResponse.json({ error: "请输入配对令牌" }, { status: 400 });
  }
  if (!isValidToken(token)) {
    return NextResponse.json(
      { error: "配对令牌不正确" },
      { status: 401 }
    );
  }

  return NextResponse.json(
    { ok: true },
    { headers: { "Set-Cookie": buildSessionCookie(token) } }
  );
}
