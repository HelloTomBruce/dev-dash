import { NextResponse } from "next/server";
import { analyzeEnvFiles } from "@/lib/envfiles/aggregate";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  // 实时扫描无缓存；如需与 doctor 一致的 force 语义，未来加缓存时在此处理
  try {
    const result = await analyzeEnvFiles();
    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json(
      { error: String(err) },
      { status: 500 }
    );
  }
}
