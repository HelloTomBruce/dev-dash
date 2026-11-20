import os from "node:os";
import type { NextConfig } from "next";

/**
 * 允许本机所有网卡的外部 IPv4 地址作为开发源（allowedDevOrigins）。
 *
 * dev:remote 模式下手机经局域网 / Tailscale IP 访问 dev 服务，
 * Next 16 会拦截非 localhost 来源的跨源请求（HMR / RSC 导航等）。
 * 配置在服务启动时求值，自动枚举当前所有网卡地址——DHCP 换网段、
 * Tailscale 上下线都无需改配置。仅对 next dev 生效，生产模式忽略。
 */
function localNetworkOrigins(): string[] {
  const origins = new Set<string>(["localhost"]);
  for (const addrs of Object.values(os.networkInterfaces())) {
    for (const addr of addrs ?? []) {
      // 只放行本机自身网卡地址（非 internal），排除链路本地
      if (
        !addr.internal &&
        String(addr.family) === "IPv4" &&
        !addr.address.startsWith("169.254.")
      ) {
        origins.add(addr.address);
      }
    }
  }
  return [...origins];
}

const nextConfig: NextConfig = {
  allowedDevOrigins: localNetworkOrigins(),
};

export default nextConfig;
