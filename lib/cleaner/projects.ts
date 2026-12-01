import fs from "node:fs/promises";
import type { Dirent } from "node:fs";
import path from "node:path";
import os from "node:os";
import { runArgs } from "@/lib/detectors/utils/shell";
import { formatBytes } from "@/lib/utils";
import {
  PROJECT_BLOCKED_ANCESTORS,
  PROJECT_BUILD_CACHE_NAMES,
  PROJECT_VENV_NAMES,
} from "./project-rules";

export type ProjectDepKind = "node_modules" | "python-venv" | "rust-target" | "build-cache";

export interface ProjectDepTarget {
  id: string;
  projectName: string;
  projectPath: string;
  name: string;
  kind: ProjectDepKind;
  kindLabel: string;
  path: string;
  displayPath: string;
  relativePath: string;
  sizeBytes: number | null;
  humanSize: string | null;
  lastModifiedAt: string;
  projectActiveAt: string;
  daysInactive: number;
  isProtected: boolean;
}

export interface ProjectDepsScanResult {
  rootPath: string;
  displayRoot: string;
  scannedAt: string;
  durationMs: number;
  targets: ProjectDepTarget[];
}

const MAX_SCAN_DEPTH = 5;
const SIZE_CACHE_TTL_MS = 5 * 60_000;
const DU_CONCURRENCY = 12;

/** 不进入扫描的目录（避免误删静态资源、版本控制或无意义递归） */
const SKIP_WALK_DIRS = new Set([
  ".git",
  ".svn",
  ".hg",
  ...PROJECT_BLOCKED_ANCESTORS,
  "dist",
  "build",
  "out",
  "__pycache__",
  ".cache",
  ".pytest_cache",
  ".mypy_cache",
  ".ruff_cache",
]);

/** 进程内大小缓存：避免重复 du -sk 阻塞交互 */
const sizeCache = new Map<string, { sizeBytes: number; cachedAt: number }>();

export function invalidateDepSizeCache(paths: string[]): void {
  for (const p of paths) {
    sizeCache.delete(p);
  }
}

function getCachedSize(dirPath: string): number | null {
  const entry = sizeCache.get(dirPath);
  if (!entry) return null;
  if (Date.now() - entry.cachedAt > SIZE_CACHE_TTL_MS) {
    sizeCache.delete(dirPath);
    return null;
  }
  return entry.sizeBytes;
}

/** 校验并规范化扫描根目录（限制在用户 $HOME 子目录内） */
export async function resolveScanRoot(rawRoot?: string | null): Promise<string> {
  const home = path.resolve(os.homedir());
  const defaultRoot = path.join(home, "code");
  const trimmed = rawRoot?.trim();
  const expanded = !trimmed
    ? defaultRoot
    : trimmed === "~"
    ? home
    : trimmed.startsWith("~/")
    ? path.join(home, trimmed.slice(2))
    : trimmed;

  const resolved = path.resolve(expanded);
  if (resolved === home || !resolved.startsWith(home + path.sep)) {
    throw new Error(`扫描目录必须位于主目录下的子目录中（当前: ${resolved}）`);
  }

  let stat;
  try {
    stat = await fs.stat(resolved);
  } catch {
    throw new Error(`扫描目录不存在: ${resolved}`);
  }
  if (!stat.isDirectory()) {
    throw new Error(`扫描路径不是目录: ${resolved}`);
  }
  return resolved;
}

async function isFile(filePath: string): Promise<boolean> {
  try {
    const s = await fs.stat(filePath);
    return s.isFile();
  } catch {
    return false;
  }
}

async function getStatMtimeMs(targetPath: string): Promise<number> {
  try {
    const s = await fs.lstat(targetPath);
    return s.mtimeMs;
  } catch {
    return 0;
  }
}

/** 估算顶级项目目录最近一次活跃时间（取项目目录、manifest 与 git HEAD 记录的最新时间） */
async function getProjectActivityMs(projectPath: string): Promise<number> {
  const candidates = [
    projectPath,
    path.join(projectPath, ".git", "logs", "HEAD"),
    path.join(projectPath, ".git", "index"),
    path.join(projectPath, "package.json"),
    path.join(projectPath, "pnpm-lock.yaml"),
    path.join(projectPath, "package-lock.json"),
    path.join(projectPath, "Cargo.toml"),
    path.join(projectPath, "pyproject.toml"),
  ];
  const mtimes = await Promise.all(candidates.map(getStatMtimeMs));
  return Math.max(0, ...mtimes);
}

