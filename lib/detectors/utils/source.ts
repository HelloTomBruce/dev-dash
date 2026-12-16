/**
 * 从可执行文件路径识别安装来源
 */
export function detectSource(path: string | null): string | null {
  if (!path) return null;
  const p = path.toLowerCase();
  const home = (process.env.HOME ?? "").toLowerCase();

  // 1. 特征明显的管理器/安装器目录（子串匹配）
  const subRules: Array<[string, string]> = [
    ["/.nvm/", "nvm"],
    ["/.volta/", "volta"],
    ["/.pyenv/", "pyenv"],
    ["/.rustup/", "rustup"],
    ["/.cargo/", "rustup"],
    ["/.asdf/", "asdf"],
    ["/.local/share/mise", "mise"],
    ["/.bun/", "bun"],
    ["/.deno/", "deno"],
    ["/.jenv/", "jenv"],
    ["/.sdkman/", "sdkman"],
    ["/.npm-global/", "npm-global"],
    ["/opt/homebrew/", "brew"],
    ["/usr/local/cellar/", "brew"],
    ["/home/linuxbrew/", "brew"],
  ];
  for (const [needle, source] of subRules) {
    if (p.includes(needle)) return source;
  }

  // 2. 用户目录下的其他安装 → manual
  if (home && p.startsWith(home)) return "manual";

  // 3. 系统目录（必须前缀匹配，避免误伤 xxx/bin/ 之类的路径）
  if (
    p.startsWith("/usr/local/") ||
    p === "/usr/local" ||
    p.startsWith("/usr/local/bin/")
  ) {
    return "manual";
  }
  if (
    p.startsWith("/usr/bin/") ||
    p.startsWith("/bin/") ||
    p.startsWith("/system/library/") ||
    p.startsWith("/library/")
  ) {
    return "system";
  }
  return "standalone";
}

/**
 * 识别 PATH 目录条目的归属（doctor 体检与环境文件模块共用）
 */
export function identifyPathSource(p: string): string {
  const norm = p.replace(/\/+$/, "");
  if (norm.startsWith("/opt/homebrew") || norm.startsWith("/usr/local/Homebrew")) return "Homebrew";
  // cryptexd 路径以 /usr/local/bin 结尾，必须先于 "/usr/local/bin" 规则判断
  if (norm.includes("cryptex")) return "macOS Cryptex (系统扩展)";
  if (norm.startsWith("/pkg/env")) return "环境全局包 (/pkg/env)";
  if (norm.includes(".nvm")) return "NVM (Node)";
  if (norm.includes(".pyenv")) return "Pyenv (Python)";
  if (norm.includes(".local/bin")) return "User Local (~/.local/bin)";
  if (norm.includes(".cargo/bin")) return "Cargo (Rust)";
  if (norm.includes("go/bin")) return "Go (GOPATH)";
  if (norm.includes(".npm-global") || norm.includes("npm/bin")) return "npm 全局";
  if (norm.includes("pnpm")) return "pnpm 全局";
  if (norm.includes(".opencode")) return "OpenCode";
  if (norm.includes(".gemini") || norm.includes("antigravity")) return "Antigravity";
  if (norm.includes("/usr/local/bin")) return "Local Bin (/usr/local/bin)";
  if (norm.startsWith("/System") || norm.startsWith("/usr/bin") || norm.startsWith("/bin") || norm.startsWith("/usr/sbin") || norm.startsWith("/sbin")) {
    return "macOS 系统";
  }
  if (norm.includes("/var/folders/") || norm.includes("/tmp/")) return "临时会话 PATH";
  return "用户自定义";
}
