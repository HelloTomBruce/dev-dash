"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import QRCode from "qrcode";
import {
  XIcon,
  DeviceMobileIcon,
  EyeIcon,
  EyeSlashIcon,
  CopyIcon,
  ArrowsClockwiseIcon,
  ProhibitIcon,
  WifiHighIcon,
  HouseIcon,
  GlobeHemisphereWestIcon,
  LightningIcon,
} from "@phosphor-icons/react";
import type { HostAddress } from "@/lib/config";
import { useModalA11y } from "@/components/ui/use-focus-trap";
import { useConfirm } from "@/components/ui/confirm-dialog";

interface RemoteInfo {
  enabled: boolean;
  token: string | null;
  hostName: string;
  port: string;
  addresses: (HostAddress & { reachable: boolean })[];
}

interface RemoteDrawerProps {
  onClose: () => void;
}

const KIND_META: Record<
  string,
  { label: string; icon: typeof WifiHighIcon; hint: string; tone: string }
> = {
  tailscale: {
    label: "Tailscale",
    icon: GlobeHemisphereWestIcon,
    hint: "外网可用（推荐手机走此地址）",
    tone: "text-emerald-400 border-emerald-500/30 bg-emerald-500/10",
  },
  lan: {
    label: "局域网",
    icon: WifiHighIcon,
    hint: "仅同一 WiFi 下可用",
    tone: "text-sky-400 border-sky-500/30 bg-sky-500/10",
  },
  loopback: {
    label: "本机",
    icon: HouseIcon,
    hint: "仅本机浏览器可用",
    tone: "text-zinc-400 border-zinc-600/40 bg-zinc-800/40",
  },
};

/** 令牌展示分组：xxxxxxxx-xxxxxxxx-xxxxxxxx-xxxxxxxx */
function formatToken(token: string): string {
  return token.replace(/(.{8})(?=.)/g, "$1-");
}

function pairingUrl(addr: HostAddress, port: string, token: string): string {
  const host = addr.family === "IPv6" ? `[${addr.ip}]` : addr.ip;
  return `http://${host}:${port}/remote#t=${token}`;
}

/**
 * 桌面端「远程控制」抽屉：配对令牌管理 + 各地址二维码 + 使用指引。
 * 令牌信息只来自仅限 localhost 的 /api/remote/*。
 */
