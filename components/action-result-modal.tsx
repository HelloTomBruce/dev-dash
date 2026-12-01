"use client";

import { useEffect, useRef, useState } from "react";
import { XIcon } from "@phosphor-icons/react";
import type { ActionResult } from "@/lib/actions/types";
import type { TaskResult } from "@/lib/tasks/types";
import { useModalA11y } from "@/components/ui/use-focus-trap";

export interface ResultModalState {
  title: string;
  loading: boolean;
  result: (ActionResult & { label?: string }) | null;
  /** 异步任务的 taskId（存在时轮询状态） */
  taskId?: string;
}

export function ActionResultModal({
  state,
  onClose,
  onTaskFinish,
}: {
  state: ResultModalState;
  onClose: () => void;
  onTaskFinish?: (task: TaskResult) => void;
}) {
  const [task, setTask] = useState<TaskResult | null>(null);
  const [taskLoading, setTaskLoading] = useState(false);
  const onTaskFinishRef = useRef(onTaskFinish);
  useEffect(() => {
    onTaskFinishRef.current = onTaskFinish;
  }, [onTaskFinish]);

  // 轮询异步任务状态
  useEffect(() => {
    if (!state.taskId) return;
    let cancelled = false;
    const poll = async () => {
      setTaskLoading(true);
      try {
        while (!cancelled) {
          const res = await fetch(`/api/tasks?taskId=${state.taskId}`);
          if (!res.ok) {
            if (!cancelled) setTaskLoading(false);
            return;
          }
          const t: TaskResult = await res.json();
          if (cancelled) return;
          setTask(t);
          if (t.status === "done" || t.status === "failed") {
            setTaskLoading(false);
            onTaskFinishRef.current?.(t);
            return;
          }
          await new Promise((r) => setTimeout(r, 1500));
        }
      } catch {
        if (!cancelled) setTaskLoading(false);
      }
    };
    const id = setTimeout(poll, 0);
    return () => {
      cancelled = true;
      clearTimeout(id);
    };
  }, [state.taskId]);

  // 焦点陷阱 + Escape 关闭
  const isLoading = state.loading || taskLoading;

  const panelRef = useRef<HTMLDivElement>(null);
  useModalA11y(panelRef, {
    onEscape: () => {
      if (!isLoading) onClose();
    },
  });

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-6">
      <button
        aria-label="关闭"
        onClick={() => !isLoading && onClose()}
        className="absolute inset-0 bg-black/60 backdrop-blur-sm"
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="action-result-title"
        tabIndex={-1}
        className="relative flex max-h-[80vh] w-full max-w-2xl flex-col rounded-xl border border-zinc-800 bg-zinc-950 shadow-2xl outline-none"
      >
        {/* 头部 */}
        <div className="flex items-center justify-between border-b border-zinc-800 px-5 py-3.5">
          <h2 id="action-result-title" className="text-sm font-semibold">
            {state.title}
          </h2>
          <div className="flex items-center gap-2.5">
            {task && (task.status === "done" || task.status === "failed") && (
              <span
                className={`rounded-md border px-2 py-0.5 text-[11px] font-medium ${
                  task.status === "done"
                    ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-400"
                    : "border-red-500/30 bg-red-500/10 text-red-400"
                }`}
              >
                {task.status === "done" ? "完成" : "失败"} · {task.durationMs}ms
              </span>
            )}
            {taskLoading && (
              <span className="text-[11px] text-zinc-500">执行中…</span>
            )}
            <button
              onClick={onClose}
              disabled={isLoading}
              aria-label="关闭"
              className="rounded-lg px-2 py-1 text-sm text-zinc-500 hover:bg-zinc-800 hover:text-zinc-200 disabled:opacity-40"
            >
              <XIcon size={14} weight="bold" />
            </button>
          </div>
        </div>

        {/* 内容 */}
        <div className="flex-1 overflow-y-auto px-5 py-4">
          {isLoading && (
            <div className="flex items-center gap-3 py-8 text-sm text-zinc-400">
              <span className="size-4 animate-spin rounded-full border-2 border-zinc-600 border-t-emerald-400" />
              {taskLoading ? "异步任务执行中，请稍候…" : "执行中，耗时操作（如升级）可能需要几分钟…"}
            </div>
          )}
          {task && task.status === "failed" && (
            <div className="space-y-3">
              <div className="rounded-lg border border-red-500/30 bg-red-950/20 px-4 py-3 text-xs text-red-400">
                任务失败：{task.error ?? "未知错误"}
              </div>
              {task.output && (
                <pre className="max-h-80 overflow-auto whitespace-pre-wrap rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 font-mono text-[11px] leading-relaxed text-zinc-300">
                  {task.output}
                </pre>
              )}
            </div>
          )}
          {task && task.status === "done" && (
            <>
              {task.output && (
                <pre className="max-h-80 overflow-auto whitespace-pre-wrap rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 font-mono text-[11px] leading-relaxed text-zinc-300">
                  {task.output}
                </pre>
              )}
              {!task.output && (
                <p className="text-xs text-zinc-500">（任务执行成功）</p>
              )}
            </>
          )}
          {state.result && !state.taskId && (
            <div className="space-y-3">
              {!state.result.ok && state.result.error && (
                <div className="rounded-lg border border-red-500/30 bg-red-950/20 px-4 py-3 text-xs text-red-400">
                  执行失败：{state.result.error}
                </div>
              )}
              {state.result.command && (
                <div>
                  <p className="mb-1 text-[11px] font-medium text-zinc-500">执行的命令</p>
                  <code className="block rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 font-mono text-xs text-zinc-300">
                    $ {state.result.command}
                  </code>
                </div>
              )}
              {state.result.output && (
                <div>
                  <p className="mb-1 text-[11px] font-medium text-zinc-500">输出</p>
                  <pre className="max-h-80 overflow-auto whitespace-pre-wrap rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 font-mono text-[11px] leading-relaxed text-zinc-300">
                    {state.result.output}
                  </pre>
                </div>
              )}
              {!state.result.output && state.result.ok && (
                <p className="text-xs text-zinc-500">（无输出，命令执行成功）</p>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
