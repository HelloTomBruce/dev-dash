import os from "node:os";
import { NextResponse } from "next/server";
import { runScan } from "@/lib/scan";
import { healthProviders } from "@/lib/health/providers";
import { withTimeout, isTimeout } from "@/lib/utils/timeout";
import { SERVICE_ACTIONS } from "@/lib/actions/meta";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const CACHE_TTL_MS = 10_000;
let cache: { at: number; payload: unknown } | null = null;

/**
 * 远程控制总览（/remote 首屏单次往返）：
 * 已安装服务的运行状态 + 对应启停动作引用。
 * 复用扫描缓存与健康检查探针，10s 响应缓存。
 */
export async function GET(request: Request) {
  const force = new URL(request.url).searchParams.get("force") === "1";
  if (!force && cache && Date.now() - cache.at < CACHE_TTL_MS) {
    return NextResponse.json(cache.payload);
  }

  try {
    const scan = await runScan(false);
    const services = [];
    for (const tool of scan.tools) {
      const service = SERVICE_ACTIONS[tool.id];
      if (!service || tool.status !== "ok") continue;

      let status = "stopped";
      let detail: string | null = null;
      const probe = healthProviders[tool.id];
      if (probe) {
        try {
          const out = await withTimeout(probe(), 9000);
          status = isTimeout(out) ? "stopped" : out.status;
          detail = isTimeout(out) ? "健康检查超时" : out.detail;
        } catch (e) {
          detail = String(e).slice(0, 120);
        }
      }

      services.push({
        toolId: tool.id,
        name: tool.name,
        status,
        detail,
        start: service.start,
        stop: service.stop,
      });
    }

    const payload = {
      hostName: os.hostname(),
      scannedAt: scan.scannedAt,
      services,
    };
    cache = { at: Date.now(), payload };
    return NextResponse.json(payload);
  } catch (err) {
    return NextResponse.json({ error: String(err) }, { status: 500 });
  }
}
