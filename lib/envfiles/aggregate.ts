import fs from "node:fs/promises";
import os from "node:os";
import { identifyPathSource } from "../detectors/utils/source.ts";
import { scanEnvFiles, toDisplayPath } from "./scanner.ts";
import type {
  EntryOccurrence,
  EnvEntrySuggestion,
  EnvFilesAnalysisResult,
  PathEntryReport,
} from "./types";

interface PathStatus {
  exists: boolean | null;
  /** 路径存在但不是目录（文件/设备等），无法作为 PATH 生效 */
  existsButNotDirectory: boolean;
  isSymlink: boolean;
  symlinkTarget: string | null;
  symlinkTargetExists: boolean | null;
}

/**
 * 检查单个 PATH 条目的磁盘状态。
 * stat 跟随软链接整链（悬空的中间软链接也会导致 ENOENT → exists=false）；
 * lstat 判断条目本身是否软链接，是则再查目标可达性。
 */
async function checkPathStatus(entry: string): Promise<PathStatus> {
  const status: PathStatus = {
    exists: null,
    existsButNotDirectory: false,
    isSymlink: false,
    symlinkTarget: null,
    symlinkTargetExists: null,
  };

  try {
    const st = await fs.stat(entry);
    status.exists = st.isDirectory();
    status.existsButNotDirectory = !st.isDirectory();
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") {
      status.exists = false;
    }
    // 其他错误（权限等）保持 null，不算失效
  }

  try {
    const lst = await fs.lstat(entry);
    if (lst.isSymbolicLink()) {
      status.isSymlink = true;
      try {
        status.symlinkTarget = await fs.readlink(entry);
        const targetStat = await fs.stat(entry);
        status.symlinkTargetExists = targetStat.isDirectory();
      } catch {
        status.symlinkTargetExists = false;
      }
    }
  } catch {
    // 条目不存在时 lstat 必然失败，软链接字段保持默认
  }

  return status;
}

/** 去重键：忽略尾部斜杠并小写化（macOS 默认 APFS 大小写不敏感，UI 查找侧共用保证键一致；展示仍用首次原始拼写） */
export function normalizeEntry(entry: string): string {
  const trimmed = entry.replace(/\/+$/, "").toLowerCase();
  return trimmed || "/";
}

/**
 * 扫描 + 聚合：产出「PATH 条目 ↔ 来源文件」双向映射与问题建议。
 * opts.pathsDDir 仅用于测试注入。
 */
