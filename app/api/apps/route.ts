import { NextResponse } from "next/server";
import { checkAppsRunning, findApp, searchApps, type AppEntry } from "@/lib/apps/scan";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * macOS 应用列表（远程控制 /remote 页用）。
 *   ?q=<关键词>   名称搜索（缺省返回前 40 个）
 *   ?check=a,b,c  对指定应用（须已安装）附加运行状态（收藏置顶用）
 * 返回结果自带前 20 项的运行状态，手机端搜索单次往返即可渲染。
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const q = url.searchParams.get("q") ?? "";
  const check = (url.searchParams.get("check") ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

  try {
    const apps = await searchApps(q, 40);

    // 运行状态探测对象：收藏（check 参数）+ 搜索结果前 20 项
    const targets: AppEntry[] = [];
    const seen = new Set<string>();
    const add = (app: AppEntry | null) => {
      if (app && !seen.has(app.path)) {
        seen.add(app.path);
        targets.push(app);
      }
    };
    // check 命中且已安装的应用 → 完整条目返回（收藏置顶区渲染用）
    const checkedApps = (
      await Promise.all(check.slice(0, 30).map((n) => findApp(n)))
    ).filter((a): a is AppEntry => a !== null);
    checkedApps.forEach(add);
    apps.slice(0, 20).forEach(add);

    const running = await checkAppsRunning(targets, 40);
    return NextResponse.json({
      apps: apps.map((a) => ({ name: a.name, path: a.path })),
      checkedApps: checkedApps.map((a) => ({ name: a.name, path: a.path })),
      running,
    });
  } catch (err) {
    return NextResponse.json({ error: String(err) }, { status: 500 });
  }
}
