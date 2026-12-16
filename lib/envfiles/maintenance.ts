import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { listManagedCandidatePaths, USER_RC_FILES, PATHS_D_DIR } from "./scanner.ts";

/** 维护操作的注入参数（仅供测试；执行器一律不传） */
export interface MaintenanceOptions {
  homeDir?: string;
  pathsDDir?: string;
  backupDir?: string;
}

export interface EnvFileLines {
  path: string;
  lines: Array<{ lineNumber: number; raw: string }>;
}

export interface RemoveLineResult {
  backupPath: string;
  removedRaw: string;
  lineCountBefore: number;
  lineCountAfter: number;
}

/**
 * 校验路径 ∈ 受管候选清单（/etc/paths、/etc/paths.d/*、zsh rc 全家桶）。
 * 不在清单内的路径一律拒绝，杜绝任意文件读写。
 */
export async function assertManagedPath(filePath: string, opts?: MaintenanceOptions): Promise<void> {
  const home = opts?.homeDir ?? os.homedir();
  const candidates = await listManagedCandidatePaths({ pathsDDir: opts?.pathsDDir });
  // 用户 rc 按 homeDir 重新推导（测试可注入）
  for (const name of USER_RC_FILES) {
    candidates.push(path.join(home, name));
  }
  if (!candidates.includes(filePath)) {
    throw new Error(`安全限制：${filePath} 不在受管环境文件清单内`);
  }
}

/** 读取受管环境文件的带行号内容 */
export async function readEnvFileLines(filePath: string, opts?: MaintenanceOptions): Promise<EnvFileLines> {
  await assertManagedPath(filePath, opts);
  const content = await fs.readFile(filePath, "utf8");
  const lines = content.split("\n").map((raw, i) => ({ lineNumber: i + 1, raw }));
  return { path: filePath, lines };
}

/**
 * 精确删除用户 shell rc 文件中的一行（仅限用户 rc，系统 paths 文件走 sudo 命令）。
 * 三重防错删：
 *   1. 路径必须在受管清单内且位于用户 home 下
 *   2. 行号在范围内
 *   3. 该行原文与调用方提供的 expectedRaw 全文一致（防文件已变化后错删）
 * 删除前自动整文件备份。
 */
export async function removeRcLine(
  filePath: string,
  lineNumber: number,
  expectedRaw: string,
  opts?: MaintenanceOptions,
): Promise<RemoveLineResult> {
  const home = opts?.homeDir ?? os.homedir();

  // 1. 仅允许用户 home 下的 zsh rc
  if (path.dirname(filePath) !== home || !USER_RC_FILES.includes(path.basename(filePath))) {
    throw new Error(`安全限制：仅允许编辑用户 home 下的 zsh 配置文件，拒绝操作 ${filePath}`);
  }
  await assertManagedPath(filePath, opts);

  // 2. 行号合法
  if (!Number.isInteger(lineNumber) || lineNumber < 1) {
    throw new Error(`参数错误：非法行号 ${lineNumber}`);
  }

  const original = await fs.readFile(filePath, "utf8");
  const originalMode = (await fs.stat(filePath)).mode & 0o777; // 写回后保持原权限
  const lines = original.split("\n");
  if (lineNumber > lines.length) {
    throw new Error(`参数错误：行号 ${lineNumber} 超出文件范围（共 ${lines.length} 行）`);
  }
  const index = lineNumber - 1;
  const actualRaw = lines[index];
  if (actualRaw.trim() !== expectedRaw.trim()) {
    throw new Error(
      `安全限制：第 ${lineNumber} 行内容已变化（期望 "${expectedRaw}"，实际 "${actualRaw}"），拒绝删除`,
    );
  }
  const newLines = lines.filter((_, i) => i !== index);

  // 3. 备份（毫秒级时间戳 + 随机后缀，杜绝并发碰撞；收紧权限，rc 可能含 token 类 export）
  const backupDir = opts?.backupDir ?? path.join(home, ".dev-dash-backups");
  await fs.mkdir(backupDir, { recursive: true, mode: 0o700 });
  const stamp = new Date().toISOString().replace(/[-:T.]/g, "").slice(0, 17); // 含毫秒
  const nonce = Math.random().toString(36).slice(2, 8);
  const backupPath = path.join(backupDir, `${path.basename(filePath)}.${stamp}.${nonce}.bak`);
  await fs.writeFile(backupPath, original, { encoding: "utf8", mode: 0o600 });

  // 4. 原子写回：先写同目录临时文件再 rename，避免崩溃导致半写；保留原文件权限
  const tmpPath = `${filePath}.devdash-tmp-${stamp}`;
  await fs.writeFile(tmpPath, newLines.join("\n"), { encoding: "utf8", mode: originalMode });
  await fs.rename(tmpPath, filePath);

  return {
    backupPath,
    removedRaw: actualRaw,
    lineCountBefore: lines.length,
    lineCountAfter: newLines.length,
  };
}

/**
 * 生成 paths.d 文件的清理命令（不执行，sudo 需要用户交互输入密码）。
 * 仅接受 /etc/paths.d 目录下的直接子文件。
 */
export async function buildPathsDRemoveCommand(filePath: string, opts?: MaintenanceOptions): Promise<string> {
  const pathsDDir = opts?.pathsDDir ?? PATHS_D_DIR;
  if (path.dirname(filePath) !== pathsDDir) {
    throw new Error(`安全限制：仅支持生成 ${pathsDDir} 目录下文件的清理命令`);
  }
  await assertManagedPath(filePath, opts);
  return `sudo rm ${filePath}`;
}