export async function analyzeEnvFiles(opts?: { pathsDDir?: string }): Promise<EnvFilesAnalysisResult> {
  const t0 = Date.now();
  const scan = await scanEnvFiles(opts);

  // 1. 收集全部注入出现（entry 非空的才参与条目聚合；未解析变量的语句单列提示）
  const byKey = new Map<string, PathEntryReport>();
  const unresolvedLines: Array<{ displayFile: string; lineNumber: number; raw: string; vars: string[] }> = [];

  for (const file of scan.files) {
    for (const inj of file.injections) {
      if (inj.entry === null) {
        unresolvedLines.push({
          displayFile: file.displayPath,
          lineNumber: inj.lineNumber,
          raw: inj.raw,
          vars: inj.unresolvedVars,
        });
        continue;
      }
      const key = normalizeEntry(inj.entry);
      let report = byKey.get(key);
      if (!report) {
        report = {
          entry: inj.entry,
          displayEntry: toDisplayPath(inj.entry, os.homedir()),
          exists: null,
          existsButNotDirectory: false,
          isSymlink: false,
          symlinkTarget: null,
          symlinkTargetExists: null,
          sourceTag: identifyPathSource(inj.entry),
          occurrences: [],
          sourceCount: 0,
          isDuplicate: false,
        };
        byKey.set(key, report);
      }
      // 同一文件内多处注入同一目录只记一次 occurrence（跨文件重复才是问题）
      const alreadyHere = report.occurrences.some(
        (o) => o.file === file.path && o.lineNumber === inj.lineNumber,
      );
      if (!alreadyHere) {
        const occurrence: EntryOccurrence = {
          file: file.path,
          displayFile: file.displayPath,
          kind: file.kind,
          lineNumber: inj.lineNumber,
          direction: inj.direction,
          sourceComment: inj.sourceComment,
        };
        report.occurrences.push(occurrence);
      }
    }
  }

  const entries = Array.from(byKey.values());
  for (const report of entries) {
    report.sourceCount = new Set(report.occurrences.map((o) => o.file)).size;
    report.isDuplicate = report.sourceCount >= 2;
  }
  // 磁盘检测相互独立，并行执行
  const statusList = await Promise.all(entries.map((e) => checkPathStatus(e.entry)));
  entries.forEach((e, i) => {
    Object.assign(e, statusList[i]);
  });

  // 2. 生成建议
  const suggestions: EnvEntrySuggestion[] = [];
  const dupEntries = entries.filter((e) => e.isDuplicate);
  const danglingLinks = entries.filter((e) => e.isSymlink && e.symlinkTargetExists === false);
  const danglingKeys = new Set(danglingLinks.map((e) => normalizeEntry(e.entry)));
  // 悬空软链接由专门的"悬空"建议上报，避免同一问题出两条
  const deadEntries = entries.filter((e) => e.exists === false && !danglingKeys.has(normalizeEntry(e.entry)));
  const deadKeys = new Set(deadEntries.map((e) => normalizeEntry(e.entry)));

  for (const e of deadEntries) {
    const first = e.occurrences[0];
    // 仅当一个 paths.d 文件的全部条目都失效时才建议删除整个文件，
    // 否则只需编辑移除该行（/etc/paths 本身永不整体删除）
    const fileHasAliveSibling =
      first?.kind === "paths-d" &&
      scan.files.some(
        (f) => f.path === first.file && f.injections.some((inj) => inj.entry !== null && !deadKeys.has(normalizeEntry(inj.entry))),
      );
    const canRemoveWholeFile = first?.kind === "paths-d" && !fileHasAliveSibling;
    const idKey = `${normalizeEntry(e.entry).replace(/\W+/g, "-")}-${(first?.file ?? "").replace(/\W+/g, "-")}-${first?.lineNumber ?? 0}`;
    suggestions.push({
      id: `dead-${idKey}`,
      level: "warning",
      title: `失效 PATH 条目：${e.entry}`,
      detail: `${e.existsButNotDirectory ? "路径存在但不是目录，无法作为 PATH 生效" : "目录在磁盘上不存在"}（归属 ${e.sourceTag}），来源：${e.occurrences
        .map((o) => `${o.displayFile}:${o.lineNumber}`)
        .join("、")}`,
      file: first?.file ?? null,
      lineNumber: first?.lineNumber ?? null,
      fixTip: canRemoveWholeFile
        ? "该文件的所有条目均已失效，可删除整个文件。删除需要 sudo，可复制下方命令在终端执行。"
        : `从 ${first?.displayFile ?? "对应文件"} 中移除该行${first?.kind === "paths-d" || first?.kind === "paths" ? "（系统文件需 sudo 手动编辑）" : "（可在环境文件页面执行精确删行，自动备份）"}。`,
      copyCommand: canRemoveWholeFile && first ? `sudo rm ${first.file}` : null,
    });
  }

  for (const e of dupEntries) {
    suggestions.push({
      id: `dup-${normalizeEntry(e.entry).replace(/\W+/g, "-")}-${e.occurrences.map((o) => `${o.file.replace(/\W+/g, "-")}${o.lineNumber}`).join("_")}`,
      level: "warning",
      title: `重复注入：${e.entry}（${e.sourceCount} 个文件）`,
      detail: `被多个文件重复注入，重复目录会拉长查找链：${e.occurrences
        .map((o) => `${o.displayFile}:${o.lineNumber}`)
        .join("、")}`,
      file: null,
      lineNumber: null,
      fixTip: "保留一处注入即可；也可在 shell 配置中使用 typeset -U path 自动去重。",
      copyCommand: null,
    });
  }

  for (const e of danglingLinks) {
    suggestions.push({
      id: `link-${normalizeEntry(e.entry).replace(/\W+/g, "-")}-${(e.occurrences[0]?.file ?? "").replace(/\W+/g, "-")}`,
      level: "warning",
      title: `悬空软链接：${e.entry}`,
      detail: `软链接目标 ${e.symlinkTarget ?? "?"} 不可达，该条目等同失效。`,
      file: e.occurrences[0]?.file ?? null,
      lineNumber: e.occurrences[0]?.lineNumber ?? null,
      fixTip: "确认目标是否被卸载；若是残留可从来源文件中移除该条目。",
      copyCommand: null,
    });
  }

  if (unresolvedLines.length > 0) {
    suggestions.push({
      id: "unresolved-vars",
      level: "info",
      title: `${unresolvedLines.length} 条注入语句依赖运行时变量，未参与条目核对`,
      detail: `如 ${unresolvedLines
        .slice(0, 3)
        .map((l) => `${l.displayFile}:${l.lineNumber}（${l.vars.join("/")}）`)
        .join("、")}——变量值需运行时才能确定，不影响其余条目的分析。`,
      file: null,
      lineNumber: null,
      fixTip: "如需精确核对，可改为字面量路径或在文件内显式 export 对应变量。",
      copyCommand: null,
    });
  }

  return {
    scannedAt: scan.scannedAt,
    durationMs: Date.now() - t0,
    summary: {
      fileCount: scan.summary.fileCount,
      injectionCount: scan.summary.injectionCount,
      activeFileCount: scan.summary.activeFileCount,
      uniqueEntryCount: entries.length,
      deadCount: deadEntries.length,
      duplicateEntryCount: dupEntries.length,
    },
    files: scan.files,
    entries,
    suggestions,
  };
}
