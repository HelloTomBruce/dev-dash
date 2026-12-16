/**
 * 环境变量文件维护模块的固化冒烟测试。
 * 运行：npm run test:envfiles
 * 依赖 Node >= 22.6 的 --experimental-strip-types；fixture 全部落在 os.tmpdir()，不触碰真实 rc。
 */
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { parseShellRcFile } from "../lib/envfiles/scanner.ts";
import { analyzeEnvFiles, normalizeEntry } from "../lib/envfiles/aggregate.ts";
import { removeRcLine, buildPathsDRemoveCommand, assertManagedPath } from "../lib/envfiles/maintenance.ts";

const fixtureRoot = await fs.mkdtemp(path.join(os.tmpdir(), "envfiles-smoke-"));
const HOME = path.join(fixtureRoot, "home");
const PATHS_D = path.join(fixtureRoot, "paths.d");
const BACKUPS = path.join(fixtureRoot, "backups");
const RC = path.join(HOME, ".zshrc");
const opts = { homeDir: HOME, pathsDDir: PATHS_D, backupDir: BACKUPS };

await fs.mkdir(HOME, { recursive: true });
await fs.mkdir(PATHS_D, { recursive: true });
// 注意：$HOME/.npm 展开的是真实 home（$HOME 语义如此），断言按此编写
await fs.writeFile(
  RC,
  [
    "# npm",
    'export PATH="$HOME/.npm/bin:$PATH"',
    'export PATH="$(brew --prefix)/bin:$PATH"',
    "export PATH=`/usr/bin/somecmd --print`:$PATH",
    'export PATH="$PATH:/opt/tool/bin" # added by tool installer',
    "path=(/opt/array-thing)",
    'eval "$(mise activate zsh)"',
    "PATH=/no-export-dir:$PATH",
  ].join("\n"),
  { mode: 0o644 },
);
await fs.writeFile(path.join(PATHS_D, "00-multi"), "/opt/homebrew/bin\n/virtual/dead-dir\n");
await fs.writeFile(path.join(PATHS_D, "10-all-dead"), "/virtual/dead2\n");

const failures = [];
const assert = (cond, label) => {
  console.log(`${cond ? "PASS" : "FAIL"}  ${label}`);
  if (!cond) failures.push(label);
};
const assertRejects = async (label, thunk) => {
  let threw = false;
  try {
    await thunk();
  } catch {
    threw = true;
  }
  assert(threw, label);
};

// ===== 解析器 =====
const inj = parseShellRcFile(await fs.readFile(RC, "utf8"), {});
const find = (needle) => inj.find((i) => i.raw.includes(needle));

assert(find(".npm/bin")?.entry === path.join(os.homedir(), ".npm/bin"), "解析: $HOME 展开为真实 home");
assert(find("$(brew --prefix)")?.entry === null && (find("$(brew --prefix)")?.unresolvedVars.length ?? 0) > 0, "解析: 命令替换不产出伪条目");
assert(find("somecmd")?.entry === null, "解析: 反引号不产出伪条目");
const installer = find("# added by tool installer");
assert(installer?.entry === "/opt/tool/bin" && installer?.direction === "append" && installer?.raw.includes("# added by"), "解析: 行尾注释行正确解析且保留原文");
assert(find("path=(/opt/array-thing)")?.mechanism.includes("未识别"), "解析: zsh 数组语法标注为未识别");
assert(find("mise activate")?.mechanism.includes("未识别"), "解析: mise eval 标注为未识别");
assert(find("PATH=/no-export-dir")?.mechanism.includes("未识别"), "解析: 无 export 的 PATH 赋值标注为未识别");
const singleQuoted = parseShellRcFile("export PATH='/opt/single:$PATH'\n", {});
assert(singleQuoted[0]?.entry === null, "解析: 单引号内变量不展开（标未解析）");

// ===== 聚合 =====
const r = await analyzeEnvFiles({ pathsDDir: PATHS_D });
const deadSugs = r.suggestions.filter((s) => s.id.startsWith("dead-"));
const partial = deadSugs.find((s) => s.title.includes("/virtual/dead-dir"));
const allDead = deadSugs.find((s) => s.title.includes("/virtual/dead2"));
assert(!!partial && partial.copyCommand === null && partial.fixTip.includes("sudo 手动编辑"), "聚合: 部分失效的 paths.d 不生成整文件 rm");
assert(!!allDead && allDead.copyCommand === `sudo rm ${PATHS_D}/10-all-dead`, "聚合: 全失效的 paths.d 生成 sudo rm");
assert(r.suggestions.filter((s) => s.title.includes("/virtual/dead2")).length === 1, "聚合: 悬空/失效不重复上报");
const brewEntry = r.entries.find((e) => normalizeEntry(e.entry) === normalizeEntry("/opt/homebrew/bin"));
assert(!!brewEntry && brewEntry.isDuplicate, "聚合: fixture + zprofile 双来源判重");
assert(r.entries.every((e) => typeof e.displayEntry === "string"), "聚合: displayEntry 全量生成");
assert(new Set(r.suggestions.map((s) => s.id)).size === r.suggestions.length, "聚合: 建议 id 无碰撞");

// ===== 维护 =====
const original = await fs.readFile(RC, "utf8");
const r1 = await removeRcLine(RC, 3, 'export PATH="$(brew --prefix)/bin:$PATH"', opts);
const r2 = await removeRcLine(RC, 3, "export PATH=`/usr/bin/somecmd --print`:$PATH", opts);
assert(r1.backupPath !== r2.backupPath, "维护: 同毫秒两次删行备份名不碰撞");
assert((await fs.readFile(r1.backupPath, "utf8")) === original, "维护: 备份与原文件字节一致");
assert((await fs.stat(BACKUPS)).mode & 0o700, "维护: 备份目录 0700");
assert(((await fs.stat(r1.backupPath)).mode & 0o777) === 0o600, "维护: 备份文件 0600");
assert(((await fs.stat(RC)).mode & 0o777) === 0o644, "维护: rc 原权限保持");
assert(!(await fs.readFile(RC, "utf8")).includes("devdash-tmp"), "维护: 无临时文件残留");
await assertRejects("维护: expectedRaw 不匹配拒绝删行", () => removeRcLine(RC, 1, "mismatch", opts));
await assertRejects("维护: 拒绝清单外路径", () => assertManagedPath("/tmp/evil", opts));
await assertRejects("维护: 拒绝非 paths.d 路径生成命令", () => buildPathsDRemoveCommand("/tmp/evil", opts));

await fs.rm(fixtureRoot, { recursive: true, force: true });
console.log(failures.length === 0 ? "\n全部通过 ✅" : `\n${failures.length} 项失败 ❌`);
process.exit(failures.length === 0 ? 0 : 1);
