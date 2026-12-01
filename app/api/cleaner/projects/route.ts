import { NextResponse } from "next/server";
import { measureProjectDepSizes, scanProjectDeps } from "@/lib/cleaner/projects";
import { isTrustedRequest } from "@/lib/http/local-guard";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_SIZE_BATCH = 80;

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const root = searchParams.get("root");
  const force = searchParams.get("force") === "1";

  try {
    const result = await scanProjectDeps(root, force);
    return NextResponse.json(result);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const isClientErr =
      msg.includes("扫描目录") || msg.includes("扫描路径");
    return NextResponse.json(
      { error: msg },
      { status: isClientErr ? 400 : 500 }
    );
  }
}

export async function POST(request: Request) {
  if (!isTrustedRequest(request)) {
    return NextResponse.json(
      { error: "仅允许 localhost 或已配对的远程设备调用" },
      { status: 403 }
    );
  }

  let body: { paths?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "请求体必须是 JSON" }, { status: 400 });
  }

  if (!Array.isArray(body.paths)) {
    return NextResponse.json({ error: "paths 必须是字符串数组" }, { status: 400 });
  }

  const paths = body.paths
    .filter((p): p is string => typeof p === "string" && p.trim().length > 0)
    .slice(0, MAX_SIZE_BATCH);

  try {
    const sizes = await measureProjectDepSizes(paths);
    return NextResponse.json({ sizes });
  } catch (err) {
    return NextResponse.json({ error: String(err) }, { status: 500 });
  }
}
