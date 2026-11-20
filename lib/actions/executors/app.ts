import { shQuote } from "@/lib/detectors/utils/shell";
import { findApp, type AppEntry } from "@/lib/apps/scan";
import { exec } from "../exec";
import type { ActionExecutor } from "../types";

/**
 * macOS 应用控制动作。
 *
 * 应用名必须命中本机扫描结果（lib/apps/scan.ts 的动态白名单），
 * 命令经 shQuote 转义，杜绝注入。
 */

/** 参数校验：应用名必须在已安装列表中（白名单语义） */
export async function requireApp(
  params: Record<string, string> | undefined
): Promise<AppEntry> {
  const name = params?.name?.trim();
  if (!name || name.length > 128 || /[/\\\n\r\0]/.test(name)) {
    throw new Error(`非法应用名: ${name ?? "(空)"}`);
  }
  const app = await findApp(name);
  if (!app) {
    throw new Error(`本机未安装该应用: ${name}`);
  }
  return app;
}

/** AppleScript 字符串转义（反斜杠与双引号） */
function escapeAppleScript(s: string): string {
  return s.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

export const appExecutors: Record<string, ActionExecutor> = {
  "app.launch": async (p) => {
    const app = await requireApp(p);
    return exec("app.launch", `open -a ${shQuote(app.name)}`, 15_000);
  },
  "app.quit": async (p) => {
    const app = await requireApp(p);
    return exec(
      "app.quit",
      `osascript -e ${shQuote(`quit app "${escapeAppleScript(app.name)}"`)}`,
      15_000
    );
  },
  "app.force-quit": async (p) => {
    const app = await requireApp(p);
    return exec("app.force-quit", `killall ${shQuote(app.name)}`, 10_000);
  },
};