/** 判定目录是否属于可识别的依赖或构建缓存目录 */
async function classifyDepDir(
  dirPath: string,
  parentPath: string,
  name: string
): Promise<{ kind: ProjectDepKind; kindLabel: string } | null> {
  if (name === "node_modules") {
    return { kind: "node_modules", kindLabel: "Node 依赖" };
  }
  if (PROJECT_VENV_NAMES.has(name)) {
    if (await isFile(path.join(dirPath, "pyvenv.cfg"))) {
      return { kind: "python-venv", kindLabel: "Python 虚拟环境" };
    }
    return null;
  }
  if (name === "target") {
    if (await isFile(path.join(parentPath, "Cargo.toml"))) {
      return { kind: "rust-target", kindLabel: "Rust 编译产物" };
    }
    return null;
  }
  if (PROJECT_BUILD_CACHE_NAMES.has(name)) {
    return { kind: "build-cache", kindLabel: "构建缓存" };
  }
  return null;
}

/** 递归扫描 rootDir 下的依赖与构建缓存目录（命中后即剪枝，不深入依赖内部） */
export async function scanProjectDeps(
  rawRoot?: string | null,
  force = false
): Promise<ProjectDepsScanResult> {
  const t0 = Date.now();
  const home = path.resolve(os.homedir());
  const rootPath = await resolveScanRoot(rawRoot);
  const appRoot = path.resolve(/*turbopackIgnore: true*/ process.cwd());

  if (force) {
    for (const key of sizeCache.keys()) {
      if (key.startsWith(rootPath + path.sep)) {
        sizeCache.delete(key);
      }
    }
  }

  interface FoundItem {
    dirPath: string;
    name: string;
    kind: ProjectDepKind;
    kindLabel: string;
    projectName: string;
    projectPath: string;
  }

  const found: FoundItem[] = [];

  async function walk(currentDir: string, depth: number): Promise<void> {
    if (depth > MAX_SCAN_DEPTH) return;

    let entries: Dirent[];
    try {
      entries = await fs.readdir(/*turbopackIgnore: true*/ currentDir, { withFileTypes: true });
    } catch {
      return;
    }

    const subWalks: Promise<void>[] = [];

    for (const entry of entries) {
      // 只处理真实目录，跳过符号链接
      if (!entry.isDirectory()) continue;

      const name = entry.name;
      const fullPath = path.join(currentDir, name);

      const classified = await classifyDepDir(fullPath, currentDir, name);
      if (classified) {
        const rel = path.relative(rootPath, fullPath);
        const projectName = rel.split(path.sep)[0] || name;
        found.push({
          dirPath: fullPath,
          name,
          kind: classified.kind,
          kindLabel: classified.kindLabel,
          projectName,
          projectPath: path.join(rootPath, projectName),
        });
        // 命中后直接剪枝，不再递归内部
        continue;
      }

      if (SKIP_WALK_DIRS.has(name)) continue;
      // 跳过除少数框架缓存外的其他隐藏目录
      if (name.startsWith(".")) continue;

      if (depth < MAX_SCAN_DEPTH) {
        subWalks.push(walk(fullPath, depth + 1));
      }
    }

    if (subWalks.length > 0) {
      await Promise.all(subWalks);
    }
  }

  await walk(rootPath, 1);

  // 按项目批量计算活跃时间（每个顶级项目仅 stat 一次）
  const uniqueProjectPaths = Array.from(new Set(found.map((f) => f.projectPath)));
  const projectActivityMap = new Map<string, number>();
  await Promise.all(
    uniqueProjectPaths.map(async (p) => {
      projectActivityMap.set(p, await getProjectActivityMs(p));
    })
  );

  const now = Date.now();
  const targets: ProjectDepTarget[] = await Promise.all(
    found.map(async (item) => {
      const [dirMtimeMs, parentMtimeMs] = await Promise.all([
        getStatMtimeMs(item.dirPath),
        getStatMtimeMs(path.dirname(item.dirPath)),
      ]);
      const projActiveMs = Math.max(
        dirMtimeMs,
        parentMtimeMs,
        projectActivityMap.get(item.projectPath) ?? 0
      );
      const effectiveActiveMs = projActiveMs || now;
      const effectiveDirMs = dirMtimeMs || effectiveActiveMs;
      const daysInactive = Math.max(0, Math.floor((now - effectiveActiveMs) / 86_400_000));
      const cachedSize = force ? null : getCachedSize(item.dirPath);
      const displayPath = item.dirPath.startsWith(home)
        ? `~${item.dirPath.slice(home.length)}`
        : item.dirPath;
      const isProtected =
        item.dirPath === appRoot ||
        item.dirPath.startsWith(appRoot + path.sep);

      return {
        id: item.dirPath,
        projectName: item.projectName,
        projectPath: item.projectPath,
        name: item.name,
        kind: item.kind,
        kindLabel: item.kindLabel,
        path: item.dirPath,
        displayPath,
        relativePath: path.relative(rootPath, item.dirPath),
        sizeBytes: cachedSize,
        humanSize: cachedSize !== null ? formatBytes(cachedSize) : null,
        lastModifiedAt: new Date(effectiveDirMs).toISOString(),
        projectActiveAt: new Date(effectiveActiveMs).toISOString(),
        daysInactive,
        isProtected,
      };
    })
  );

  // 初始排序：已有大小优先大体积，否则按闲置天数降序
  targets.sort((a, b) => {
    if (a.sizeBytes !== null && b.sizeBytes !== null) {
      return b.sizeBytes - a.sizeBytes;
    }
    if (a.sizeBytes !== null) return -1;
    if (b.sizeBytes !== null) return 1;
    if (b.daysInactive !== a.daysInactive) return b.daysInactive - a.daysInactive;
    return a.relativePath.localeCompare(b.relativePath);
  });

  const displayRoot = rootPath.startsWith(home) ? `~${rootPath.slice(home.length)}` : rootPath;

  return {
    rootPath,
    displayRoot,
    scannedAt: new Date().toISOString(),
    durationMs: Date.now() - t0,
    targets,
  };
}

