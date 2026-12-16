/**
 * 条目去重键：忽略尾部斜杠并小写化（macOS 默认 APFS 大小写不敏感；
 * 展示仍用首次出现的原始拼写）。
 *
 * 独立成无依赖叶子模块：客户端组件（envfiles-drawer）与服务端
 * （aggregate）共用。aggregate 引用了 node:fs，客户端若从它导入会把
 * Node 模块拖进浏览器 chunk，导致 Turbopack 构建失败。
 */
export function normalizeEntry(entry: string): string {
  const trimmed = entry.replace(/\/+$/, "").toLowerCase();
  return trimmed || "/";
}
