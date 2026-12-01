"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowsClockwiseIcon,
  CaretDownIcon,
  CaretRightIcon,
  FolderOpenIcon,
  ShieldCheckIcon,
  SparkleIcon,
  TrashIcon,
  XIcon,
} from "@phosphor-icons/react";
import type {
  ProjectDepKind,
  ProjectDepTarget,
  ProjectDepsScanResult,
} from "@/lib/cleaner/projects";
import { formatBytes } from "@/lib/utils";
import { useConfirm } from "@/components/ui/confirm-dialog";

type StalenessFilter = "all" | "30" | "90" | "180";
type KindFilter = "all" | ProjectDepKind;
type SortMode = "size" | "inactive" | "name";
type ViewMode = "grouped" | "flat";

const KIND_BADGE_STYLE: Record<ProjectDepKind, string> = {
  node_modules: "border-emerald-800/60 bg-emerald-950/70 text-emerald-300",
  "python-venv": "border-blue-800/60 bg-blue-950/70 text-blue-300",
  "rust-target": "border-orange-800/60 bg-orange-950/70 text-orange-300",
  "build-cache": "border-purple-800/60 bg-purple-950/70 text-purple-300",
};

const SIZE_BATCH_COUNT = 40;

interface ProjectGroup {
  projectName: string;
  projectPath: string;
  items: ProjectDepTarget[];
  totalSizeBytes: number;
  measuredCount: number;
  daysInactive: number;
  projectActiveAt: string;
  allProtected: boolean;
}

interface ProjectDepsTabProps {
  refreshSignal: number;
  onExecuteDelete: (paths: string[], title: string) => void;
  onCopy: (text: string) => void;
  copied: string | null;
}

function formatInactiveBadge(days: number): { text: string; className: string } {
  if (days >= 90) {
    return {
      text: `过时 · ${days} 天未动`,
      className: "border-red-800/60 bg-red-950/70 text-red-300",
    };
  }
  if (days >= 30) {
    return {
      text: `${days} 天未动`,
      className: "border-amber-800/60 bg-amber-950/70 text-amber-300",
    };
  }
  if (days > 0) {
    return {
      text: `${days} 天前活跃`,
      className: "border-zinc-700 bg-zinc-800/80 text-zinc-400",
    };
  }
  return {
    text: "今日活跃",
    className: "border-emerald-800/50 bg-emerald-950/50 text-emerald-400",
  };
}

