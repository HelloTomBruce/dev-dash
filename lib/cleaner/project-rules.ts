/**
 * 项目依赖与构建缓存目录规则常量（扫描器与删除校验器共用唯一数据源）。
 */

export const PROJECT_VENV_NAMES = new Set([".venv", "venv", "env"]);

export const PROJECT_BUILD_CACHE_NAMES = new Set([
  ".next",
  ".nuxt",
  ".turbo",
  ".svelte-kit",
  ".vite",
  ".parcel-cache",
  ".output",
  ".output-new",
]);

/** 禁止从这些祖先目录内删除 node_modules（避免误删静态资源或 vendored 代码） */
export const PROJECT_BLOCKED_ANCESTORS = new Set([
  "public",
  "static",
  "assets",
  "vendor",
]);
