"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  FileCodeIcon,
  ArrowsClockwiseIcon,
  XIcon,
  ConfettiIcon,
  XCircleIcon,
  WarningIcon,
  CheckIcon,
  LightbulbIcon,
  WrenchIcon,
  CaretRightIcon,
  TerminalIcon,
  TrashIcon,
  LockIcon,
  QuestionIcon,
} from "@phosphor-icons/react";
import { normalizeEntry } from "@/lib/envfiles/aggregate";
import type { EnvEntrySuggestion, EnvFileInfo, EnvFilesAnalysisResult, PathEntryReport } from "@/lib/envfiles/types";
import { useModalA11y } from "@/components/ui/use-focus-trap";

interface EnvFilesDrawerProps {
  onClose: () => void;
}

type TabKey = "files" | "entries" | "suggestions";

const KIND_LABEL: Record<string, string> = {
  paths: "/etc/paths",
  "paths-d": "paths.d",
  "shell-rc": "shell rc",
};

const DIRECTION_LABEL: Record<string, string> = {
  prepend: "前插",
  append: "追加",
  static: "静态",
};

export function EnvFilesDrawer({ onClose }: EnvFilesDrawerProps) {
  const [data, setData] = useState<EnvFilesAnalysisResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<TabKey>("files");
  const [copied, setCopied] = useState<string | null>(null);
  const [toast, setToast] = useState<{ msg: string; type: "ok" | "err" } | null>(null);
  const [expandedFile, setExpandedFile] = useState<string | null>(null);
  const [fileContents, setFileContents] = useState<Record<string, string>>({});
  const [confirmRemove, setConfirmRemove] = useState<{
    path: string;
    lineNumber: number;
    expectedRaw: string;
  } | null>(null);
  const [busy, setBusy] = useState(false);

  // 所有 Toast（含错误）统一 3s 自动消失，对齐 doctor-drawer 的成功 Toast 行为
  const showToast = useCallback((t: { msg: string; type: "ok" | "err" }) => {
    setToast(t);
    setTimeout(() => setToast(null), 3000);
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/envfiles");
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      setData(await res.json());
    } catch (e) {
      showToast({ msg: `环境文件扫描失败: ${e}`, type: "err" });
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    const t = setTimeout(() => load(), 0);
    return () => clearTimeout(t);
  }, [load]);

  const panelRef = useRef<HTMLDivElement>(null);
  useModalA11y(panelRef, { onEscape: onClose });

  const handleCopy = useCallback((text: string, label = "已复制") => {
    navigator.clipboard.writeText(text).then(() => {
      setCopied(text);
      showToast({ msg: `${label}: ${text}`, type: "ok" });
      setTimeout(() => setCopied(null), 1500);
    });
  }, [showToast]);

  /** 调用动作白名单网关 */
  const runAction = useCallback(
    async (id: string, params: Record<string, string>): Promise<string> => {
      const res = await fetch("/api/action", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, params }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        throw new Error(json.error || `HTTP ${res.status}`);
      }
      return json.output as string;
    },
    [],
  );

  const toggleFile = useCallback(
    async (file: EnvFileInfo) => {
      if (expandedFile === file.path) {
        setExpandedFile(null);
        return;
      }
      setExpandedFile(file.path);
      if (!fileContents[file.path] && file.exists) {
        try {
          const output = await runAction("envfile.read", { path: file.path });
          setFileContents((prev) => ({ ...prev, [file.path]: output }));
        } catch (e) {
          setFileContents((prev) => ({ ...prev, [file.path]: `读取失败: ${e}` }));
        }
      }
    },
    [expandedFile, fileContents, runAction],
  );

  const handleRemoveLine = useCallback(
    async (target: { path: string; lineNumber: number; expectedRaw: string }) => {
      setBusy(true);
      try {
        const output = await runAction("envfile.removeLine", {
          path: target.path,
          lineNumber: String(target.lineNumber),
          expectedRaw: target.expectedRaw,
        });
        showToast({ msg: output.split("\n")[0], type: "ok" });
        setConfirmRemove(null);
        // 使该文件的缓存内容失效，展开时重新拉取
        setFileContents((prev) => {
          const next = { ...prev };
          delete next[target.path];
          return next;
        });
        await load();
      } catch (e) {
        showToast({ msg: `删行失败: ${e}`, type: "err" });
      } finally {
        setBusy(false);
      }
    },
    [runAction, load, showToast],
  );

  const handleCopyCommand = useCallback(
    async (path: string) => {
      try {
        const cmd = await runAction("envfile.pathsDRemoveCommand", { path });
        handleCopy(cmd, "已复制清理命令（需在终端执行）");
      } catch (e) {
        showToast({ msg: `生成命令失败: ${e}`, type: "err" });
      }
    },
    [runAction, handleCopy, showToast],
  );

  /** entry → 条目报告 映射，用于注入行的问题高亮 */
  const entryStatus = useMemo(() => {
    const map = new Map<string, PathEntryReport>();
    for (const e of data?.entries ?? []) map.set(normalizeEntry(e.entry), e);
    return map;
  }, [data]);

  const existingFiles = useMemo(() => data?.files.filter((f) => f.exists) ?? [], [data]);

  const entryBadge = (entry: string | null) => {
    if (!entry) return null;
    const report = entryStatus.get(normalizeEntry(entry));
    if (!report) return null;
    if (report.exists === false) {
      return (
        <span className="inline-flex items-center gap-1 rounded bg-red-950/80 border border-red-800/60 px-1.5 py-0.5 text-[10px] font-semibold text-red-300">
          <XCircleIcon size={10} weight="fill" /> {report.existsButNotDirectory ? "存在但不是目录" : "失效"}
        </span>
      );
    }
    if (report.isDuplicate) {
      return (
        <span className="inline-flex items-center gap-1 rounded bg-amber-950/80 border border-amber-800/60 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300">
          <WarningIcon size={10} weight="fill" /> 重复注入 ×{report.sourceCount}
        </span>
      );
    }
    return null;
  };

  const suggestionCard = (s: EnvEntrySuggestion) => (
    <div key={s.id} className="rounded-xl border border-zinc-800/80 bg-zinc-900/50 p-4 space-y-2">
      <div className="flex items-center gap-2">
        {s.level === "warning" ? (
          <WarningIcon size={16} weight="fill" className="shrink-0 text-amber-400" />
        ) : (
          <LightbulbIcon size={16} weight="fill" className="shrink-0 text-emerald-400" />
        )}
        <h4 className="font-semibold text-sm text-zinc-200">{s.title}</h4>
      </div>
      <p className="text-xs text-zinc-400 leading-relaxed">{s.detail}</p>
      <div className="mt-2 rounded bg-zinc-950/80 border border-zinc-800/60 p-2.5 text-xs text-emerald-300 font-mono">
        <span className="text-zinc-400 font-sans flex items-center gap-1 mb-1">
          <WrenchIcon size={12} /> 优化建议：
        </span>
        {s.fixTip}
      </div>
      {s.copyCommand && (
        <button
          onClick={() => handleCopy(s.copyCommand as string, "已复制清理命令")}
          className="flex items-center gap-1.5 rounded-lg border border-red-800/60 bg-red-950/40 px-2.5 py-1.5 text-xs font-medium text-red-200 transition-colors hover:border-red-600 hover:text-white"
        >
          <TerminalIcon size={12} weight="bold" />
          {copied === s.copyCommand ? (
            <>
              <CheckIcon size={12} weight="bold" /> 已复制，请在终端执行
            </>
          ) : (
            "复制清理命令（需 sudo）"
          )}
        </button>
      )}
    </div>
  );

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/60 backdrop-blur-xs">
      <div className="flex-1" onClick={onClose} />

      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label="环境变量文件维护"
        tabIndex={-1}
        className="flex w-full max-w-3xl flex-col bg-zinc-950 border-l border-zinc-800 shadow-2xl animate-in slide-in-from-right duration-200 outline-none"
      >
        {/* 顶部标题栏 */}
        <div className="flex items-center justify-between border-b border-zinc-800 px-6 py-4">
          <div>
            <h2 className="text-lg font-semibold text-zinc-100 flex items-center gap-2">
              <FileCodeIcon size={18} className="text-sky-400" /> 环境变量文件维护
            </h2>
            <p className="mt-0.5 text-xs text-zinc-400">
              盘点所有 PATH 注入源文件，看清每个文件维护了什么、谁在重复注入
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => load()}
              disabled={loading}
              title="重新扫描"
              className="rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 text-xs font-medium text-zinc-300 transition-colors hover:border-zinc-700 hover:text-white disabled:opacity-50"
            >
              {loading ? (
                "扫描中…"
              ) : (
                <>
                  <ArrowsClockwiseIcon size={12} weight="bold" className="inline-block" /> 重新扫描
                </>
              )}
            </button>
            <button
              onClick={onClose}
              aria-label="关闭"
              className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
            >
              <XIcon size={14} weight="bold" />
            </button>
          </div>
        </div>

        {/* 汇总 + Tab 导航 */}
        {data && (
          <div className="border-b border-zinc-800 px-6 py-2.5 bg-zinc-900/40">
            <div className="flex items-center gap-3 pb-2 text-[11px] text-zinc-400">
              <span>
                注入源文件 <b className="text-zinc-200">{data.summary.fileCount}</b>
              </span>
              <span>
                注入语句 <b className="text-zinc-200">{data.summary.injectionCount}</b>
              </span>
              <span>
                去重条目 <b className="text-zinc-200">{data.summary.uniqueEntryCount}</b>
              </span>
              {(data.summary.deadCount > 0 || data.summary.duplicateEntryCount > 0) && (
                <>
                  <span className="text-red-400">
                    失效 <b>{data.summary.deadCount}</b>
                  </span>
                  <span className="text-amber-400">
                    重复 <b>{data.summary.duplicateEntryCount}</b>
                  </span>
                </>
              )}
            </div>
            <div className="flex items-center gap-2 text-xs">
              {(
                [
                  ["files", `注入源文件 (${data.summary.fileCount})`],
                  ["entries", `PATH 条目 (${data.summary.uniqueEntryCount})`],
                  ["suggestions", `问题与建议 (${data.suggestions.length})`],
                ] as Array<[TabKey, string]>
              ).map(([key, label]) => (
                <button
                  key={key}
                  onClick={() => setActiveTab(key)}
                  className={`rounded-md px-3 py-1.5 font-medium transition-colors ${
                    activeTab === key
                      ? "bg-zinc-800 text-zinc-100"
                      : "text-zinc-400 hover:bg-zinc-900 hover:text-zinc-300"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* 内容主体 */}
        <div className="flex-1 overflow-y-auto px-6 py-4 space-y-3">
          {loading && !data && (
            <div className="flex flex-col items-center justify-center py-16 text-zinc-500 space-y-3">
              <div className="h-6 w-6 animate-spin rounded-full border-2 border-zinc-600 border-t-sky-500" />
              <p className="text-xs">正在盘点 PATH 注入源文件…</p>
            </div>
          )}

          {/* Tab 1: 注入源文件 */}
          {!loading && activeTab === "files" && data && (
            <div className="space-y-2">
              {existingFiles.length === 0 && (
                <div className="py-16 text-center text-xs text-zinc-500">
                  未发现任何环境变量注入源文件
                </div>
              )}
              {existingFiles.map((file) => {
                  const expanded = expandedFile === file.path;
                  const hasDead = file.injections.some((inj) => entryStatus.get(inj.entry ?? "")?.exists === false);
                  const hasDup = file.injections.some((inj) => entryStatus.get(inj.entry ?? "")?.isDuplicate);
                  return (
                    <div
                      key={file.path}
                      className={`rounded-xl border p-4 space-y-2 ${
                        file.error
                          ? "border-red-900/50 bg-red-950/20"
                          : "border-zinc-800/80 bg-zinc-900/50"
                      }`}
                    >
                      {/* 文件头 */}
                      <button
                        onClick={() => toggleFile(file)}
                        className="flex w-full items-center justify-between gap-3 text-left"
                      >
                        <div className="flex min-w-0 items-center gap-2">
                          <CaretRightIcon
                            size={12}
                            weight="bold"
                            className={`shrink-0 text-zinc-500 transition-transform ${expanded ? "rotate-90" : ""}`}
                          />
                          <span className="truncate font-mono text-xs font-medium text-zinc-200">
                            {file.displayPath}
                          </span>
                          <span
                            className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium ${
                              file.scope === "system"
                                ? "bg-zinc-800 border border-zinc-700 text-zinc-400"
                                : "bg-sky-950/70 border border-sky-800/60 text-sky-300"
                            }`}
                          >
                            {file.scope === "system" ? "系统" : "用户"}
                          </span>
                          <span className="shrink-0 rounded bg-zinc-800/70 px-1.5 py-0.5 text-[10px] text-zinc-400">
                            {KIND_LABEL[file.kind] ?? file.kind}
                          </span>
                          {hasDead && (
                            <span className="shrink-0 rounded bg-red-950/80 border border-red-800/60 px-1.5 py-0.5 text-[10px] font-semibold text-red-300">
                              含失效
                            </span>
                          )}
                          {hasDup && (
                            <span className="shrink-0 rounded bg-amber-950/80 border border-amber-800/60 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300">
                              含重复
                            </span>
                          )}
                        </div>
                        <span className="shrink-0 text-[10px] text-zinc-500">
                          {file.injections.length} 条注入
                        </span>
                      </button>

                      {/* 元信息 */}
                      <div className="flex items-center gap-3 pl-5 text-[10px] text-zinc-500">
                        <span>{file.owner ?? "?"}</span>
                        {file.modifiedAt && <span>修改于 {file.modifiedAt.slice(0, 10)}</span>}
                        {file.error && <span className="text-red-400">读取错误: {file.error}</span>}
                      </div>

                      {/* 注入语句列表 */}
                      {file.injections.length > 0 && (
                        <div className="space-y-1.5 pl-5">
                          {file.injections.map((inj, injIdx) => {
                            const isUserRc = file.scope === "user" && file.kind === "shell-rc";
                            // 同一行派生的多条注入（如 brew shellenv 的 bin+sbin）只在首条提供删行按钮，
                            // 否则第二条删行必然因 expectedRaw 不匹配而失败
                            const isFirstOnLine =
                              file.injections.findIndex((x) => x.lineNumber === inj.lineNumber) === injIdx;
                            return (
                              <div
                                key={`${inj.lineNumber}-${inj.expression}`}
                                className="flex items-start justify-between gap-3 rounded-lg border border-zinc-800/60 bg-zinc-950/60 p-2.5 text-xs"
                              >
                                <div className="min-w-0 space-y-1">
                                  <div className="flex items-center gap-2 font-mono">
                                    <span className="w-6 shrink-0 text-right text-zinc-500">{inj.lineNumber}</span>
                                    <span className="break-all text-zinc-300">{inj.raw}</span>
                                  </div>
                                  <div className="flex items-center gap-2 flex-wrap pl-8">
                                    {inj.entry && (
                                      <span className="rounded bg-zinc-800 border border-zinc-700 px-1.5 py-0.2 text-[10px] font-mono text-zinc-300">
                                        → {inj.displayEntry ?? inj.entry}
                                      </span>
                                    )}
                                    <span className="rounded bg-zinc-900 px-1.5 py-0.2 text-[10px] text-zinc-400">
                                      {DIRECTION_LABEL[inj.direction] ?? inj.direction}
                                    </span>
                                    <span className="text-[10px] text-zinc-500">{inj.mechanism}</span>
                                    {entryBadge(inj.entry)}
                                    {inj.sourceComment && (
                                      <span className="rounded bg-amber-950/50 px-1.5 py-0.2 text-[10px] text-amber-400/90">
                                        ⌂ {inj.sourceComment}
                                      </span>
                                    )}
                                  </div>
                                </div>
                                {isUserRc && isFirstOnLine ? (
                                  confirmRemove?.path === file.path && confirmRemove.lineNumber === inj.lineNumber ? (
                                    /* 二次确认面板 */
                                    <div className="shrink-0 space-y-1.5 rounded-lg border border-red-800/60 bg-red-950/40 p-2 text-[10px] text-red-200">
                                      <p className="font-semibold">确认删除该行？</p>
                                      <p className="text-red-300/80">
                                        原文件会先备份到 ~/.dev-dash-backups/，新开终端后生效。
                                      </p>
                                      <div className="flex items-center gap-1.5">
                                        <button
                                          onClick={() =>
                                            handleRemoveLine({
                                              path: file.path,
                                              lineNumber: inj.lineNumber,
                                              expectedRaw: inj.raw,
                                            })
                                          }
                                          disabled={busy}
                                          className="flex items-center gap-1 rounded bg-red-600 px-2 py-1 font-semibold text-white hover:bg-red-500 disabled:opacity-50"
                                        >
                                          <TrashIcon size={10} weight="bold" /> {busy ? "删除中…" : "确认删除"}
                                        </button>
                                        <button
                                          onClick={() => setConfirmRemove(null)}
                                          disabled={busy}
                                          className="rounded border border-zinc-700 px-2 py-1 text-zinc-300 hover:border-zinc-500 disabled:opacity-50"
                                        >
                                          取消
                                        </button>
                                      </div>
                                    </div>
                                  ) : (
                                    <button
                                      onClick={() =>
                                        setConfirmRemove({
                                          path: file.path,
                                          lineNumber: inj.lineNumber,
                                          expectedRaw: inj.raw,
                                        })
                                      }
                                      title="精确删行（自动备份）"
                                      className="shrink-0 rounded border border-zinc-800 px-2 py-1 text-[11px] text-zinc-400 transition-colors hover:border-red-700 hover:text-red-300"
                                    >
                                      删行
                                    </button>
                                  )
                                ) : file.kind === "paths-d" ? (
                                  <button
                                    onClick={() => handleCopyCommand(file.path)}
                                    title="生成 sudo rm 命令（需在终端执行）"
                                    className="flex shrink-0 items-center gap-1 rounded border border-zinc-800 px-2 py-1 text-[11px] text-zinc-400 transition-colors hover:border-sky-700 hover:text-sky-300"
                                  >
                                    <LockIcon size={10} weight="bold" />
                                    {copied === `sudo rm ${file.path}` ? "已复制" : "清理命令"}
                                  </button>
                                ) : null}
                              </div>
                            );
                          })}
                        </div>
                      )}

                      {/* 展开的原文 */}
                      {expanded && (
                        <pre className="ml-5 overflow-x-auto rounded-lg border border-zinc-800/60 bg-zinc-950/80 p-3 font-mono text-[11px] leading-relaxed text-zinc-400">
                          {fileContents[file.path] ?? "加载中…"}
                        </pre>
                      )}
                    </div>
                  );
                })}
            </div>
          )}

          {/* Tab 2: PATH 条目聚合 */}
          {!loading && activeTab === "entries" && data && (
            <div className="space-y-2">
              {data.entries.length === 0 && (
                <div className="py-16 text-center text-xs text-zinc-500">未解析出任何 PATH 条目</div>
              )}
              {data.entries.map((e) => (
                <div
                  key={e.entry}
                  className={`rounded-lg border p-3 text-xs ${
                    e.exists === false
                      ? "border-red-900/50 bg-red-950/20"
                      : e.isDuplicate
                        ? "border-amber-900/50 bg-amber-950/20"
                        : "border-zinc-800/80 bg-zinc-900/40"
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 space-y-1.5">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="break-all font-mono font-medium text-zinc-200">{e.entry}</span>
                        <span className="rounded bg-zinc-800 border border-zinc-700 px-1.5 py-0.2 text-[10px] text-zinc-300">
                          {e.sourceTag}
                        </span>
                      </div>
                      <div className="flex items-center gap-2 flex-wrap text-[11px]">
                        {e.exists === false ? (
                          <span className="font-semibold text-red-400 flex items-center gap-1">
                            <XCircleIcon size={13} weight="fill" /> {e.existsButNotDirectory ? "路径存在但不是目录" : "目录不存在 (失效)"}
                          </span>
                        ) : e.isDuplicate ? (
                          <span className="font-semibold text-amber-400 flex items-center gap-1">
                            <WarningIcon size={13} weight="fill" /> 被 {e.sourceCount} 个文件重复注入
                          </span>
                        ) : e.exists === null ? (
                          <span className="text-zinc-400 flex items-center gap-1">
                            <QuestionIcon size={13} weight="bold" /> 存在性未知（权限不足）
                          </span>
                        ) : (
                          <span className="text-emerald-400 flex items-center gap-1">
                            <CheckIcon size={13} weight="bold" /> 正常
                          </span>
                        )}
                        {e.isSymlink && (
                          <span className="text-zinc-400">
                            软链接 → {e.symlinkTarget}
                            {e.symlinkTargetExists === false && (
                              <span className="text-red-400">（目标不可达）</span>
                            )}
                          </span>
                        )}
                      </div>
                      {/* 来源文件列表 */}
                      <div className="flex items-center gap-1.5 flex-wrap pt-0.5">
                        {e.occurrences.map((o) => (
                          <span
                            key={`${o.file}-${o.lineNumber}`}
                            className="rounded bg-zinc-950/80 border border-zinc-800/60 px-1.5 py-0.2 font-mono text-[10px] text-zinc-400"
                          >
                            {o.displayFile}:{o.lineNumber}
                            <span className="ml-1 text-zinc-500">{DIRECTION_LABEL[o.direction]}</span>
                          </span>
                        ))}
                      </div>
                    </div>
                    <button
                      onClick={() => handleCopy(e.entry, "已复制条目路径")}
                      className="shrink-0 rounded border border-zinc-800 px-2 py-1 text-[11px] text-zinc-400 transition-colors hover:border-zinc-600 hover:text-zinc-200"
                    >
                      {copied === e.entry ? (
                        <span className="flex items-center gap-1 text-emerald-400">
                          <CheckIcon size={12} weight="bold" /> 已复制
                        </span>
                      ) : (
                        "复制"
                      )}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Tab 3: 问题与建议 */}
          {!loading && activeTab === "suggestions" && data && (
            <div className="space-y-3">
              {data.suggestions.length === 0 ? (
                <div className="py-16 text-center text-xs text-zinc-500 flex items-center justify-center gap-2">
                  <ConfettiIcon size={16} className="text-emerald-400" />
                  环境文件全部健康，没有任何失效或重复注入！
                </div>
              ) : (
                data.suggestions.map(suggestionCard)
              )}
            </div>
          )}
        </div>

        {/* Toast */}
        {toast && (
          <div
            className={`fixed bottom-5 right-5 z-50 rounded-lg px-4 py-2 text-xs font-medium shadow-lg transition-opacity ${
              toast.type === "ok"
                ? "border border-emerald-500/40 bg-emerald-950 text-emerald-200"
                : "border border-red-500/40 bg-red-950 text-red-200"
            }`}
          >
            {toast.msg}
          </div>
        )}
      </div>
    </div>
  );
}
