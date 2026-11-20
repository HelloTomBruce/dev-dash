import { NextResponse } from "next/server";
import { buildClearCookie } from "@/lib/auth/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** 退出远程控制会话（清除 Cookie） */
export async function POST() {
  return NextResponse.json({ ok: true }, { headers: { "Set-Cookie": buildClearCookie() } });
}
