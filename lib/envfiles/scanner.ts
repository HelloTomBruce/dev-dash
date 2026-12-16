import fs from "node:fs/promises";
import fsSync from "node:fs";
import path from "node:path";
import os from "node:os";
import type {
  EnvFileInfo,
  EnvFileKind,
  EnvFileScope,
  EnvFilesScanResult,
  InjectionDirection,
  PathInjectionLine,
} from "./types";

/** 系统级固定候选文件 */
const STATIC_CANDIDATES: Array<{ filePath: string; scope: EnvFileScope; kind: EnvFileKind }> = [
  { filePath: "/etc/paths", scope: "system", kind: "paths" },
  { filePath: "/etc/zshenv", scope: "system", kind: "shell-rc" },
  { filePath: "/etc/zprofile", scope: "system", kind: "shell-rc" },
  { filePath: "/etc/zshrc", scope: "system", kind: "shell-rc" },
  { filePath: "/etc/zlogin", scope: "system", kind: "shell-rc" },
];

const USER_RC_FILES = [".zshenv", ".zprofile", ".zshrc", ".zlogin"];

const PATHS_D_DIR = "/etc/paths.d";

export { USER_RC_FILES, PATHS_D_DIR };

/**
 * 疑似 PATH 相关但无法静态建模的语句：
 * PATH 赋值（含 zsh 数组 path=(...)）、任意 eval 命令替换（mise/direnv 等）、
 * source 版本管理器脚本（nvm/mise/asdf/sdkman/jenv/rbenv/pyenv）。
 * 命中时以"未识别"机制标注输出，避免静默漏报。
 */
