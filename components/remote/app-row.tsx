"use client";

import { PlayIcon, StopIcon, StarIcon, LightningIcon } from "@phosphor-icons/react";

export interface AppItem {
  name: string;
  path: string;
}

interface AppRowProps {
  app: AppItem;
  running: boolean;
  favorite: boolean;
  busy: boolean;
  onToggleFavorite: (name: string) => void;
  onLaunch: (name: string) => void;
  onQuit: (name: string) => void;
  onForceQuit: (name: string) => void;
}

/** 应用行：收藏星标 + 运行状态 + 启动/退出 + 强制退出（dangerous，上层弹确认） */
export function AppRow({
  app,
  running,
  favorite,
  busy,
  onToggleFavorite,
  onLaunch,
  onQuit,
  onForceQuit,
}: AppRowProps) {
  return (
    <div className="flex items-center gap-3 rounded-xl border border-zinc-800 bg-zinc-900/60 p-3.5">
      <button
        onClick={() => onToggleFavorite(app.name)}
        aria-label={favorite ? "取消收藏" : "收藏"}
        className="flex h-11 w-8 shrink-0 items-center justify-center"
      >
        <StarIcon
          size={20}
          weight={favorite ? "fill" : "regular"}
          className={favorite ? "text-amber-400" : "text-zinc-600"}
        />
      </button>
      <div className="min-w-0 flex-1">
        <p className="truncate text-[15px] font-medium text-zinc-100">{app.name}</p>
        <p className={`mt-0.5 text-xs ${running ? "text-emerald-500" : "text-zinc-600"}`}>
          {running ? "运行中" : "未运行"}
        </p>
      </div>
      {running && (
        <button
          onClick={() => onForceQuit(app.name)}
          disabled={busy}
          aria-label="强制退出"
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-zinc-500 transition-colors hover:bg-red-500/10 hover:text-red-400 disabled:opacity-50"
        >
          <LightningIcon size={17} />
        </button>
      )}
      <button
        onClick={() => (running ? onQuit(app.name) : onLaunch(app.name))}
        disabled={busy}
        className={`flex min-h-11 min-w-20 shrink-0 items-center justify-center gap-1.5 rounded-lg px-4 text-sm font-semibold transition-colors disabled:opacity-50 ${
          running
            ? "bg-red-500/15 text-red-400 hover:bg-red-500/25"
            : "bg-emerald-500/15 text-emerald-400 hover:bg-emerald-500/25"
        }`}
      >
        {running ? (
          <>
            <StopIcon size={15} weight="fill" /> 退出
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
