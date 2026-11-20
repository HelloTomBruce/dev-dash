import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";

/**
 * 用户级配置持久化（~/.dev-dash/config.json）。
 *
 * 目前存放远程控制的配对令牌。文件属主可读写（chmod 600），
 * 绝不能放进项目目录（避免被误提交）。
 */

interface RemoteConfig {
  token: string;
  createdAt: string;
}

interface AppConfig {
  remote?: RemoteConfig;
}

const CONFIG_DIR = path.join(os.homedir(), ".dev-dash");
const CONFIG_FILE = path.join(CONFIG_DIR, "config.json");

/** 解析结果缓存（文件极小，5s 内复用，避免代理层每个请求都读盘） */
let cache: { at: number; config: AppConfig } | null = null;
const CACHE_TTL_MS = 5_000;

function readConfig(): AppConfig {
  if (cache && Date.now() - cache.at < CACHE_TTL_MS) return cache.config;
  let config: AppConfig = {};
  try {
    config = JSON.parse(fs.readFileSync(CONFIG_FILE, "utf-8")) as AppConfig;
  } catch {
    // 文件不存在或损坏 → 视为空配置
  }
  cache = { at: Date.now(), config };
  return config;
}

function writeConfig(config: AppConfig): void {
  fs.mkdirSync(CONFIG_DIR, { recursive: true });
  fs.writeFileSync(CONFIG_FILE, JSON.stringify(config, null, 2) + "\n", {
    mode: 0o600,
  });
  // 已存在文件的 mode 不会被 writeFile 覆盖，显式收紧
  try {
    fs.chmodSync(CONFIG_FILE, 0o600);
  } catch {
    /* 非关键路径 */
  }
  cache = { at: Date.now(), config };
}

/** 读取当前远程配对令牌（未启用时为 null） */
export function getRemoteToken(): string | null {
  return readConfig().remote?.token ?? null;
}

/** 读取远程启用状态与创建时间（不暴露令牌本体） */
export function getRemoteStatus(): { enabled: boolean; createdAt: string | null } {
  const remote = readConfig().remote;
  return { enabled: !!remote?.token, createdAt: remote?.createdAt ?? null };
}

function newToken(): string {
  // 24 字节 → 32 字符 base64url，约 192 bit 熵，手机可分组输入
  return crypto.randomBytes(24).toString("base64url");
}

/** 确保令牌存在：未启用则生成（首次开启远程控制） */
export function ensureRemoteToken(): { token: string; createdAt: string } {
  const config = readConfig();
  if (config.remote?.token) return config.remote;
  const remote = { token: newToken(), createdAt: new Date().toISOString() };
  writeConfig({ ...config, remote });
  return remote;
}

/** 重新生成令牌（旧令牌立即失效，所有已配对设备需重新配对） */
export function resetRemoteToken(): { token: string; createdAt: string } {
  const config = readConfig();
  const remote = { token: newToken(), createdAt: new Date().toISOString() };
  writeConfig({ ...config, remote });
  return remote;
}

/** 停用远程控制（删除令牌） */
export function clearRemoteToken(): void {
  const config = readConfig();
  if (!config.remote) return;
  const { remote, ...rest } = config;
  void remote;
  writeConfig(rest);
}

/** 供展示的分组格式：xxxxxxxx-xxxxxxxx-xxxxxxxx-xxxxxxxx */
export function formatTokenGroups(token: string): string {
  return token.replace(/(.{8})(?=.)/g, "$1-");
}

export type AddressKind = "tailscale" | "lan" | "loopback";

export interface HostAddress {
  ip: string;
  iface: string;
  kind: AddressKind;
  family: "IPv4" | "IPv6";
}

/** 判断是否 Tailscale CGNAT 段（100.64.0.0/10） */
function isTailscaleIp(ip: string): boolean {
  const m = ip.match(/^100\.(\d{1,3})\./);
  if (!m) return false;
  const second = Number(m[1]);
  return second >= 64 && second <= 127;
}

/**
 * 枚举本机可访问地址（Tailscale 优先 → 局域网 → 回环），
 * 用于在桌面端展示手机可用的访问 URL。跳过链路本地地址（fe80:: / 169.254.x）。
 */
export function getHostAddresses(): HostAddress[] {
  const out: HostAddress[] = [];
  for (const [iface, addrs] of Object.entries(os.networkInterfaces())) {
    for (const addr of addrs ?? []) {
      if (addr.internal) {
        if (addr.family === "IPv4") {
          out.push({ ip: addr.address, iface, kind: "loopback", family: "IPv4" });
        }
        continue;
      }
      // 链路本地地址对手机没用
      if (addr.address.startsWith("fe80:") || addr.address.startsWith("169.254.")) continue;
      const kind = isTailscaleIp(addr.address) ? "tailscale" : "lan";
      out.push({
        ip: addr.address,
        iface,
        kind,
        family: addr.family === "IPv6" ? "IPv6" : "IPv4",
      });
    }
  }
  const rank = (a: HostAddress) =>
    (a.kind === "tailscale" ? 0 : a.kind === "lan" ? 1 : 2) * 10 +
    (a.family === "IPv4" ? 0 : 1);
  return out.sort((a, b) => rank(a) - rank(b));
}
