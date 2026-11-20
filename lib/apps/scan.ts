import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { run, shQuote } from "@/lib/detectors/utils/shell";

/**
 * macOS 应用（.app bundle）探测。
 *
 * 扫描固定目录（/Applications、~/Applications、/System/Applications 及其一层子目录），
 * 结果缓存 60s（与 lib/actions/caches.ts 同节奏）。
 * 应用名即白名单：动作执行器只接受扫描结果中存在的名字。
 */

export interface AppEntry {
  /** bundle 名（不含 .app 后缀），如 "Google Chrome" */
  name: string;
  /** bundle 绝对路径 */
  path: string;
}

/** 扫描根目录；System/Applications 需再向下一层（Utilities 等） */
const SCAN_ROOTS = ["/Applications", "/System/Applications"];

let appsCache: { at: number; apps: AppEntry[] } | null = null;
const CACHE_TTL_MS = 60_000;

async function listAppsIn(dir: string, depth: number, out: AppEntry[]): Promise<void> {
  let entries: string[];
  try {
    entries = await fs.readdir(dir);
  } catch {
    return; // 目录不存在（如 ~/Applications）直接跳过
  }
  for (const entry of entries) {
    const full = path.join(dir, entry);
    if (entry.endsWith(".app")) {
      out.push({ name: entry.slice(0, -4), path: full });
    } else if (depth > 0) {
      // /System/Applications/Utilities/计算器.app 这类嵌套
      await listAppsIn(full, depth - 1, out);
    }
  }
}

/** 已安装应用列表（按名称排序） */
export async function getInstalledApps(): Promise<AppEntry[]> {
  if (appsCache && Date.now() - appsCache.at < CACHE_TTL_MS) {
    return appsCache.apps;
  }
  const apps: AppEntry[] = [];
  await Promise.all([
    ...SCAN_ROOTS.map((root) => listAppsIn(root, 1, apps)),
    listAppsIn(path.join(os.homedir(), "Applications"), 0, apps),
  ]);
  // 去重（同名 bundle 取首个，/Applications 优先于系统目录）
  const seen = new Set<string>();
  const unique = apps.filter((a) => {
    if (seen.has(a.path)) return false;
    seen.add(a.path);
    return true;
  });
  unique.sort((a, b) => a.name.localeCompare(b.name, "zh-Hans-CN"));
  appsCache = { at: Date.now(), apps: unique };
  return unique;
}

/** 按名字精确查找（动作参数白名单校验用） */
export async function findApp(name: string): Promise<AppEntry | null> {
  const apps = await getInstalledApps();
  return apps.find((a) => a.name === name) ?? null;
}

/** 应用是否在运行：进程名精确匹配 + bundle 路径兜底（长名进程 p_comm 会被截断） */
export async function isAppRunning(app: AppEntry): Promise<boolean> {
  const cmd = `pgrep -x ${shQuote(app.name)} || pgrep -f ${shQuote(app.path + "/Contents/MacOS")}`;
  const res = await run(cmd, 4000);
  return res.ok && res.stdout.trim().length > 0;
}

/** 批量运行状态检查（限制数量，避免一次拉起几十个 pgrep） */
export async function checkAppsRunning(
  apps: AppEntry[],
  max = 30
): Promise<Record<string, boolean>> {
  const slice = apps.slice(0, max);
  const results = await Promise.all(slice.map((a) => isAppRunning(a)));
  return Object.fromEntries(slice.map((a, i) => [a.name, results[i]]));
}

/** 名称搜索（大小写不敏感的子串匹配，前缀命中优先） */
export async function searchApps(
  q: string,
  limit = 30
): Promise<AppEntry[]> {
  const apps = await getInstalledApps();
  const query = q.trim().toLowerCase();
  const matched = query
    ? apps.filter((a) => a.name.toLowerCase().includes(query))
    : apps;
  const ranked = [...matched].sort((a, b) => {
    const pa = a.name.toLowerCase().startsWith(query) ? 0 : 1;
    const pb = b.name.toLowerCase().startsWith(query) ? 0 : 1;
    return pa - pb || a.name.localeCompare(b.name, "zh-Hans-CN");
  });
  return ranked.slice(0, limit);
}
