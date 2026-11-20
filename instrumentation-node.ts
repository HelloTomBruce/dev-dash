import http from "node:http";

/**
 * 仅 Node runtime 加载（见 instrumentation.ts）。
 *
 * 在 HTTP server 处理链的最早期（request 事件分发）把 TCP 连接的真实对端地址
 * 写入 `x-devdash-peer` 请求头 —— 这是唯一可信的来源判定依据：
 * 客户端可以伪造 x-forwarded-for / x-real-ip（Next 原样透传），
 * 但无法伪造此头：每个请求进入路由前都会被这里无条件覆盖为 socket 真值。
 */

interface PatchedServerEmitter {
  emit: (event: string, ...args: unknown[]) => boolean;
  __devdashPeerPatched?: boolean;
}

const proto = http.Server.prototype as PatchedServerEmitter;

if (!proto.__devdashPeerPatched) {
  const origEmit = proto.emit;
  proto.emit = function patchedEmit(event: string, ...args: unknown[]) {
    if (event === "request") {
      const req = args[0] as {
        headers?: Record<string, string | string[]>;
        socket?: { remoteAddress?: string };
      } | undefined;
      if (req?.headers) {
        // 无条件覆盖：客户端即使自带同名头也会被 socket 真值替换
        req.headers["x-devdash-peer"] = req.socket?.remoteAddress ?? "";
      }
    }
    return origEmit.call(this, event, ...args);
  };
  proto.__devdashPeerPatched = true;
}