export function ProjectDepsTab({
  refreshSignal,
  onExecuteDelete,
  onCopy,
  copied,
}: ProjectDepsTabProps) {
  const confirm = useConfirm();
  const [scanRoot, setScanRoot] = useState("~/code");
  const [rootInput, setRootInput] = useState("~/code");
  const [data, setData] = useState<ProjectDepsScanResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [sizeProgress, setSizeProgress] = useState<{ done: number; total: number } | null>(null);
  const [selectedPaths, setSelectedPaths] = useState<Set<string>>(new Set());
  const [expandedProjects, setExpandedProjects] = useState<Set<string>>(new Set());

  const [search, setSearch] = useState("");
  const [stalenessFilter, setStalenessFilter] = useState<StalenessFilter>("all");
  const [kindFilter, setKindFilter] = useState<KindFilter>("all");
  const [sortMode, setSortMode] = useState<SortMode>("size");
  const [viewMode, setViewMode] = useState<ViewMode>("grouped");

  const scanEpochRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);

  const load = useCallback(async (root: string, force = false) => {
    scanEpochRef.current += 1;
    const epoch = scanEpochRef.current;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setLoading(true);
    setError(null);
    setSizeProgress(null);

    try {
      const params = new URLSearchParams({ root });
      if (force) params.set("force", "1");
      const res = await fetch(`/api/cleaner/projects?${params.toString()}`, {
        signal: controller.signal,
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error || `HTTP ${res.status}`);
      }
      if (scanEpochRef.current !== epoch) return;

      const scanResult = json as ProjectDepsScanResult;
      setData(scanResult);
      setSelectedPaths((prev) => {
        const existing = new Set(scanResult.targets.map((t) => t.path));
        const next = new Set<string>();
        for (const p of prev) {
          if (existing.has(p)) next.add(p);
        }
        return next;
      });
      setLoading(false);

      // 分批异步测算缺失的目录体积（浅层目录优先测算）
      const pending = scanResult.targets
        .filter((t) => t.sizeBytes === null)
        .sort(
          (a, b) =>
            a.relativePath.split("/").length - b.relativePath.split("/").length
        )
        .map((t) => t.path);

      if (pending.length === 0) return;

      setSizeProgress({ done: 0, total: pending.length });
      let completed = 0;

      for (let i = 0; i < pending.length; i += SIZE_BATCH_COUNT) {
        if (scanEpochRef.current !== epoch) return;
        const batch = pending.slice(i, i + SIZE_BATCH_COUNT);
        try {
          const sizeRes = await fetch("/api/cleaner/projects", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ paths: batch }),
            signal: controller.signal,
          });
          if (!sizeRes.ok) continue;
          const { sizes } = (await sizeRes.json()) as {
            sizes: Record<string, { sizeBytes: number; humanSize: string }>;
          };
          if (scanEpochRef.current !== epoch) return;

          setData((prev) => {
            if (!prev) return prev;
            return {
              ...prev,
              targets: prev.targets.map((t) => {
                const measured = sizes[t.path];
                if (!measured) return t;
                return {
                  ...t,
                  sizeBytes: measured.sizeBytes,
                  humanSize: measured.humanSize,
                };
              }),
            };
          });
        } catch (err) {
          if ((err as Error).name === "AbortError") return;
        } finally {
          completed += batch.length;
          if (scanEpochRef.current === epoch) {
            setSizeProgress({ done: Math.min(completed, pending.length), total: pending.length });
          }
        }
      }

      if (scanEpochRef.current === epoch) {
        setSizeProgress(null);
      }
    } catch (e) {
      if ((e as Error).name === "AbortError") return;
      setError(e instanceof Error ? e.message : String(e));
      setLoading(false);
      setSizeProgress(null);
    }
  }, []);

  useEffect(() => {
    // refreshSignal 变化（删除完成后）复用未删除目录的体积缓存，仅点「重新扫描」才强制重算
    const t = setTimeout(() => load(scanRoot, false), 0);
    return () => {
      clearTimeout(t);
      abortRef.current?.abort();
    };
  }, [load, scanRoot, refreshSignal]);

  const handleApplyRoot = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = rootInput.trim() || "~/code";
    setRootInput(trimmed);
    setSelectedPaths(new Set());
    if (trimmed === scanRoot) {
      load(trimmed, true);
    } else {
      setScanRoot(trimmed);
    }
  };

  // 按筛选条件过滤
  const filteredTargets = useMemo(() => {
    if (!data) return [];
    const q = search.trim().toLowerCase();
    const minDays = stalenessFilter === "all" ? 0 : Number(stalenessFilter);

    const list = data.targets.filter((t) => {
      if (minDays > 0 && t.daysInactive < minDays) return false;
      if (kindFilter !== "all" && t.kind !== kindFilter) return false;
      if (q) {
        return (
          t.projectName.toLowerCase().includes(q) ||
          t.relativePath.toLowerCase().includes(q) ||
          t.kindLabel.toLowerCase().includes(q)
        );
      }
      return true;
    });

    list.sort((a, b) => {
      if (sortMode === "size") {
        const sa = a.sizeBytes ?? -1;
        const sb = b.sizeBytes ?? -1;
        if (sb !== sa) return sb - sa;
      } else if (sortMode === "inactive") {
        if (b.daysInactive !== a.daysInactive) return b.daysInactive - a.daysInactive;
      }
      return a.relativePath.localeCompare(b.relativePath);
    });

    return list;
  }, [data, search, stalenessFilter, kindFilter, sortMode]);

  // 按项目分组
  const groupedProjects = useMemo<ProjectGroup[]>(() => {
    const map = new Map<string, ProjectDepTarget[]>();
    for (const item of filteredTargets) {
      const existing = map.get(item.projectPath);
      if (existing) existing.push(item);
      else map.set(item.projectPath, [item]);
    }

    const groups: ProjectGroup[] = [];
    for (const [projectPath, items] of map) {
      const totalSizeBytes = items.reduce((sum, it) => sum + (it.sizeBytes ?? 0), 0);
      const measuredCount = items.filter((it) => it.sizeBytes !== null).length;
      const daysInactive = Math.min(...items.map((it) => it.daysInactive));
      const projectActiveAt = items[0].projectActiveAt;
      const allProtected = items.every((it) => it.isProtected);
      groups.push({
        projectName: items[0].projectName,
        projectPath,
        items,
        totalSizeBytes,
        measuredCount,
        daysInactive,
        projectActiveAt,
        allProtected,
      });
    }

    groups.sort((a, b) => {
      if (sortMode === "size") {
        if (b.totalSizeBytes !== a.totalSizeBytes) return b.totalSizeBytes - a.totalSizeBytes;
      } else if (sortMode === "inactive") {
        if (b.daysInactive !== a.daysInactive) return b.daysInactive - a.daysInactive;
      }
      return a.projectName.localeCompare(b.projectName);
    });

    return groups;
  }, [filteredTargets, sortMode]);

  const selectableFiltered = useMemo(
    () => filteredTargets.filter((t) => !t.isProtected),
    [filteredTargets]
  );

  const selectedStats = useMemo(() => {
    if (!data) return { count: 0, bytes: 0, paths: [] as string[] };
    const paths: string[] = [];
    let bytes = 0;
    for (const t of data.targets) {
      if (selectedPaths.has(t.path) && !t.isProtected) {
        paths.push(t.path);
        bytes += t.sizeBytes ?? 0;
      }
    }
    return { count: paths.length, bytes, paths };
  }, [data, selectedPaths]);

  const totalMeasuredBytes = useMemo(() => {
    if (!data) return 0;
    return data.targets.reduce((sum, t) => sum + (t.sizeBytes ?? 0), 0);
  }, [data]);

  const toggleItem = (target: ProjectDepTarget) => {
    if (target.isProtected) return;
    setSelectedPaths((prev) => {
      const next = new Set(prev);
      if (next.has(target.path)) next.delete(target.path);
      else next.add(target.path);
      return next;
    });
  };

  const toggleProjectGroup = (group: ProjectGroup) => {
    const selectable = group.items.filter((it) => !it.isProtected);
    if (selectable.length === 0) return;
    const allSelected = selectable.every((it) => selectedPaths.has(it.path));
    setSelectedPaths((prev) => {
      const next = new Set(prev);
      if (allSelected) {
        for (const it of selectable) next.delete(it.path);
      } else {
        for (const it of selectable) next.add(it.path);
      }
      return next;
    });
  };

  const toggleSelectAllFiltered = () => {
    if (selectableFiltered.length === 0) return;
    const allSelected = selectableFiltered.every((t) => selectedPaths.has(t.path));
    setSelectedPaths((prev) => {
      const next = new Set(prev);
      if (allSelected) {
        for (const t of selectableFiltered) next.delete(t.path);
      } else {
        for (const t of selectableFiltered) next.add(t.path);
      }
      return next;
    });
  };

  const selectByStaleDays = (minDays: number) => {
    if (!data) return;
    const q = search.trim().toLowerCase();
    const matched = data.targets.filter(
      (t) =>
        !t.isProtected &&
        t.daysInactive >= minDays &&
        (kindFilter === "all" || t.kind === kindFilter) &&
        (!q ||
          t.projectName.toLowerCase().includes(q) ||
          t.relativePath.toLowerCase().includes(q) ||
          t.kindLabel.toLowerCase().includes(q))
    );
    setSelectedPaths(new Set(matched.map((t) => t.path)));
    setStalenessFilter(String(minDays) as StalenessFilter);
  };

  const toggleExpand = (projectPath: string) => {
    setExpandedProjects((prev) => {
      const next = new Set(prev);
      if (next.has(projectPath)) next.delete(projectPath);
      else next.add(projectPath);
      return next;
    });
  };

  const confirmAndDelete = async (paths: string[], label: string, bytes: number) => {
    if (paths.length === 0) return;
    const sizeText = bytes > 0 ? formatBytes(bytes) : "待测算";
    const ok = await confirm({
      title: `确认删除 ${paths.length} 个项目依赖目录？`,
      description: `操作范围：${label}\n预计释放空间：${sizeText}\n\n删除后源码与配置文件不受影响，后续需要时可通过包管理器重新安装（pnpm/npm install、uv sync、cargo build）。`,
      confirmLabel: "确认删除",
      tone: "danger",
    });
    if (!ok) return;
    onExecuteDelete(paths, `清理项目依赖 · ${label}`);
  };

  const allFilteredSelected =
    selectableFiltered.length > 0 &&
    selectableFiltered.every((t) => selectedPaths.has(t.path));

  return (
    <div className="flex flex-1 flex-col min-h-0">
      {/* 扫描根目录与搜索/筛选工具栏 */}
      <div className="border-b border-zinc-800/80 px-6 py-3 space-y-2.5 bg-zinc-900/30">
        <form onSubmit={handleApplyRoot} className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5 flex-1 min-w-[200px]">
            <FolderOpenIcon size={15} className="text-zinc-400 shrink-0" />
            <input
              type="text"
              value={rootInput}
              onChange={(e) => setRootInput(e.target.value)}
              placeholder="~/code"
              className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1 font-mono text-xs text-zinc-200 focus:border-emerald-500 focus:outline-none"
            />
          </div>
          <button
            type="submit"
            disabled={loading}
            className="rounded-lg border border-zinc-700 bg-zinc-800 px-2.5 py-1 text-xs text-zinc-200 hover:border-zinc-600 disabled:opacity-50"
          >
            切换扫描目录
          </button>
          <button
            type="button"
            onClick={() => load(scanRoot, true)}
            disabled={loading}
            className="flex items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1 text-xs text-zinc-300 hover:border-zinc-700 hover:text-white disabled:opacity-50"
          >
            <ArrowsClockwiseIcon size={12} weight="bold" />
            {loading ? "扫描中…" : "重新扫描"}
          </button>
        </form>

        {/* 搜索 + 视图/排序 */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[180px]">
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="搜索项目名、路径或依赖类型…"
              className="w-full rounded-lg border border-zinc-800 bg-zinc-900/90 px-3 py-1.5 text-xs text-zinc-200 placeholder-zinc-500 focus:border-emerald-500 focus:outline-none"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch("")}
                aria-label="清除搜索"
                className="absolute right-2.5 top-2 text-zinc-500 hover:text-zinc-300"
              >
                <XIcon size={12} weight="bold" />
              </button>
            )}
          </div>

          <select
            value={sortMode}
            onChange={(e) => setSortMode(e.target.value as SortMode)}
            aria-label="排序方式"
            className="rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 text-xs text-zinc-300 focus:border-emerald-500 focus:outline-none"
          >
            <option value="size">按体积排序</option>
            <option value="inactive">按闲置天数排序</option>
            <option value="name">按名称排序</option>
          </select>

          <div className="flex rounded-lg border border-zinc-800 bg-zinc-900 p-0.5 text-[11px]">
            <button
              type="button"
              onClick={() => setViewMode("grouped")}
              className={`rounded-md px-2 py-1 transition-colors ${
                viewMode === "grouped"
                  ? "bg-zinc-800 text-zinc-100 font-medium"
                  : "text-zinc-400 hover:text-zinc-200"
              }`}
            >
              按项目分组
            </button>
            <button
              type="button"
              onClick={() => setViewMode("flat")}
              className={`rounded-md px-2 py-1 transition-colors ${
                viewMode === "flat"
                  ? "bg-zinc-800 text-zinc-100 font-medium"
                  : "text-zinc-400 hover:text-zinc-200"
              }`}
            >
              平铺明细
            </button>
          </div>
        </div>

        {/* 过滤标签：闲置天数 + 类型 */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <div className="flex flex-wrap items-center gap-1">
            {(
              [
                ["all", "全部时间"],
                ["30", ">30天未动"],
                ["90", ">90天未动"],
                ["180", ">180天未动"],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => setStalenessFilter(val)}
                className={`rounded-md px-2 py-0.5 transition-colors ${
                  stalenessFilter === val
                    ? "bg-amber-500/15 text-amber-300 border border-amber-500/30 font-medium"
                    : "text-zinc-400 hover:bg-zinc-800/80 hover:text-zinc-200"
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-1">
            {(
              [
                ["all", "全部类型"],
                ["node_modules", "node_modules"],
                ["python-venv", ".venv"],
                ["rust-target", "target"],
                ["build-cache", "构建缓存"],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => setKindFilter(val)}
                className={`rounded-md px-2 py-0.5 transition-colors ${
                  kindFilter === val
                    ? "bg-zinc-800 text-zinc-100 border border-zinc-700 font-medium"
                    : "text-zinc-400 hover:bg-zinc-800/80 hover:text-zinc-200"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* 批量操作栏与测算进度 */}
      {data && data.targets.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800/80 px-6 py-2.5 bg-zinc-900/50">
          <div className="flex flex-wrap items-center gap-2.5">
            <label className="flex items-center gap-2 text-xs font-medium text-zinc-300 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={allFilteredSelected}
                onChange={toggleSelectAllFiltered}
                className="accent-emerald-500"
              />
              全选当前 ({selectableFiltered.length})
            </label>

            <button
              type="button"
              onClick={() => selectByStaleDays(30)}
              className="rounded border border-amber-800/50 bg-amber-950/30 px-2 py-0.5 text-[11px] text-amber-300 hover:bg-amber-900/40 transition-colors"
            >
              选中 &gt;30天过时
            </button>
            <button
              type="button"
              onClick={() => selectByStaleDays(90)}
              className="rounded border border-red-800/50 bg-red-950/30 px-2 py-0.5 text-[11px] text-red-300 hover:bg-red-900/40 transition-colors"
            >
              选中 &gt;90天过时
            </button>

            <span className="text-[11px] text-zinc-500">
              总计 {formatBytes(totalMeasuredBytes)}
              {sizeProgress &&
                ` · 测算体积 ${sizeProgress.done}/${sizeProgress.total}…`}
            </span>
          </div>

          <button
            type="button"
            onClick={() =>
              confirmAndDelete(
                selectedStats.paths,
                `已选 ${selectedStats.count} 个目录`,
                selectedStats.bytes
              )
            }
            disabled={selectedStats.count === 0 || loading}
            className="flex items-center gap-1.5 rounded-lg bg-red-600 px-3 py-1.5 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-red-500 disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <TrashIcon size={13} weight="bold" />
            删除已选 ({selectedStats.count} · {formatBytes(selectedStats.bytes)})
          </button>
        </div>
      )}

      {/* 主体列表 */}
      <div className="flex-1 overflow-y-auto px-6 py-4 space-y-2.5">
        {loading && (
          <div className="flex flex-col items-center justify-center py-16 text-zinc-500 space-y-3">
            <div className="h-6 w-6 animate-spin rounded-full border-2 border-zinc-600 border-t-emerald-500" />
            <p className="text-xs">正在扫描 {rootInput} 下的项目依赖目录…</p>
          </div>
        )}

        {!loading && error && (
          <div className="rounded-xl border border-red-900/50 bg-red-950/20 p-4 text-xs text-red-300">
            扫描失败：{error}
          </div>
        )}

        {!loading && !error && data && filteredTargets.length === 0 && (
          <div className="flex flex-col items-center justify-center py-20 text-center text-zinc-400 space-y-2">
            <SparkleIcon size={28} className="text-emerald-400" />
            <p className="text-sm font-medium text-zinc-200">
              {data.targets.length === 0
                ? `${data.displayRoot} 下未发现依赖或构建缓存目录`
                : "当前筛选条件下无匹配项"}
            </p>
            <p className="text-xs text-zinc-500">
              {data.targets.length === 0
                ? "所有项目依赖目录都很干净"
                : "尝试放宽天数阈值或清空搜索关键字"}
            </p>
          </div>
        )}

        {/* 按项目分组视图 */}
        {!loading &&
          !error &&
          viewMode === "grouped" &&
          groupedProjects.map((group) => {
            const selectable = group.items.filter((it) => !it.isProtected);
            const selectedCount = selectable.filter((it) =>
              selectedPaths.has(it.path)
            ).length;
            const isAllSelected =
              selectable.length > 0 && selectedCount === selectable.length;
            const isPartial =
              selectedCount > 0 && selectedCount < selectable.length;
            const isExpanded = expandedProjects.has(group.projectPath);
            const staleBadge = formatInactiveBadge(group.daysInactive);
            const distinctKinds = Array.from(
              new Map(group.items.map((it) => [it.kind, it.kindLabel])).entries()
            );

            return (
              <div
                key={group.projectPath}
                className={`rounded-xl border transition-all ${
                  isAllSelected || isPartial
                    ? "border-red-500/40 bg-zinc-900/80"
                    : "border-zinc-800/80 bg-zinc-900/40 hover:border-zinc-700"
                }`}
              >
                <div
                  onClick={() =>
                    group.items.length > 1
                      ? toggleExpand(group.projectPath)
                      : toggleProjectGroup(group)
                  }
                  className="flex items-start justify-between gap-3 p-3.5 cursor-pointer select-none"
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <input
                      type="checkbox"
                      checked={isAllSelected}
                      ref={(el) => {
                        if (el) el.indeterminate = isPartial;
                      }}
                      disabled={group.allProtected}
                      onChange={() => toggleProjectGroup(group)}
                      onClick={(e) => e.stopPropagation()}
                      className="mt-1 accent-red-500 disabled:opacity-40"
                    />

                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-semibold text-sm text-zinc-100">
                          {group.projectName}
                        </span>
                        {group.items.length > 1 && (
                          <span className="rounded bg-zinc-800 border border-zinc-700 px-1.5 py-0.2 text-[10px] text-zinc-300">
                            {group.items.length} 个目录
                          </span>
                        )}
                        {distinctKinds.map(([kind, label]) => (
                          <span
                            key={kind}
                            className={`rounded border px-1.5 py-0.2 text-[10px] ${KIND_BADGE_STYLE[kind]}`}
                          >
                            {label}
                          </span>
                        ))}
                        <span
                          className={`rounded border px-1.5 py-0.2 text-[10px] ${staleBadge.className}`}
                        >
                          {staleBadge.text}
                        </span>
                        {group.allProtected && (
                          <span className="flex items-center gap-1 rounded border border-emerald-500/30 bg-emerald-500/10 px-1.5 py-0.2 text-[10px] text-emerald-300">
                            <ShieldCheckIcon size={11} /> DevDash 自身 · 受保护
                          </span>
                        )}
                      </div>

                      {group.items.length === 1 ? (
                        <div className="flex items-center gap-2 text-xs font-mono text-zinc-500">
                          <span
                            onClick={(e) => {
                              e.stopPropagation();
                              onCopy(group.items[0].path);
                            }}
                            title="点击复制完整路径"
                            className="truncate max-w-md hover:text-zinc-300 underline decoration-zinc-700 cursor-pointer"
                          >
                            {group.items[0].displayPath}
                          </span>
                          {copied === group.items[0].path && (
                            <span className="text-emerald-400 text-[10px]">已复制</span>
                          )}
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleExpand(group.projectPath);
                          }}
                          className="flex items-center gap-1 text-[11px] text-zinc-400 hover:text-zinc-200"
                        >
                          {isExpanded ? (
                            <CaretDownIcon size={11} weight="bold" />
                          ) : (
                            <CaretRightIcon size={11} weight="bold" />
                          )}
                          {isExpanded ? "收起子目录" : `查看全部 ${group.items.length} 个子目录`}
                          {selectedCount > 0 && ` (已选 ${selectedCount})`}
                        </button>
                      )}
                    </div>
                  </div>

                  {/* 右侧体积与单独删除 */}
                  <div
                    className="flex items-center gap-2 shrink-0"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <span className="rounded-lg bg-zinc-800/90 border border-zinc-700/60 px-2.5 py-1 font-mono text-xs font-bold text-emerald-400 tabular-nums">
                      {group.measuredCount === 0
                        ? "测算中…"
                        : formatBytes(group.totalSizeBytes)}
                    </span>

                    {!group.allProtected && (
                      <button
                        type="button"
                        onClick={() =>
                          confirmAndDelete(
                            selectable.map((it) => it.path),
                            group.projectName,
                            group.totalSizeBytes
                          )
                        }
                        className="rounded border border-red-900/50 bg-red-950/30 px-2.5 py-1 text-xs font-medium text-red-400 transition-colors hover:bg-red-900/50 hover:text-red-200 hover:border-red-700"
                      >
                        清理
                      </button>
                    )}
                  </div>
                </div>

                {/* 展开后的子目录明细 */}
                {group.items.length > 1 && isExpanded && (
                  <div className="border-t border-zinc-800/70 bg-zinc-950/40 px-4 py-2 space-y-1.5">
                    {group.items.map((item) => {
                      const checked = selectedPaths.has(item.path);
                      return (
                        <div
                          key={item.id}
                          onClick={() => toggleItem(item)}
                          className="flex items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-xs hover:bg-zinc-900/70 cursor-pointer"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <input
                              type="checkbox"
                              checked={checked}
                              disabled={item.isProtected}
                              onChange={() => toggleItem(item)}
                              onClick={(e) => e.stopPropagation()}
                              className="accent-red-500 disabled:opacity-40"
                            />
                            <span
                              className={`shrink-0 rounded border px-1.5 py-0.2 text-[10px] ${KIND_BADGE_STYLE[item.kind]}`}
                            >
                              {item.name}
                            </span>
                            <span
                              onClick={(e) => {
                                e.stopPropagation();
                                onCopy(item.path);
                              }}
                              title="点击复制完整路径"
                              className="truncate font-mono text-[11px] text-zinc-400 hover:text-zinc-200"
                            >
                              {item.relativePath}
                            </span>
                          </div>
                          <div
                            className="flex items-center gap-2 shrink-0"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <span className="font-mono text-[11px] text-zinc-300 tabular-nums">
                              {item.humanSize ?? "…"}
                            </span>
                            {!item.isProtected && (
                              <button
                                type="button"
                                onClick={() =>
                                  confirmAndDelete(
                                    [item.path],
                                    item.relativePath,
                                    item.sizeBytes ?? 0
                                  )
                                }
                                className="rounded border border-zinc-800 px-1.5 py-0.5 text-[11px] text-red-400 hover:border-red-800 hover:bg-red-950/40"
                              >
                                删除
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}

        {/* 平铺明细视图 */}
        {!loading &&
          !error &&
          viewMode === "flat" &&
          filteredTargets.map((item) => {
            const checked = selectedPaths.has(item.path);
            const staleBadge = formatInactiveBadge(item.daysInactive);
            return (
              <div
                key={item.id}
                onClick={() => toggleItem(item)}
                className={`flex items-center justify-between gap-3 rounded-xl border p-3.5 transition-all cursor-pointer select-none ${
                  checked
                    ? "border-red-500/40 bg-zinc-900/80"
                    : "border-zinc-800/80 bg-zinc-900/40 hover:border-zinc-700"
                }`}
              >
                <div className="flex items-start gap-3 min-w-0">
                  <input
                    type="checkbox"
                    checked={checked}
                    disabled={item.isProtected}
                    onChange={() => toggleItem(item)}
                    onClick={(e) => e.stopPropagation()}
                    className="mt-1 accent-red-500 disabled:opacity-40"
                  />
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-semibold text-sm text-zinc-100">
                        {item.projectName}
                      </span>
                      <span
                        className={`rounded border px-1.5 py-0.2 text-[10px] ${KIND_BADGE_STYLE[item.kind]}`}
                      >
                        {item.kindLabel}
                      </span>
                      <span
                        className={`rounded border px-1.5 py-0.2 text-[10px] ${staleBadge.className}`}
                      >
                        {staleBadge.text}
                      </span>
                      {item.isProtected && (
                        <span className="flex items-center gap-1 rounded border border-emerald-500/30 bg-emerald-500/10 px-1.5 py-0.2 text-[10px] text-emerald-300">
                          <ShieldCheckIcon size={11} /> 受保护
                        </span>
                      )}
                    </div>
                    <p
                      onClick={(e) => {
                        e.stopPropagation();
                        onCopy(item.path);
                      }}
                      title="点击复制完整路径"
                      className="truncate font-mono text-xs text-zinc-500 hover:text-zinc-300"
                    >
                      {item.displayPath}
                    </p>
                  </div>
                </div>

                <div
                  className="flex items-center gap-2 shrink-0"
                  onClick={(e) => e.stopPropagation()}
                >
                  <span className="rounded-lg bg-zinc-800/90 border border-zinc-700/60 px-2.5 py-1 font-mono text-xs font-bold text-emerald-400 tabular-nums">
                    {item.humanSize ?? "测算中…"}
                  </span>
                  {!item.isProtected && (
                    <button
                      type="button"
                      onClick={() =>
                        confirmAndDelete(
                          [item.path],
                          item.relativePath,
                          item.sizeBytes ?? 0
                        )
                      }
                      className="rounded border border-red-900/50 bg-red-950/30 px-2.5 py-1 text-xs font-medium text-red-400 hover:bg-red-900/50 hover:text-red-200"
                    >
                      删除
                    </button>
                  )}
                </div>
              </div>
            );
          })}
      </div>
    </div>
  );
}
