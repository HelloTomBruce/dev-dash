import net from "node:net";
import os from "node:os";
import { NextResponse } from "next/server";
import { isLocalClient } from "@/lib/http/local-guard";
import { getHostAddresses, getRemoteToken } from "@/lib/config";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** TCP 自连探测超时 */
const REACHABLE_TIMEOUT_MS = 600;

/** 从服务端自连指定地址，判断该地址上的端口当前是否可被外部访问 */
function checkReachable(ip: string, port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = net.connect({ host: ip, port });
    const done = (ok: boolean) => {
      socket.destroy();
      resolve(ok);
    };
    socket.setTimeout(REACHABLE_TIMEOUT_MS, () => done(false));
    socket.once("connect", () => done(true));
    socket.once("error", () => done(false));
  });
}

/**
 * 桌面端「远程控制」抽屉信息：令牌本体 + 各网卡访问地址 + 可达性。
 * 仅允许本机调用（令牌是敏感凭据，绝不下发到远程设备）。
 * 返回原始令牌（URL/二维码用），展示分组由前端负责。
 *
 * reachable=false 的典型原因：服务以默认 `-H 127.0.0.1` 启动（未绑定 0.0.0.0），
 * 手机扫描二维码会提示无法访问 —— 前端据此警示。
 */
export async function GET(request: Request) {
  if (!isLocalClient(request)) {
    return NextResponse.json({ error: "仅允许 localhost 调用" }, { status: 403 });
  }

  const token = getRemoteToken();
  // 端口取自请求 Host 头（如 127.0.0.1:3100）
  const host = request.headers.get("host") ?? "";
  const port = host.includes(":") ? host.split(":").pop() : "3100";
  const portNum = Number(port) || 3100;

  const addresses = getHostAddresses();
  const external = addresses.filter((a) => a.kind !== "loopback");
  const reachableResults = await Promise.all(
    external.map((a) => checkReachable(a.ip, portNum))
  );
  const reachableByIp = new Map(
    external.map((a, i) => [a.ip, reachableResults[i]])
  );

  return NextResponse.json({
    enabled: !!token,
    token,
    hostName: os.hostname(),
    port,
    addresses: addresses.map((a) => ({
      ...a,
      // 回环地址视为可达（本机浏览器一直能用）
      reachable: a.kind === "loopback" ? true : (reachableByIp.get(a.ip) ?? false),
    })),
  });
}
