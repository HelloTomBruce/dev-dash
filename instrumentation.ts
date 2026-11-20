/**
 * 服务端启动钩子（dev / start 均会执行一次）。
 *
 * 职责：在 HTTP server 处理链的最早期（request 事件分发）把 TCP 连接的真实对端地址
 * 写入 `x-devdash-peer` 请求头（node 专用逻辑拆在 instrumentation-node.ts，
 * 这是 Next 官方推荐的 runtime 专属代码组织方式，避免 Edge 编译报错）。
 *
 * 背景与安全模型见 lib/http/local-guard.ts。
 */

export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    await import("./instrumentation-node");
  }
}
