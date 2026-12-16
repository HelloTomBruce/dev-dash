/** 环境变量注入源文件的类型 */
export type EnvFileKind = "paths" | "paths-d" | "shell-rc";

/** 文件作用域 */
export type EnvFileScope = "system" | "user";

/**
 * 注入方向：
 * - prepend：拼在 $PATH 之前（优先级更高）
 * - append：追加到 $PATH 之后
 * - static：非 $PATH 拼接语句（如 /etc/paths 逐行目录、整条 PATH 覆写）
 */
export type InjectionDirection = "prepend" | "append" | "static";

/** 一条注入语句（rc 文件中的一行，或 paths 文件中的一个目录行） */
export interface PathInjectionLine {
  /** 行号（1 起） */
  lineNumber: number;
  /** 原文（trim 后） */
  raw: string;
  /** 该行注入的表达式片段（未展开变量） */
  expression: string;
  /** 变量展开后的绝对目录；存在无法静态解析的变量时为 null */
  entry: string | null;
  /** entry 的展示形式（$HOME 缩写为 ~）；entry 为 null 时为 null */
  displayEntry: string | null;
  /** 无法静态解析的变量名，如 ["GOPATH"] */
  unresolvedVars: string[];
  direction: InjectionDirection;
  /** 语句上方相邻的注释行（常见为安装器署名，如 "Added by Antigravity CLI installer"） */
  sourceComment: string | null;
  /** 识别出的注入机制，如 "export PATH" / "brew shellenv" / "source cargo env" / "path_helper" */
  mechanism: string;
}

/** 单个环境变量注入源文件 */
export interface EnvFileInfo {
  /** 绝对路径 */
  path: string;
  /** $HOME 缩写后的展示路径 */
  displayPath: string;
  scope: EnvFileScope;
  kind: EnvFileKind;
  exists: boolean;
  /** 文件属主："root" 或当前用户名；不存在时为 null */
  owner: string | null;
  sizeBytes: number | null;
  /** ISO 时间 */
  modifiedAt: string | null;
  injections: PathInjectionLine[];
  /** 读取/解析失败原因（权限不足等）；文件不存在不算 error */
  error: string | null;
}

/** 扫描结果 */
export interface EnvFilesScanResult {
  scannedAt: string;
  durationMs: number;
  summary: {
    /** 存在的文件数 */
    fileCount: number;
    /** 注入语句总数 */
    injectionCount: number;
    /** 存在解析错误或注入语句的文件数（有内容的文件） */
    activeFileCount: number;
  };
  files: EnvFileInfo[];
}

/** 单个 PATH 条目在某个文件中的一次出现 */
export interface EntryOccurrence {
  /** 来源文件绝对路径 */
  file: string;
  /** 来源文件展示路径（~ 缩写） */
  displayFile: string;
  /** 文件类型 */
  kind: EnvFileKind;
  lineNumber: number;
  direction: InjectionDirection;
  sourceComment: string | null;
}

/** 聚合后的单个 PATH 条目（跨文件视角） */
export interface PathEntryReport {
  /** 展开后的绝对目录 */
  entry: string;
  /** entry 的展示形式（$HOME 缩写为 ~） */
  displayEntry: string;
  /** 目录是否存在；null = 无法判定（权限等） */
  exists: boolean | null;
  /** 路径存在但不是目录（文件等），无法作为 PATH 生效 */
  existsButNotDirectory: boolean;
  /** 条目路径本身是否为软链接 */
  isSymlink: boolean;
  /** 软链接目标；非软链接为 null */
  symlinkTarget: string | null;
  /** 软链接目标是否存在；null = 无法判定 */
  symlinkTargetExists: boolean | null;
  /** 归属标签（复用 doctor 的 identifyPathSource） */
  sourceTag: string;
  /** 全部注入来源 */
  occurrences: EntryOccurrence[];
  /** 来源文件数（跨文件重复判定依据） */
  sourceCount: number;
  /** 是否被 ≥2 个文件注入（跨文件重复） */
  isDuplicate: boolean;
}

/** 环境文件问题建议（结构对齐 doctor 的 DoctorSuggestion，增加定位与修复命令） */
export interface EnvEntrySuggestion {
  id: string;
  level: "warning" | "info";
  title: string;
  detail: string;
  /** 问题所在文件；跨文件问题为 null */
  file: string | null;
  lineNumber: number | null;
  fixTip: string;
  /** paths-d 类问题的修复命令（需 sudo，供 UI 一键复制） */
  copyCommand: string | null;
}

/** 扫描 + 聚合的完整分析结果 */
export interface EnvFilesAnalysisResult {
  scannedAt: string;
  durationMs: number;
  summary: {
    fileCount: number;
    injectionCount: number;
    activeFileCount: number;
    /** 去重后的 PATH 条目数 */
    uniqueEntryCount: number;
    /** 失效条目数 */
    deadCount: number;
    /** 跨文件重复注入的条目数 */
    duplicateEntryCount: number;
  };
  files: EnvFileInfo[];
  entries: PathEntryReport[];
  suggestions: EnvEntrySuggestion[];
}
