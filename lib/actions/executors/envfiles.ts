import { assertManagedPath, buildPathsDRemoveCommand, readEnvFileLines, removeRcLine } from "@/lib/envfiles/maintenance";
import type { ActionExecutor } from "../types";

/**
 * 环境文件维护动作。
 * 安全模型（对齐 ADR《命令白名单注册表与 API 网关》）：
 *   - 只接受受管清单内的文件路径（lib/envfiles/maintenance.ts 二次校验）
 *   - rc 删行：整行原文精确匹配 + 自动备份，仅限用户 home 下的 zsh 配置
 *   - paths.d / /etc/paths：root 文件不代跑 sudo，只生成精确命令供用户复制执行
 */
export const envfileExecutors: Record<string, ActionExecutor> = {
  "envfile.read": async (p) => {
    const start = Date.now();
    const filePath = p?.path?.trim();
    if (!filePath) {
      throw new Error("参数错误：必须提供 path");
    }
    await assertManagedPath(filePath);
    const { lines } = await readEnvFileLines(filePath);
    const MAX_LINES = 400;
    // 先截断再拼接，避免大文件无谓的字符串拼接
    const shown = lines.slice(0, MAX_LINES);
    const numbered = shown.map((l) => `${String(l.lineNumber).padStart(4)}  ${l.raw}`).join("\n");
    const output =
      lines.length > MAX_LINES
        ? `${numbered}\n...（共 ${lines.length} 行，已截断）`
        : numbered || "（空文件）";

    return {
      ok: true,
      actionId: "envfile.read",
      command: `（fs.readFile 只读查看，未执行 shell）${filePath}`,
      output,
      error: null,
      durationMs: Date.now() - start,
    };
  },

  "envfile.removeLine": async (p) => {
    const start = Date.now();
    const filePath = p?.path?.trim();
    const lineStr = p?.lineNumber?.trim();
    const expectedRaw = p?.expectedRaw;
    if (!filePath || !lineStr || expectedRaw === undefined || expectedRaw === "") {
      throw new Error("参数错误：必须提供 path / lineNumber / expectedRaw");
    }
    if (!/^[1-9]\d*$/.test(lineStr)) {
      throw new Error(`参数错误：lineNumber 必须为正整数，收到 ${lineStr}`);
    }

    const { backupPath, removedRaw } = await removeRcLine(filePath, parseInt(lineStr, 10), expectedRaw);

    return {
      ok: true,
      actionId: "envfile.removeLine",
      command: `移除 ${filePath} 第 ${lineStr} 行（备份：${backupPath}）`,
      output: [
        `已移除：${removedRaw.trim()}`,
        `备份文件：${backupPath}`,
        "对当前已打开的终端不生效，新开终端窗口后生效。",
      ].join("\n"),
      error: null,
      durationMs: Date.now() - start,
    };
  },

  "envfile.pathsDRemoveCommand": async (p) => {
    const start = Date.now();
    const filePath = p?.path?.trim();
    if (!filePath) {
      throw new Error("参数错误：必须提供 path");
    }
    const cmd = await buildPathsDRemoveCommand(filePath);

    return {
      ok: true,
      actionId: "envfile.pathsDRemoveCommand",
      command: `（仅生成命令，未执行）${cmd}`,
      output: cmd,
      error: null,
      durationMs: Date.now() - start,
    };
  },
};