const SUSPICIOUS_PATH_LINE =
  /(?:^|\s)(?:export\s+)?PATH\s*=|path=\(|eval\s+"\$\(|(?:^|\s)(?:source|\.)\s+\S*(?:nvm|mise|asdf|sdkman|jenv|rbenv|pyenv)/;

/**
 * 无法从文件静态确定时的变量兜底值。
 * 文件内显式 export 的同名变量优先于兜底。
 */
function buildDefaultVars(home: string): Record<string, string> {
  const brewPrefix = fsSync.existsSync(path.join("/opt/homebrew", "bin")) ? "/opt/homebrew" : "/usr/local";
  return {
    PNPM_HOME: path.join(home, "Library/pnpm"),
    GOPATH: path.join(home, "go"),
    HOMEBREW_PREFIX: brewPrefix,
  };
}

/** $HOME 缩写展示 */
export function toDisplayPath(p: string, home: string): string {
  return p.startsWith(home) ? `~${p.slice(home.length)}` : p;
}

function stripQuotes(s: string): string {
  const t = s.trim();
  if (t.length >= 2) {
    if ((t.startsWith('"') && t.endsWith('"')) || (t.startsWith("'") && t.endsWith("'"))) {
      return t.slice(1, -1);
    }
  }
  return t;
}

/** 仅剥离双引号：shell 语义下单引号抑制变量展开，不能在值层剥掉 */
function stripDoubleQuotes(s: string): string {
  const t = s.trim();
  if (t.length >= 2 && t.startsWith('"') && t.endsWith('"')) {
    return t.slice(1, -1);
  }
  return t;
}

/**
 * 列出全部候选注入源文件（无论是否存在）。
 * 供维护动作（TASK-003）做路径白名单校验使用。
 */
export async function listManagedCandidatePaths(opts?: { pathsDDir?: string }): Promise<string[]> {
  const home = os.homedir();
  const pathsDDir = opts?.pathsDDir ?? PATHS_D_DIR;
  const candidates = STATIC_CANDIDATES.map((c) => c.filePath);
  try {
    const names = await fs.readdir(pathsDDir);
    for (const name of names.sort()) {
      candidates.push(path.join(pathsDDir, name));
    }
  } catch {
    // paths.d 不存在或不可读时跳过
  }
  for (const name of USER_RC_FILES) {
    candidates.push(path.join(home, name));
  }
  return candidates;
}

interface SegmentParse {
  expression: string;
  entry: string | null;
  unresolvedVars: string[];
}

/** 展开单个 PATH 片段中的变量（$HOME、文件内变量、常见兜底变量） */
function expandSegment(seg: string, fileVars: Map<string, string>, defaultVars: Record<string, string>): SegmentParse {
  const unresolvedVars: string[] = [];
  const t = seg.trim();
  // 单引号内变量不展开（shell 语义）：字面量处理，能否落盘交给末尾守卫
  if (t.length >= 2 && t.startsWith("'") && t.endsWith("'")) {
    const inner = t.slice(1, -1);
    if (/[$`({]/.test(inner) || (inner.includes("~") && !inner.startsWith("~"))) {
      return { expression: t, entry: null, unresolvedVars: ["shell-syntax"] };
    }
    return { expression: t, entry: inner, unresolvedVars: [] };
  }
  let s = t;
  // ${VAR} 归一化为 $VAR
  s = s.replace(/\$\{([A-Za-z_][A-Za-z0-9_]*)\}/g, (_m, v: string) => `$${v}`);
  s = s.replace(/\$([A-Za-z_][A-Za-z0-9_]*)/g, (m, v: string) => {
    if (v === "HOME") return os.homedir();
    if (fileVars.has(v)) return fileVars.get(v) as string;
    if (defaultVars[v]) return defaultVars[v];
    unresolvedVars.push(v);
    return m; // 保留原样，entry 置 null
  });
  s = s.replace(/^~(?=\/|$)/, os.homedir());
  s = stripQuotes(s);
  // 未建模的 shell 语法（命令替换/参数展开/反引号/中途 ~）不可静态求值，不得产出伪条目
  if (unresolvedVars.length > 0 || /[$`({]/.test(s) || (s.includes("~") && !s.startsWith("~"))) {
    if (unresolvedVars.length === 0) unresolvedVars.push("shell-syntax");
    return { expression: seg.trim(), entry: null, unresolvedVars: [...new Set(unresolvedVars)] };
  }
  return { expression: seg.trim(), entry: s, unresolvedVars: [...new Set(unresolvedVars)] };
}

/**
 * 剥离行内尾注释：引号外的 ` #`（# 前为空白或行首）起视为注释。
 * 引号内的 #（如密码、URL 片段）不受影响。
 */
function stripInlineComment(line: string): string {
  let inSingle = false;
  let inDouble = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === "'" && !inDouble) inSingle = !inSingle;
    else if (ch === '"' && !inSingle) inDouble = !inDouble;
    else if (ch === "#" && !inSingle && !inDouble && (i === 0 || /\s/.test(line[i - 1] ?? ""))) {
      return line.slice(0, i).trimEnd();
    }
  }
  return line;
}

/**
 * 解析 rc 文件中的一行，识别注入语句。
 * 支持：
 * - export PATH="...:$PATH" / export PATH=$PATH:"..." / case 块内的 export PATH（pnpm 模式）
 * - eval "$(/opt/homebrew/bin/brew shellenv)"（贡献 bin 与 sbin 两个目录）
 * - . "$HOME/.cargo/env" / source ~/.cargo/env（贡献 ~/.cargo/bin）
 * - export PATH="/abs/dir"（整条覆写，少见，标记 static）
 */
function parseInjectionLine(
  code: string,
  rawText: string,
  lineNumber: number,
  sourceComment: string | null,
  fileVars: Map<string, string>,
  defaultVars: Record<string, string>,
): Omit<PathInjectionLine, "displayEntry">[] | null {
  const trimmed = code;
  const push = (
    expression: string,
    entry: string | null,
    unresolvedVars: string[],
    direction: InjectionDirection,
    mechanism: string,
  ): Omit<PathInjectionLine, "displayEntry"> => ({
    lineNumber,
    raw: rawText,
    expression,
    entry,
    unresolvedVars,
    direction,
    sourceComment,
    mechanism,
  });

  // 1. brew shellenv：eval "$(<prefix>/bin/brew shellenv [zsh])"
  //    前缀优先取行内实际路径（兼容双 brew 并存），裸 `brew` 时回退磁盘探测
  if (/eval\s+"\$\(\s*[^)]*brew\s+shellenv/.test(trimmed)) {
    const inlineMatch = /eval\s+"\$\(\s*"?(\S+)\/brew\s+shellenv/.exec(trimmed);
    const inlinePrefix = inlineMatch?.[1] ?? "";
    const prefix = inlineMatch
      ? inlinePrefix.endsWith("/bin")
        ? inlinePrefix.slice(0, -4)
        : inlinePrefix
      : defaultVars.HOMEBREW_PREFIX;
    return [
      push(`${prefix}/bin`, `${prefix}/bin`, [], "prepend", "brew shellenv"),
      push(`${prefix}/sbin`, `${prefix}/sbin`, [], "prepend", "brew shellenv"),
    ];
  }

  // 2. source cargo env
  if (/^(?:\.\s+|source\s+)[^#]*cargo\/env/.test(trimmed)) {
    const cargoBin = path.join(os.homedir(), ".cargo/bin");
    return [push(`${cargoBin}（via cargo env）`, cargoBin, [], "prepend", "source cargo env")];
  }

  // 3. export PATH=...
  const m = /(?:^|\s)export\s+PATH\s*=\s*(.+?)\s*$/.exec(trimmed);
  if (!m) return null;

  let value = m[1].replace(/\s*;;\s*$/, "").trim(); // 兼容 case 块 "*) export PATH=... ;;" 行
  value = stripDoubleQuotes(value);

  if (!value.includes("$PATH") && !value.includes("${PATH}")) {
    // 整条覆写（无 $PATH 拼接）
    const seg = expandSegment(value, fileVars, defaultVars);
    return [push(seg.expression, seg.entry, seg.unresolvedVars, "static", "export PATH（覆写）")];
  }

  const segments = value.split(":").map((s) => s.trim()).filter(Boolean);
  const pathIdx = segments.findIndex((s) => s === "$PATH" || s === "${PATH}");
  if (pathIdx === -1) {
    // "$PATH" 与其他内容混在同一个段里等异常形态，整体按 prepend 处理
    const seg = expandSegment(value, fileVars, defaultVars);
    return [push(seg.expression, seg.entry, seg.unresolvedVars, "prepend", "export PATH")];
  }

  const result: Omit<PathInjectionLine, "displayEntry">[] = [];
  for (const seg of segments.slice(0, pathIdx)) {
    const parsed = expandSegment(seg, fileVars, defaultVars);
    result.push(push(parsed.expression, parsed.entry, parsed.unresolvedVars, "prepend", "export PATH"));
  }
  for (const seg of segments.slice(pathIdx + 1)) {
    const parsed = expandSegment(seg, fileVars, defaultVars);
    result.push(push(parsed.expression, parsed.entry, parsed.unresolvedVars, "append", "export PATH"));
  }
  return result.length > 0 ? result : null;
}

/** 解析 /etc/paths 与 /etc/paths.d/*（每行一个目录） */
function parsePathsStyleFile(content: string): Omit<PathInjectionLine, "displayEntry">[] {
  const injections: Omit<PathInjectionLine, "displayEntry">[] = [];
  const lines = content.split("\n");
  lines.forEach((rawLine, i) => {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) return;
    injections.push({
      lineNumber: i + 1,
      raw: line,
      expression: line,
      entry: line,
      unresolvedVars: [],
      direction: "static",
      sourceComment: null,
      mechanism: "path_helper",
    });
  });
  return injections;
}

/** 解析 shell rc 文件的注入语句 */
export function parseShellRcFile(
  content: string,
  defaultVars: Record<string, string>,
): Omit<PathInjectionLine, "displayEntry">[] {
  const injections: Omit<PathInjectionLine, "displayEntry">[] = [];
  const lines = content.split("\n");
  const fileVars = new Map<string, string>();

  // pass 1：收集文件内字面量变量赋值（export VAR="value" / export VAR=value）
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (line.includes("$(")) continue; // 命令替换无法静态求值
    const m =
      /^export\s+([A-Za-z_][A-Za-z0-9_]*)\s*=\s*"([^"$]*)"\s*$/.exec(line) ??
      /^export\s+([A-Za-z_][A-Za-z0-9_]*)\s*=\s*([^\s"'$][^\s]*)\s*$/.exec(line);
    if (m && m[1] !== "PATH") {
      fileVars.set(m[1], stripQuotes(m[2]));
    }
  }

  // pass 2：逐行识别注入语句
  let lastComment: string | null = null;
  lines.forEach((rawLine, i) => {
    const line = rawLine.trim();
    if (!line) {
      lastComment = null;
      return;
    }
    if (line.startsWith("#")) {
      lastComment = line;
      return;
    }
    const parsed = parseInjectionLine(stripInlineComment(line), line, i + 1, lastComment, fileVars, defaultVars);
    if (parsed) {
      injections.push(...parsed);
    } else if (SUSPICIOUS_PATH_LINE.test(line)) {
      // 疑似 PATH 相关但无法建模的语句：显式标注而非静默忽略
      injections.push({
        lineNumber: i + 1,
        raw: line,
        expression: line,
        entry: null,
        unresolvedVars: [],
        direction: "static",
        sourceComment: lastComment,
        mechanism: "未识别（疑似 PATH 相关，未参与条目核对）",
      });
    }
    lastComment = null; // 注释只紧邻其后的第一条语句生效
  });

  return injections;
}

/** 扫描单个文件 */
async function scanOneFile(
  filePath: string,
  scope: EnvFileScope,
  kind: EnvFileKind,
  home: string,
  username: string,
  defaultVars: Record<string, string>,
): Promise<EnvFileInfo> {
  const info: EnvFileInfo = {
    path: filePath,
    displayPath: toDisplayPath(filePath, home),
    scope,
    kind,
    exists: false,
    owner: null,
    sizeBytes: null,
    modifiedAt: null,
    injections: [],
    error: null,
  };

  let stat;
  try {
    stat = await fs.stat(filePath);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") {
      return info; // 不存在是正常状态，不算 error
    }
    info.error = String(err);
    return info;
  }

  info.exists = true;
  info.owner = stat.uid === 0 ? "root" : username;
  info.sizeBytes = stat.size;
  info.modifiedAt = stat.mtime.toISOString();

  let content: string;
  try {
    content = await fs.readFile(filePath, "utf8");
  } catch (err) {
    info.error = String(err);
    return info;
  }

  try {
    const parsed =
      kind === "shell-rc" ? parseShellRcFile(content, defaultVars) : parsePathsStyleFile(content);
    // 统一补 ~ 缩写展示形式，前端不再自行推导
    info.injections = parsed.map((inj) => ({
      ...inj,
      displayEntry: inj.entry ? toDisplayPath(inj.entry, home) : null,
    }));
  } catch (err) {
    info.error = `解析失败: ${String(err)}`;
  }
  return info;
}

