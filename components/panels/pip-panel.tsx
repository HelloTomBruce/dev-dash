"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { ActionResultModal } from "@/components/action-result-modal";
import {
  WarningIcon,
  CheckIcon,
  BroomIcon,
  ArrowUpIcon,
  CopyIcon,
  MagnifyingGlassIcon,
  ArrowsClockwiseIcon,
  PlusIcon,
  FilePyIcon,
  CaretDownIcon,
  CaretUpIcon,
} from "@phosphor-icons/react";
import { BackLink, InfoCard, PanelButton, useActionRunner } from "./shared";

interface PipPackage {
  name: string;
  version: string;
  latest: string | null;
}

interface PipDetail {
  version: string | null;
  location: string | null;
  pythonVersion: string | null;
  config: {
    indexUrl: string | null;
    trustedHost: string | null;
    extraIndexUrl: string | null;
  };
  cache: {
    httpLocation: string | null;
    httpSize: string | null;
    httpFiles: number | null;
    wheelsLocation: string | null;
    wheelsSize: string | null;
    wheelsFiles: number | null;
  };
  packages: PipPackage[];
  outdatedCount: number;
}

const POPULAR_MIRRORS = [
  { name: "清华大学 (TUNA)", url: "https://pypi.tuna.tsinghua.edu.cn/simple" },
  { name: "阿里云 (Aliyun)", url: "https://mirrors.aliyun.com/pypi/simple/" },
  { name: "腾讯云 (Tencent)", url: "https://mirrors.cloud.tencent.com/pypi/simple/" },
  { name: "华为云 (Huawei)", url: "https://repo.huaweicloud.com/repository/pypi/simple/" },
  { name: "中科大 (USTC)", url: "https://pypi.mirrors.ustc.edu.cn/simple/" },
  { name: "官方默认 (PyPI)", url: "" },
];

const QUICK_PACKAGES = ["requests", "httpx", "fastapi", "ruff", "rich", "pytest"];

