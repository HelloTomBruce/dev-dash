"use client";

import { useState } from "react";
import { DeviceMobileIcon, LockKeyIcon } from "@phosphor-icons/react";

interface LoginViewProps {
  /** 配对失败/被代理拦截时的提示（如“未配对”“远程访问未启用”） */
  reason?: string | null;
  onPair: (token: string) => Promise<string | null>; // 返回错误信息，成功返回 null
}

/**
 * /remote 登录视图：输入桌面端 DevDash 生成的配对令牌。
 * 也支持桌面端二维码携带的 #t=<token> 自动配对（remote-client 处理）。
 */
export function LoginView({ reason, onPair }: LoginViewProps) {
  const [token, setToken] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    const trimmed = token.trim();
    if (!trimmed || busy) return;
    setBusy(true);
    setError(null);
    const err = await onPair(trimmed);
    setBusy(false);
    if (err) setError(err);
  };

  return (
    <div className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-6 py-10">
      <div className="mb-8 text-center">
        <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl border border-zinc-700 bg-zinc-900">
          <DeviceMobileIcon size={26} className="text-emerald-400" />
        </div>
        <h1 className="text-xl font-bold">DevDash 远程控制</h1>
        <p className="mt-2 text-sm text-zinc-500">
          输入本机 DevDash「远程控制」面板中显示的配对令牌
        </p>
      </div>

      {(reason || error) && (
        <div className="mb-4 rounded-lg border border-amber-500/40 bg-amber-950/30 p-3 text-sm text-amber-400">
          {error ?? reason}
        </div>
      )}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <input
          value={token}
          onChange={(e) => setToken(e.target.value)}
          placeholder="xxxxxxxx-xxxxxxxx-xxxxxxxx-xxxxxxxx"
          autoCapitalize="none"
          autoCorrect="off"
          autoComplete="off"
          spellCheck={false}
          inputMode="text"
          className="w-full rounded-xl border border-zinc-700 bg-zinc-900 px-4 py-3.5 text-center font-mono text-base tracking-wide text-zinc-100 placeholder:text-zinc-600 focus:border-emerald-500 focus:outline-none"
        />
        <button
          type="submit"
          disabled={busy || !token.trim()}
          className="mt-4 flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 text-base font-semibold text-white transition-colors hover:bg-emerald-500 disabled:opacity-50"
        >
          <LockKeyIcon size={18} weight="fill" />
          {busy ? "配对中…" : "配对"}
        </button>
      </form>

      <p className="mt-6 text-center text-xs leading-5 text-zinc-600">
        令牌在本机 DevDash 首页 →「远程控制」中查看。
        配对一次后本设备将保持登录（90 天）。
      </p>
    </div>
  );
}
