import { NextResponse } from "next/server";
import { isLocalClient } from "@/lib/http/local-guard";
import { clearRemoteToken, ensureRemoteToken, resetRemoteToken } from "@/lib/config";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** 生成/重新生成配对令牌（旧令牌立即失效，已配对设备需重新配对）。返回原始令牌。 */
export async function POST(request: Request) {
  if (!isLocalClient(request)) {
    return NextResponse.json({ error: "仅允许 localhost 调用" }, { status: 403 });
  }
  const action = new URL(request.url).searchParams.get("action");
  const remote = action === "reset" ? resetRemoteToken() : ensureRemoteToken();
  return NextResponse.json({
    ok: true,
    token: remote.token,
    createdAt: remote.createdAt,
  });
}

/** 停用远程控制（删除令牌，所有远程设备立即失去访问权） */
export async function DELETE(request: Request) {
  if (!isLocalClient(request)) {
    return NextResponse.json({ error: "仅允许 localhost 调用" }, { status: 403 });
  }
  clearRemoteToken();
  return NextResponse.json({ ok: true });
}
