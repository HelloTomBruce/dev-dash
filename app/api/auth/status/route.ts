import os from "node:os";
import { NextResponse } from "next/server";
import { hasValidRemoteSession } from "@/lib/auth/session";
import { getRemoteStatus } from "@/lib/config";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** /remote 页启动时探测：是否已启用远程、当前是否已配对 */
export async function GET(request: Request) {
  const status = getRemoteStatus();
  return NextResponse.json({
    enabled: status.enabled,
    authenticated: hasValidRemoteSession(request),
    hostName: os.hostname(),
  });
}