export function RemoteDrawer({ onClose }: RemoteDrawerProps) {
  const [info, setInfo] = useState<RemoteInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [tokenVisible, setTokenVisible] = useState(false);
  const [selectedAddr, setSelectedAddr] = useState<number>(-1);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [toast, setToast] = useState<{ msg: string; type: "ok" | "err" } | null>(null);
  const confirm = useConfirm();

  const panelRef = useRef<HTMLDivElement>(null);
  useModalA11y(panelRef, { onEscape: onClose });

  const showToast = useCallback((msg: string, type: "ok" | "err") => {
    setToast({ msg, type });
    setTimeout(() => setToast(null), 2500);
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/remote/info");
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const j: RemoteInfo = await res.json();
      setInfo(j);
      // 默认选中第一个「非回环且可达」的地址（tailscale 优先），否则退回第一个非回环地址
      const reachableIdx = j.addresses.findIndex(
        (a) => a.kind !== "loopback" && a.reachable
      );
      const externalIdx = j.addresses.findIndex((a) => a.kind !== "loopback");
      setSelectedAddr(
        reachableIdx >= 0 ? reachableIdx : externalIdx >= 0 ? externalIdx : j.addresses.length - 1
      );
    } catch (e) {
      showToast(`加载远程控制信息失败: ${e}`, "err");
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    const t = setTimeout(load, 0);
    return () => clearTimeout(t);
  }, [load]);

  // 二维码内容 = 选中地址的配对 URL（含令牌，扫码即自动配对）
  useEffect(() => {
    let cancelled = false;
    const addr =
      info?.token && selectedAddr >= 0 ? info.addresses[selectedAddr] : undefined;
    if (!addr || !info) {
      // setTimeout 避免在 effect 体内同步 setState
      const t = setTimeout(() => {
        if (!cancelled) setQrDataUrl(null);
      }, 0);
      return () => {
        cancelled = true;
        clearTimeout(t);
      };
    }
    const url = pairingUrl(addr, info.port, info.token!);
    QRCode.toDataURL(url, { margin: 1, width: 232, color: { dark: "#09090b", light: "#fafafa" } })
      .then((d) => {
        if (!cancelled) setQrDataUrl(d);
      })
      .catch(() => {
        if (!cancelled) setQrDataUrl(null);
      });
    return () => {
      cancelled = true;
    };
  }, [info, selectedAddr]);

  const copy = useCallback(
    (text: string, label = "已复制") => {
      navigator.clipboard.writeText(text).then(
        () => showToast(`${label}`, "ok"),
        () => showToast("复制失败", "err")
      );
    },
    [showToast]
  );

  const generateToken = useCallback(
    async (mode: "ensure" | "reset") => {
      if (mode === "reset") {
        const ok = await confirm({
          title: "⚠️ 重新生成配对令牌？",
          description: "所有已配对的手机将立即失效，需要用新令牌重新配对。",
          confirmLabel: "重新生成",
          tone: "danger",
        });
        if (!ok) return;
      }
      try {
        const res = await fetch(
          `/api/remote/token${mode === "reset" ? "?action=reset" : ""}`,
          { method: "POST" }
        );
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        showToast(mode === "reset" ? "已重新生成令牌" : "已生成令牌", "ok");
        setTokenVisible(true);
        await load();
      } catch (e) {
        showToast(`操作失败: ${e}`, "err");
      }
    },
    [confirm, load, showToast]
  );

  const disableRemote = useCallback(async () => {
    const ok = await confirm({
      title: "⚠️ 停用远程控制？",
      description: "删除配对令牌，所有远程设备立即失去访问权。",
      confirmLabel: "停用",
      tone: "danger",
    });
    if (!ok) return;
    try {
      const res = await fetch("/api/remote/token", { method: "DELETE" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      showToast("已停用远程控制", "ok");
      await load();
    } catch (e) {
      showToast(`操作失败: ${e}`, "err");
    }
  }, [confirm, load, showToast]);

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/60 backdrop-blur-xs">
      {/* 遮罩点击关闭 */}
      <div className="flex-1" onClick={onClose} />

      {/* 抽屉主体 */}
      <div
        ref={panelRef}
        className="h-full w-full max-w-md overflow-y-auto border-l border-zinc-800 bg-zinc-950 p-6"
        role="dialog"
        aria-modal="true"
        aria-label="远程控制设置"
      >
        <div className="flex items-center justify-between">
          <h2 className="flex items-center gap-2 text-lg font-bold">
            <DeviceMobileIcon size={20} className="text-emerald-400" /> 远程控制
          </h2>
          <button
            onClick={onClose}
            aria-label="关闭"
            className="rounded-lg p-2 text-zinc-400 transition-colors hover:bg-zinc-800 hover:text-zinc-200"
          >
            <XIcon size={18} />
          </button>
        </div>
        <p className="mt-1.5 text-xs text-zinc-500">
          用手机浏览器控制这台 Mac 的服务启停与 macOS 应用
        </p>

        {loading && <p className="mt-8 text-sm text-zinc-500">加载中…</p>}

        {info && !info.enabled && (
          <div className="mt-6 space-y-4">
            <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-4 text-sm leading-6 text-zinc-400">
              远程控制当前未启用。生成配对令牌后，手机访问
              <code className="mx-1 rounded bg-zinc-800 px-1.5 py-0.5 text-xs text-zinc-300">
                /remote
              </code>
              页面输入令牌即可配对（一次配对，90 天有效）。
            </div>
            <button
              onClick={() => generateToken("ensure")}
              className="flex w-full items-center justify-center gap-2 rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-emerald-500"
            >
              <LightningIcon size={16} weight="fill" /> 生成配对令牌
            </button>
          </div>
        )}

        {info && info.enabled && (
          <div className="mt-5 space-y-5">
            {/* 远程模式自检：没有任何外部地址可达 = 服务未绑定 0.0.0.0 */}
            {!info.addresses.some((a) => a.kind !== "loopback" && a.reachable) && (
              <div className="rounded-xl border border-amber-500/40 bg-amber-950/30 p-4 text-sm leading-6 text-amber-300">
                ⚠️ 当前服务只监听了 localhost（127.0.0.1），手机扫码会提示无法访问。
                请停掉当前进程，改用远程模式启动：
                <code className="mx-1 rounded bg-zinc-800 px-1.5 py-0.5 text-xs text-amber-300">
                  npm run dev:remote
                </code>
                （或
                <code className="mx-1 rounded bg-zinc-800 px-1.5 py-0.5 text-xs text-amber-300">
                  npm run start:remote
                </code>
                ）后刷新本页。
              </div>
            )}

            {/* 配对令牌 */}
            <section className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-zinc-300">配对令牌</h3>
                <button
                  onClick={() => setTokenVisible((v) => !v)}
                  className="flex items-center gap-1 text-xs text-zinc-500 transition-colors hover:text-zinc-300"
                >
                  {tokenVisible ? <EyeSlashIcon size={14} /> : <EyeIcon size={14} />}
                  {tokenVisible ? "隐藏" : "显示"}
                </button>
              </div>
              <button
                onClick={() => info.token && copy(formatToken(info.token), "令牌已复制")}
                className="mt-2.5 flex w-full items-center justify-between gap-2 rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2.5 text-left font-mono text-sm text-zinc-200 transition-colors hover:border-zinc-500"
              >
                <span className="truncate">
                  {tokenVisible && info.token
                    ? formatToken(info.token)
                    : "••••••••-••••••••-••••••••-••••••••"}
                </span>
                <CopyIcon size={15} className="shrink-0 text-zinc-500" />
              </button>
              <p className="mt-2 text-xs leading-5 text-zinc-500">
                泄露即失控：重新生成可让所有旧令牌立即失效。
              </p>
            </section>

            {/* 访问地址 + 二维码 */}
            <section className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-4">
              <h3 className="text-sm font-semibold text-zinc-300">手机访问地址</h3>
              <div className="mt-2.5 space-y-2">
                {info.addresses.map((addr, i) => {
                  const meta = KIND_META[addr.kind];
                  const Icon = meta.icon;
                  const active = i === selectedAddr;
                  return (
                    <button
                      key={`${addr.iface}-${addr.ip}`}
                      onClick={() => setSelectedAddr(i)}
                      className={`flex w-full items-center gap-3 rounded-lg border px-3 py-2.5 text-left transition-colors ${
                        active
                          ? "border-emerald-500/50 bg-emerald-500/10"
                          : "border-zinc-700 bg-zinc-950 hover:border-zinc-500"
                      }`}
                    >
                      <span
                        className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-md border ${meta.tone}`}
                      >
                        <Icon size={15} />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-2">
                          <span className="text-sm font-medium text-zinc-200">
                            {meta.label}
                          </span>
                          <span className="truncate text-xs text-zinc-500">
                            {addr.ip}
                          </span>
                          {addr.kind !== "loopback" && (
                            <span
                              className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium ${
                                addr.reachable
                                  ? "bg-emerald-500/10 text-emerald-400"
                                  : "bg-red-500/10 text-red-400"
                              }`}
                            >
                              {addr.reachable ? "可达" : "不可达"}
                            </span>
                          )}
                        </span>
                        <span className="mt-0.5 block text-xs text-zinc-500">
                          {meta.hint} · {addr.iface}
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>

              {qrDataUrl && selectedAddr >= 0 && info.addresses[selectedAddr] && (
                <div className="mt-4 flex flex-col items-center gap-2">
                  {/* eslint-disable-next-line @next/next/no-img-element -- data URL 无需 next/image */}
                  <img
                    src={qrDataUrl}
                    alt="配对二维码"
                    className="rounded-lg border border-zinc-700"
                    width={232}
                    height={232}
                  />
                  <button
                    onClick={() =>
                      copy(
                        pairingUrl(info.addresses[selectedAddr], info.port, info.token!),
                        "配对链接已复制"
                      )
                    }
                    className="text-xs text-zinc-500 underline underline-offset-2 transition-colors hover:text-zinc-300"
                  >
                    复制配对链接（含令牌，可发给自己）
                  </button>
                  <p className="text-center text-xs leading-5 text-zinc-500">
                    手机相机扫码 → 打开链接自动配对
                  </p>
                </div>
              )}
            </section>

            {/* 使用步骤 */}
            <section className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-4 text-xs leading-6 text-zinc-400">
              <h3 className="text-sm font-semibold text-zinc-300">开启步骤</h3>
              <ol className="mt-2 list-decimal space-y-1 pl-4">
                <li>
                  以远程模式启动服务：
                  <code className="rounded bg-zinc-800 px-1.5 py-0.5 text-emerald-400">
                    npm run dev:remote
                  </code>
                  （或
                  <code className="mx-1 rounded bg-zinc-800 px-1.5 py-0.5 text-emerald-400">
                    npm run start:remote
                  </code>
                  ）
                </li>
                <li>
                  外网访问需安装 Tailscale（Mac 与手机登录同一账号，手机即可在任意网络
                  访问 100.x 地址）
                </li>
                <li>手机扫码或输入令牌配对，之后可控制服务启停与 macOS 应用</li>
              </ol>
            </section>

            {/* 危险操作 */}
            <section className="flex gap-2.5">
              <button
                onClick={() => generateToken("reset")}
                className="flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm text-zinc-300 transition-colors hover:border-amber-500/50 hover:text-amber-400"
              >
                <ArrowsClockwiseIcon size={15} /> 重新生成令牌
              </button>
              <button
                onClick={disableRemote}
                className="flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm text-zinc-300 transition-colors hover:border-red-500/50 hover:text-red-400"
              >
                <ProhibitIcon size={15} /> 停用远程控制
              </button>
            </section>
          </div>
        )}

        {/* Toast */}
        {toast && (
          <div
            className={`fixed bottom-5 right-5 z-50 rounded-lg px-4 py-2 text-xs font-medium shadow-lg ${
              toast.type === "ok"
                ? "border border-emerald-500/40 bg-emerald-950 text-emerald-300"
                : "border border-red-500/40 bg-red-950 text-red-300"
            }`}
          >
            {toast.msg}
          </div>
        )}
      </div>
    </div>
  );
}