/** 计算单个目录体积（bytes） */
async function measureDirBytes(dirPath: string): Promise<number> {
  const cached = getCachedSize(dirPath);
  if (cached !== null) return cached;

  try {
    const stat = await fs.lstat(dirPath);
    if (!stat.isDirectory() || stat.isSymbolicLink()) return 0;
  } catch {
    return 0;
  }

  try {
    const res = await runArgs("du", ["-sk", dirPath], 8000, { redirections: "2>/dev/null" });
    if (res.ok && res.stdout) {
      const kb = parseInt(res.stdout.trim().split(/\s+/)[0], 10);
      if (!isNaN(kb)) {
        const bytes = kb * 1024;
        sizeCache.set(dirPath, { sizeBytes: bytes, cachedAt: Date.now() });
        return bytes;
      }
    }
  } catch {
    // ignore
  }
  return 0;
}

/** 批量并发测算目录磁盘占用（用于前端分批渐进加载） */
export async function measureProjectDepSizes(
  paths: string[]
): Promise<Record<string, { sizeBytes: number; humanSize: string }>> {
  const home = path.resolve(os.homedir());
  const validPaths = paths
    .filter((p) => path.isAbsolute(p) && !p.split(path.sep).includes(".."))
    .map((p) => path.resolve(p))
    .filter((p) => p.startsWith(home + path.sep));

  const result: Record<string, { sizeBytes: number; humanSize: string }> = {};

  for (let i = 0; i < validPaths.length; i += DU_CONCURRENCY) {
    const chunk = validPaths.slice(i, i + DU_CONCURRENCY);
    const measured = await Promise.all(
      chunk.map(async (p) => ({ path: p, sizeBytes: await measureDirBytes(p) }))
    );
    for (const item of measured) {
      result[item.path] = {
        sizeBytes: item.sizeBytes,
        humanSize: formatBytes(item.sizeBytes),
      };
    }
  }

  return result;
}