/** 扫描本机全部环境变量注入源文件（pathsDDir 可注入以便测试） */
export async function scanEnvFiles(opts?: { pathsDDir?: string }): Promise<EnvFilesScanResult> {
  const t0 = Date.now();
  const home = os.homedir();
  const username = os.userInfo().username;
  const defaultVars = buildDefaultVars(home);
  const pathsDDir = opts?.pathsDDir ?? PATHS_D_DIR;

  // 组装候选清单：系统固定 + paths.d 现存文件 + 用户 rc
  const candidates: Array<{ filePath: string; scope: EnvFileScope; kind: EnvFileKind }> = [...STATIC_CANDIDATES];
  try {
    const names = await fs.readdir(pathsDDir);
    for (const name of names.sort()) {
      candidates.push({ filePath: path.join(pathsDDir, name), scope: "system", kind: "paths-d" });
    }
  } catch {
    // paths.d 不存在或不可读时跳过
  }
  for (const name of USER_RC_FILES) {
    candidates.push({ filePath: path.join(home, name), scope: "user", kind: "shell-rc" });
  }

  const files = await Promise.all(
    candidates.map((c) => scanOneFile(c.filePath, c.scope, c.kind, home, username, defaultVars)),
  );

  const existing = files.filter((f) => f.exists);
  const injectionCount = files.reduce((sum, f) => sum + f.injections.length, 0);
  const activeFileCount = files.filter((f) => f.exists && (f.injections.length > 0 || f.error !== null)).length;

  return {
    scannedAt: new Date().toISOString(),
    durationMs: Date.now() - t0,
    summary: {
      fileCount: existing.length,
      injectionCount,
      activeFileCount,
    },
    files,
  };
}
