"use client";

import { PlayIcon, StopIcon } from "@phosphor-icons/react";

export interface OverviewService {
  toolId: string;
  name: string;
  status: "running" | "stopped";
  detail: string | null;
  start: { actionId: string; params?: Record<string, string> };
  stop: { actionId: string; params?: Record<string, string> };
}

interface ServiceRowProps {
  service: OverviewService;
  busy: boolean;
  onToggle: (service: OverviewService) => void;
}

/** 服务行：运行状态 + 大号启停按钮（≥44px 触控目标） */
export function ServiceRow({ service, busy, onToggle }: ServiceRowProps) {
  const running = service.status === "running";
  return (
    <div className="flex items-center gap-3 rounded-xl border border-zinc-800 bg-zinc-900/60 p-3.5">
      <span
        className={`h-2.5 w-2.5 shrink-0 rounded-full ${
          running ? "bg-emerald-400" : "bg-zinc-600"
        }`}
        aria-label={running ? "运行中" : "已停止"}
      />
      <div className="min-w-0 flex-1">
        <p className="truncate text-[15px] font-medium text-zinc-100">{service.name}</p>
        <p className="mt-0.5 text-xs text-zinc-500">
          {running ? "运行中" : "已停止"}
          {service.detail ? ` · ${service.detail}` : ""}
        </p>
      </div>
      <button
        onClick={() => onToggle(service)}
        disabled={busy}
        className={`flex min-h-11 min-w-24 shrink-0 items-center justify-center gap-1.5 rounded-lg px-4 text-sm font-semibold transition-colors disabled:opacity-50 ${
          running
            ? "bg-red-500/15 text-red-400 hover:bg-red-500/25"
            : "bg-emerald-500/15 text-emerald-400 hover:bg-emerald-500/25"
        }`}
      >
        {busy ? (
          "执行中…"
        ) : running ? (
          <>
            <StopIcon size={15} weight="fill" /> 停止
          </>
        ) : (
          <>
            <PlayIcon size={15} weight="fill" /> 启动
          </>
        )}
      </button>
    </div>
  );
}