export function PipDetailPanel() {
  const [detail, setDetail] = useState<PipDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [onlyOutdated, setOnlyOutdated] = useState(false);
  const [installName, setInstallName] = useState("");
  const [customMirror, setCustomMirror] = useState("");
  const [showMirrorCard, setShowMirrorCard] = useState(false);
  const [showCacheCard, setShowCacheCard] = useState(false);
  const [copiedText, setCopiedText] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setError(null);
      const res = await fetch("/api/tools/pip");
      const j = await res.json();
      if (j.error) throw new Error(j.error);
      setDetail(j);
      setCustomMirror(j.config?.indexUrl ?? "");
    } catch (e) {
      setError(String(e));
    }
  }, []);

  const { modal, busy, runAction, closeModal } = useActionRunner(() => load());

  useEffect(() => {
    const t = setTimeout(load, 0);
    return () => clearTimeout(t);
  }, [load]);

  const handleCopy = (text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedText(text);
    setTimeout(() => setCopiedText(null), 1500);
  };

  const outdatedList = useMemo(
    () => detail?.packages.filter((p) => p.latest) ?? [],
    [detail]
  );

  const filteredPackages = useMemo(() => {
    let list = detail?.packages ?? [];
    if (onlyOutdated) {
      list = list.filter((p) => p.latest);
    }
    if (!search.trim()) return list;
    const q = search.toLowerCase().trim();
    return list.filter((p) => p.name.toLowerCase().includes(q));
  }, [detail, search, onlyOutdated]);

  const currentMirrorDisplay = useMemo(() => {
    if (!detail?.config.indexUrl) return "官方默认 (PyPI)";
    const matched = POPULAR_MIRRORS.find((m) => m.url === detail.config.indexUrl);
    return matched ? matched.name : detail.config.indexUrl;
  }, [detail]);

  return (
    <main className="mx-auto max-w-4xl px-6 py-10">
      <BackLink />

      <header className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <h1 className="text-2xl font-bold text-zinc-100 flex items-center gap-2">
            pip
            {detail?.version && (
              <span className="font-mono text-base font-medium text-emerald-400">
                v{detail.version}
              </span>
            )}
          </h1>
          {detail?.pythonVersion && (
            <span className="rounded-md border border-zinc-800 bg-zinc-900/90 px-2 py-0.5 text-xs text-zinc-400 font-mono">
              Python {detail.pythonVersion}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {detail && (
            <span
              className="rounded-md border border-zinc-800 bg-zinc-900 px-2.5 py-1 font-mono text-[11px] text-zinc-400 flex items-center gap-1.5"
              title={detail.config.indexUrl || "https://pypi.org/simple"}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  detail.config.indexUrl ? "bg-amber-400" : "bg-emerald-400"
                }`}
              />
              {currentMirrorDisplay}
            </span>
          )}

          {outdatedList.length > 0 && (
            <PanelButton
              label={`升级所有过期包 (${outdatedList.length})`}
              disabled={busy}
              onClick={() =>
                runAction({
                  actionId: "pip.upgrade-all",
                  label: "升级所有过期 Python 包",
                })
              }
            />
          )}

          <PanelButton
            label="清理缓存"
            disabled={busy}
            onClick={() =>
              runAction({
                actionId: "pip.cache-purge",
                label: "清理 pip 缓存",
              })
            }
          />

          <button
            onClick={load}
            disabled={busy}
            className="flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs text-zinc-200 hover:border-zinc-500 disabled:opacity-50"
          >
            <ArrowsClockwiseIcon size={13} className={busy ? "animate-spin" : ""} />
            刷新
          </button>
        </div>
      </header>

      {error && (
        <div className="mt-6 rounded-lg border border-red-500/40 bg-red-950/30 p-4 text-sm text-red-400">
          {error}
        </div>
      )}

      {!detail && !error && (
        <div className="mt-8 space-y-3">
          <div className="h-20 animate-pulse rounded-xl bg-zinc-900" />
          <div className="h-40 animate-pulse rounded-xl bg-zinc-900" />
        </div>
      )}

      {detail && (
        <>
          {/* 指标概要 */}
          <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
            <InfoCard label="已装包数量" value={`${detail.packages.length} 个`} />
            <InfoCard
              label="可升级包"
              value={`${detail.outdatedCount} 个`}
              accent={detail.outdatedCount === 0}
              warn={detail.outdatedCount > 0}
            />
            <InfoCard
              label="HTTP 缓存大小"
              value={detail.cache.httpSize ?? "0 bytes"}
              mono
            />
            <InfoCard
              label="当前镜像源"
              value={detail.config.indexUrl ? "国内加速源" : "官方 PyPI"}
              accent={!detail.config.indexUrl}
              warn={!!detail.config.indexUrl}
            />
          </div>

          {/* 镜像源管理模块 */}
          <section className="mt-6 rounded-xl border border-zinc-800 bg-zinc-900/50 p-4">
            <div
              className="flex items-center justify-between cursor-pointer select-none"
              onClick={() => setShowMirrorCard((v) => !v)}
            >
              <div>
                <h2 className="text-sm font-semibold text-zinc-200 flex items-center gap-2">
                  <span>pip 镜像源配置</span>
                  <span className="text-xs font-normal text-zinc-500">
                    ({currentMirrorDisplay})
                  </span>
                </h2>
                <p className="mt-0.5 text-xs text-zinc-500 font-mono truncate max-w-xl">
                  {detail.config.indexUrl || "https://pypi.org/simple (官方默认)"}
                </p>
              </div>
              <button className="text-zinc-400 hover:text-zinc-200 p-1">
                {showMirrorCard ? <CaretUpIcon size={16} /> : <CaretDownIcon size={16} />}
              </button>
            </div>

            {showMirrorCard && (
              <div className="mt-4 pt-4 border-t border-zinc-800 space-y-4">
                <div>
                  <label className="text-xs font-medium text-zinc-400 block mb-2">
                    快捷切换镜像源
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2">
                    {POPULAR_MIRRORS.map((m) => {
                      const isCurrent =
                        (m.url === "" && !detail.config.indexUrl) ||
                        m.url === detail.config.indexUrl;
                      return (
                        <button
                          key={m.name}
                          disabled={isCurrent || busy}
                          onClick={() =>
                            runAction({
                              actionId: "pip.set-index",
                              label: `切换 pip 镜像源至 ${m.name}`,
                              params: { url: m.url },
                            })
                          }
                          className={`flex flex-col items-start rounded-lg border p-2.5 text-left transition-all ${
                            isCurrent
                              ? "border-emerald-500/50 bg-emerald-950/20 text-emerald-300"
                              : "border-zinc-800 bg-zinc-900/90 hover:border-zinc-600 text-zinc-300"
                          } disabled:opacity-50`}
                        >
                          <span className="text-xs font-semibold flex items-center justify-between w-full">
                            {m.name}
                            {isCurrent && (
                              <span className="flex items-center gap-1 text-[10px] text-emerald-400">
                                <CheckIcon size={11} weight="bold" /> 当前
                              </span>
                            )}
                          </span>
                          <span className="text-[10px] text-zinc-500 truncate w-full mt-1 font-mono">
                            {m.url || "https://pypi.org/simple"}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="flex gap-2 pt-2 border-t border-zinc-800/80">
                  <input
                    value={customMirror}
                    onChange={(e) => setCustomMirror(e.target.value)}
                    placeholder="自定义源 URL (以 http:// 或 https:// 开头)"
                    className="flex-1 rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-1.5 font-mono text-xs text-zinc-200 placeholder-zinc-600 outline-none focus:border-zinc-600"
                  />
                  <button
                    disabled={busy || !customMirror.trim()}
                    onClick={() =>
                      runAction({
                        actionId: "pip.set-index",
                        label: `应用自定义镜像源`,
                        params: { url: customMirror.trim() },
                      })
                    }
                    className="rounded-lg border border-zinc-700 bg-zinc-800 px-3 py-1.5 text-xs text-zinc-200 hover:border-zinc-500 disabled:opacity-50"
                  >
                    应用
                  </button>
                  {detail.config.indexUrl && (
                    <button
                      disabled={busy}
                      onClick={() =>
                        runAction({
                          actionId: "pip.set-index",
                          label: "还原 pip 官方默认源",
                          params: { url: "" },
                        })
                      }
                      className="rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-1.5 text-xs text-zinc-400 hover:text-zinc-200 disabled:opacity-50"
                    >
                      还原官方源
                    </button>
                  )}
                </div>
              </div>
            )}
          </section>

          {/* 缓存与环境信息折叠卡片 */}
          <section className="mt-4 rounded-xl border border-zinc-800 bg-zinc-900/50 p-4">
            <div
              className="flex items-center justify-between cursor-pointer select-none"
              onClick={() => setShowCacheCard((v) => !v)}
            >
              <div>
                <h2 className="text-sm font-semibold text-zinc-200 flex items-center gap-2">
                  <BroomIcon size={14} className="text-zinc-400" />
                  <span>缓存与安装目录</span>
                </h2>
                <p className="mt-0.5 text-xs text-zinc-500 font-mono truncate max-w-xl">
                  {detail.location || "未知安装位置"}
                </p>
              </div>
              <button className="text-zinc-400 hover:text-zinc-200 p-1">
                {showCacheCard ? <CaretUpIcon size={16} /> : <CaretDownIcon size={16} />}
              </button>
            </div>

            {showCacheCard && (
              <div className="mt-4 pt-4 border-t border-zinc-800 text-xs space-y-3">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div className="rounded-lg border border-zinc-800/80 bg-zinc-950/70 p-3">
                    <p className="text-zinc-400 font-medium">HTTP 缓存 (Packages & Wheel Cache)</p>
                    <p className="mt-1 font-mono text-[11px] text-zinc-500 break-all">
                      {detail.cache.httpLocation ?? "无"}
                    </p>
                    <div className="mt-2 flex items-center justify-between text-zinc-400">
                      <span>占用大小: <strong className="text-zinc-200">{detail.cache.httpSize ?? "0 B"}</strong></span>
                      <span>文件数: <strong className="text-zinc-200">{detail.cache.httpFiles ?? 0}</strong></span>
                    </div>
                  </div>

                  <div className="rounded-lg border border-zinc-800/80 bg-zinc-950/70 p-3">
                    <p className="text-zinc-400 font-medium">本地编译 Wheels (Build Cache)</p>
                    <p className="mt-1 font-mono text-[11px] text-zinc-500 break-all">
                      {detail.cache.wheelsLocation ?? "无"}
                    </p>
                    <div className="mt-2 flex items-center justify-between text-zinc-400">
                      <span>占用大小: <strong className="text-zinc-200">{detail.cache.wheelsSize ?? "0 B"}</strong></span>
                      <span>Wheel 数: <strong className="text-zinc-200">{detail.cache.wheelsFiles ?? 0}</strong></span>
                    </div>
                  </div>
                </div>

                <div className="flex justify-end pt-1">
                  <PanelButton
                    label="立即清理全部缓存 (pip cache purge)"
                    disabled={busy}
                    onClick={() =>
                      runAction({
                        actionId: "pip.cache-purge",
                        label: "清理 pip 全部缓存",
                      })
                    }
                  />
                </div>
              </div>
            )}
          </section>

          {/* 快捷安装新包 */}
          <section className="mt-6 rounded-xl border border-zinc-800 bg-zinc-900/60 p-4">
            <h2 className="text-sm font-semibold text-zinc-200 mb-2 flex items-center gap-1.5">
              <PlusIcon size={14} weight="bold" /> 安装 Python 包
            </h2>
            <div className="flex gap-2">
              <input
                value={installName}
                onChange={(e) => setInstallName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && installName.trim() && !busy) {
                    runAction({
                      actionId: "pip.install",
                      label: `安装 Python 包 ${installName.trim()}`,
                      params: { name: installName.trim() },
                      targetText: installName.trim(),
                    });
                    setInstallName("");
                  }
                }}
                placeholder="输入要安装的 PyPI 包名，如 requests、fastapi"
                className="flex-1 rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 font-mono text-xs text-zinc-200 placeholder-zinc-600 outline-none focus:border-zinc-600"
              />
              <button
                disabled={busy || !installName.trim()}
                onClick={() => {
                  runAction({
                    actionId: "pip.install",
                    label: `安装 Python 包 ${installName.trim()}`,
                    params: { name: installName.trim() },
                    targetText: installName.trim(),
                  });
                  setInstallName("");
                }}
                className="rounded-lg border border-emerald-600/50 bg-emerald-600/15 px-4 py-2 text-xs font-medium text-emerald-300 hover:bg-emerald-600/30 disabled:opacity-50"
              >
                ＋ 安装
              </button>
            </div>
            <div className="mt-2.5 flex flex-wrap items-center gap-1.5 text-xs text-zinc-500">
              <span>快捷尝试:</span>
              {QUICK_PACKAGES.map((pkg) => (
                <button
                  key={pkg}
                  onClick={() => setInstallName(pkg)}
                  className="rounded border border-zinc-800 bg-zinc-950/80 px-2 py-0.5 font-mono text-[11px] text-zinc-400 hover:border-zinc-700 hover:text-zinc-200"
                >
                  {pkg}
                </button>
              ))}
            </div>
          </section>

          {/* 包列表与过滤 */}
          <section className="mt-8">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-sm font-semibold text-zinc-300 flex items-center gap-2">
                <span>已安装的 Python 包</span>
                <span className="text-xs font-mono text-zinc-500">
                  ({filteredPackages.length} / {detail.packages.length})
                </span>
              </h2>

              <div className="flex items-center gap-3">
                <button
                  onClick={() => setOnlyOutdated((v) => !v)}
                  className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
                    onlyOutdated
                      ? "border-amber-500/50 bg-amber-500/15 text-amber-300"
                      : "border-zinc-800 bg-zinc-900 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200"
                  }`}
                >
                  只看可更新 ({detail.outdatedCount})
                </button>
              </div>
            </div>

            <div className="relative mb-3">
              <MagnifyingGlassIcon
                size={14}
                className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-500"
              />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="搜索包名…"
                className="w-full rounded-lg border border-zinc-800 bg-zinc-900 py-2 pl-9 pr-3 text-xs text-zinc-200 placeholder-zinc-600 outline-none focus:border-zinc-600"
              />
            </div>

            <div className="overflow-hidden rounded-xl border border-zinc-800 bg-zinc-900/40">
              {filteredPackages.length === 0 ? (
                <p className="px-4 py-8 text-center text-xs text-zinc-500">
                  {search ? `未找到匹配 "${search}" 的 Python 包` : "暂无已安装包"}
                </p>
              ) : (
                filteredPackages.map((p) => {
                  const isOutdated = !!p.latest;
                  return (
                    <div
                      key={p.name}
                      className={`flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800/60 px-4 py-2.5 last:border-0 transition-colors ${
                        isOutdated ? "bg-amber-950/10 hover:bg-amber-950/20" : "hover:bg-zinc-800/30"
                      }`}
                    >
                      <div className="min-w-0 flex items-center gap-2">
                        <FilePyIcon size={16} className="text-zinc-500 shrink-0" />
                        <span className="font-mono text-[13px] font-medium text-zinc-200 truncate">
                          {p.name}
                        </span>
                        {isOutdated && (
                          <span className="shrink-0 flex items-center gap-0.5 rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] text-amber-400 font-mono">
                            <ArrowUpIcon size={10} weight="bold" /> 可升级
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-3 shrink-0">
                        <div className="font-mono text-xs text-right">
                          <span className="text-zinc-400">{p.version}</span>
                          {isOutdated && (
                            <span className="ml-1 text-amber-400">
                              → {p.latest}
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-1.5">
                          {isOutdated && (
                            <PanelButton
                              label="升级"
                              disabled={busy}
                              onClick={() =>
                                runAction({
                                  actionId: "pip.upgrade",
                                  label: `升级 Python 包 ${p.name}`,
                                  params: { name: p.name },
                                  targetText: `${p.name} (${p.version} → ${p.latest})`,
                                })
                              }
                            />
                          )}

                          <PanelButton
                            label="卸载"
                            danger
                            disabled={busy}
                            onClick={() =>
                              runAction({
                                actionId: "pip.uninstall",
                                label: `卸载 Python 包 ${p.name}`,
                                params: { name: p.name },
                                targetText: `${p.name} (${p.version})`,
                              })
                            }
                          />

                          <button
                            onClick={() => handleCopy(`pip install -U ${p.name}`)}
                            title="复制安装命令"
                            className="rounded p-1 text-zinc-500 hover:text-zinc-300 hover:bg-zinc-800 transition-colors"
                          >
                            {copiedText === `pip install -U ${p.name}` ? (
                              <CheckIcon size={12} className="text-emerald-400" />
                            ) : (
                              <CopyIcon size={12} />
                            )}
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </section>
        </>
      )}

      {modal && <ActionResultModal state={modal} onClose={closeModal} />}
    </main>
  );
}
