"use client";

import { useCallback, useEffect, useState } from "react";
import {
  ArrowsClockwiseIcon,
  SignOutIcon,
  DeviceMobileIcon,
  MagnifyingGlassIcon,
} from "@phosphor-icons/react";
import { LoginView } from "@/components/remote/login-view";
import { ServiceRow, type OverviewService } from "@/components/remote/service-row";
import { AppRow, type AppItem } from "@/components/remote/app-row";
import { useConfirm } from "@/components/ui/confirm-dialog";

/** 收藏应用在 localStorage 的键 */
const FAVORITES_KEY = "devdash.remote.favorites";
const AUTO_REFRESH_MS = 15_000;

interface AppsPayload {
  apps: AppItem[];
  checkedApps: AppItem[];
  running: Record<string, boolean>;
}

/**
 * /remote 页主逻辑：配对引导 + 服务启停 + macOS 应用控制。
 * 所有操作走既有白名单动作接口 POST /api/action，dangerous 动作强制二次确认。
 */
export function RemoteClient() {
  const confirm = useConfirm();
  const [boot, setBoot] = useState<"loading" | "login" | "ready">("loading");
  const [reason, setReason] = useState<string | null>(null);
  const [hostName, setHostName] = useState("");
  const [overview, setOverview] = useState<OverviewService[]>([]);
  const [overviewError, setOverviewError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null); // "svc:<id>" | "app:<name>"
  const [toast, setToast] = useState<{ msg: string; type: "ok" | "err" } | null>(null);

  // 应用区状态
  const [query, setQuery] = useState("");
  const [debouncedQ, setDebouncedQ] = useState("");
  const [apps, setApps] = useState<AppItem[]>([]);
  const [checkedApps, setCheckedApps] = useState<AppItem[]>([]);
  const [running, setRunning] = useState<Record<string, boolean>>({});
  const [favorites, setFavorites] = useState<string[]>([]);

  const showToast = useCallback((msg: string, type: "ok" | "err") => {
    setToast({ msg, type });
    setTimeout(() => setToast(null), 3500);
  }, []);

  /** 统一 API 出口：会话失效（令牌被重置）时回到登录页 */
  const api = useCallback(
    async (url: string, init?: RequestInit): Promise<Response | null> => {
      try {
        const res = await fetch(url, init);
        if (res.status === 401) {
          setBoot("login");
          setReason("会话已失效（令牌可能被重置），请重新配对");
          return null;
        }
        return res;
      } catch (e) {
        showToast(`网络错误：${String(e)}`, "err");
        return null;
      }
    },
    [showToast]
  );

  const loadOverview = useCallback(
    async (force = false) => {
      const res = await api(`/api/remote/overview${force ? "?force=1" : ""}`);
      if (!res || !res.ok) {
        setOverviewError(res ? `加载失败：HTTP ${res.status}` : "网络错误");
        return;
      }
      const j = await res.json();
      setOverview(j.services ?? []);
      setHostName(j.hostName ?? "");
      setOverviewError(null);
    },
    [api]
  );

  const loadApps = useCallback(async () => {
    const check = favorites.slice(0, 30).join(",");
    const res = await api(
      `/api/apps?q=${encodeURIComponent(debouncedQ)}${check ? `&check=${encodeURIComponent(check)}` : ""}`
    );
    if (!res || !res.ok) return;
    const j: AppsPayload = await res.json();
    setApps(j.apps ?? []);
    setCheckedApps(j.checkedApps ?? []);
    setRunning(j.running ?? {});
  }, [api, debouncedQ, favorites]);

  /** 配对：换会话 Cookie */
  const pair = useCallback(
    async (token: string): Promise<string | null> => {
      try {
        const res = await fetch("/api/auth/pair", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ token: token.replace(/-/g, "") }),
        });
        const j = await res.json();
        if (!res.ok) return j.error ?? `配对失败（HTTP ${res.status}）`;
        setBoot("ready");
        return null;
      } catch (e) {
        return `网络错误：${String(e)}`;
      }
    },
    []
  );

  // 启动：读取 ?reason / #t= 自动配对 / 会话状态探测
  useEffect(() => {
    let cancelled = false;
    (async () => {
      // 二维码携带的令牌：#t=xxx
      const m = window.location.hash.match(/^#t=(.+)$/);
      let autoToken: string | null = null;
      if (m) {
        autoToken = m[1];
        history.replaceState(null, "", window.location.pathname + window.location.search);
      }
      const reasonParam = new URLSearchParams(window.location.search).get("reason");

      try {
        const res = await fetch("/api/auth/status");
        const j: { enabled: boolean; authenticated: boolean; hostName: string } =
          await res.json();
        if (cancelled) return;
        setHostName(j.hostName ?? "");
        if (!j.enabled) {
          setReason(
            reasonParam ?? "远程访问未启用：请先在本机 DevDash「远程控制」中生成配对令牌"
          );
          setBoot("login");
          return;
        }
        if (j.authenticated) {
          setBoot("ready");
          return;
        }
        if (autoToken) {
          const err = await pair(autoToken);
          if (cancelled) return;
          if (err) {
            setReason(err);
            setBoot("login");
          }
          return;
        }
        setReason(reasonParam);
        setBoot("login");
      } catch {
        if (!cancelled) {
          setReason("无法连接服务，请确认本机 DevDash 正在运行");
          setBoot("login");
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [pair]);

  // 会话就绪后加载服务总览
  useEffect(() => {
    if (boot !== "ready") return;
    const t = setTimeout(() => loadOverview(true), 0);
    return () => clearTimeout(t);
  }, [boot, loadOverview]);

  // 应用数据：就绪 / 搜索词 / 收藏变化时重拉（loadApps 身份随依赖变化）
  useEffect(() => {
    if (boot !== "ready") return;
    const t = setTimeout(() => loadApps(), 0);
    return () => clearTimeout(t);
  }, [boot, loadApps]);

  // 搜索防抖
  useEffect(() => {
    const t = setTimeout(() => setDebouncedQ(query.trim()), 300);
    return () => clearTimeout(t);
  }, [query]);

  // 收藏持久化（localStorage，手机本地）
  useEffect(() => {
    // setTimeout 避免在 effect 体内同步 setState
    const t = setTimeout(() => {
      try {
        const saved = JSON.parse(localStorage.getItem(FAVORITES_KEY) ?? "[]");
        if (Array.isArray(saved)) setFavorites(saved.filter((s) => typeof s === "string"));
      } catch {
        /* 忽略损坏数据 */
      }
    }, 0);
    return () => clearTimeout(t);
  }, []);

  const toggleFavorite = useCallback(
    (name: string) => {
      setFavorites((prev) => {
        const next = prev.includes(name) ? prev.filter((n) => n !== name) : [...prev, name];
        try {
          localStorage.setItem(FAVORITES_KEY, JSON.stringify(next));
        } catch {
          /* 隐私模式等场景忽略 */
        }
        return next;
      });
    },
    []
  );

  // 收藏或搜索词变化 → 重新拉应用数据
  useEffect(() => {
    if (boot !== "ready") return;
    const t = setTimeout(() => loadApps(), 0);
    return () => clearTimeout(t);
  }, [favorites, boot, loadApps]);

  // 15s 自动刷新（页面不可见时跳过，回前台立即刷一次）
  useEffect(() => {
    if (boot !== "ready") return;
    const tick = () => {
      if (document.visibilityState === "visible") {
        loadOverview(false);
        loadApps();
      }
    };
    const id = setInterval(tick, AUTO_REFRESH_MS);
    const onVis = () => {
      if (document.visibilityState === "visible") tick();
    };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [boot, loadOverview, loadApps]);

  /** 执行白名单动作（服务启停 / 应用控制） */
  const runAction = useCallback(
    async (
      key: string,
      actionId: string,
      params: Record<string, string> | undefined,
      label: string
    ) => {
      setBusy(key);
      try {
        const res = await api("/api/action", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id: actionId, params }),
        });
        if (!res) return false;
        const j = await res.json();
        showToast(
          j.ok ? `${label}成功（${j.durationMs}ms）` : `${label}失败：${j.error ?? "未知错误"}`,
          j.ok ? "ok" : "err"
        );
        return !!j.ok;
      } finally {
        setBusy(null);
      }
    },
    [api, showToast]
  );

  const onToggleService = useCallback(
    async (svc: OverviewService) => {
      const target = svc.status === "running" ? svc.stop : svc.start;
      const label = svc.status === "running" ? `停止 ${svc.name}` : `启动 ${svc.name}`;
      await runAction(`svc:${svc.toolId}`, target.actionId, target.params, label);
      loadOverview(true);
    },
    [runAction, loadOverview]
  );

  const onAppAction = useCallback(
    async (name: string, kind: "launch" | "quit" | "force-quit") => {
      if (kind === "force-quit") {
        const ok = await confirm({
          title: `⚠️ 强制退出「${name}」？`,
          description: "应用将被立即终止，未保存的数据会丢失。",
          confirmLabel: "强制退出",
          tone: "danger",
        });
        if (!ok) return;
      }
      const label =
        kind === "launch" ? `启动 ${name}` : kind === "quit" ? `退出 ${name}` : `强制退出 ${name}`;
      await runAction(`app:${name}`, `app.${kind}`, { name }, label);
      // 给 open/osascript 一点生效时间再查状态
      setTimeout(() => loadApps(), 1500);
    },
    [confirm, runAction, loadApps]
  );

  const logout = useCallback(async () => {
    await fetch("/api/auth/logout", { method: "POST" }).catch(() => {});
    setBoot("login");
    setReason("已退出登录");
  }, []);

  // ---------- 渲染 ----------
  if (boot === "loading") {
    return (
      <div className="flex min-h-dvh items-center justify-center">
        <div className="flex items-center gap-3 text-zinc-500">
          <DeviceMobileIcon size={22} className="animate-pulse" /> 连接本机 DevDash…
        </div>
      </div>
    );
  }

  if (boot === "login") {
    return <LoginView reason={reason} onPair={pair} />;
  }

  const favoriteSet = new Set(favorites);
  const favoriteApps = favorites
    .map((name) => checkedApps.find((a) => a.name === name))
    .filter((a): a is AppItem => !!a);

  return (
    <main className="mx-auto max-w-md px-4 pb-16 pt-6">
      {/* 头部 */}
      <header className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="flex items-center gap-2 text-lg font-bold">
            <DeviceMobileIcon size={20} className="text-emerald-400" />
            远程控制
          </h1>
          <p className="mt-0.5 truncate text-xs text-zinc-500">目标主机：{hostName || "…"}</p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <button
            onClick={() => {
              loadOverview(true);
              loadApps();
            }}
            aria-label="刷新"
            className="flex h-11 w-11 items-center justify-center rounded-lg border border-zinc-700 bg-zinc-900 text-zinc-300 transition-colors hover:border-zinc-500"
          >
            <ArrowsClockwiseIcon size={17} />
          </button>
          <button
            onClick={logout}
            aria-label="退出登录"
            className="flex h-11 w-11 items-center justify-center rounded-lg border border-zinc-700 bg-zinc-900 text-zinc-400 transition-colors hover:border-zinc-500 hover:text-zinc-200"
          >
            <SignOutIcon size={17} />
          </button>
        </div>
      </header>

      {/* 服务区 */}
      <section className="mt-6">
        <h2 className="mb-2.5 text-sm font-semibold text-zinc-400">服务</h2>
        {overviewError && (
          <p className="rounded-lg border border-red-500/40 bg-red-950/30 p-3 text-sm text-red-400">
            {overviewError}
          </p>
        )}
        {!overviewError && overview.length === 0 && (
          <p className="rounded-xl border border-zinc-800 bg-zinc-900/40 p-4 text-sm text-zinc-500">
            本机没有已安装的可管理服务
          </p>
        )}
        <div className="space-y-2.5">
          {overview.map((svc) => (
            <ServiceRow
              key={svc.toolId}
              service={svc}
              busy={busy === `svc:${svc.toolId}`}
              onToggle={onToggleService}
            />
          ))}
        </div>
      </section>

      {/* 应用区 */}
      <section className="mt-8">
        <h2 className="mb-2.5 text-sm font-semibold text-zinc-400">应用程序</h2>
        <div className="relative mb-3">
          <MagnifyingGlassIcon
            size={16}
            className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-zinc-500"
          />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜索应用名称…"
            autoCapitalize="none"
            autoCorrect="off"
            className="min-h-12 w-full rounded-xl border border-zinc-700 bg-zinc-900 pl-10 pr-4 text-[15px] text-zinc-100 placeholder:text-zinc-600 focus:border-emerald-500 focus:outline-none"
          />
        </div>

        {favoriteApps.length > 0 && !debouncedQ && (
          <div className="mb-2.5 space-y-2.5">
            {favoriteApps.map((app) => (
              <AppRow
                key={`fav-${app.name}`}
                app={app}
                running={!!running[app.name]}
                favorite
                busy={busy === `app:${app.name}`}
                onToggleFavorite={toggleFavorite}
                onLaunch={(n) => onAppAction(n, "launch")}
                onQuit={(n) => onAppAction(n, "quit")}
                onForceQuit={(n) => onAppAction(n, "force-quit")}
              />
            ))}
          </div>
        )}

        <div className="space-y-2.5">
          {apps.length === 0 && (
            <p className="rounded-xl border border-zinc-800 bg-zinc-900/40 p-4 text-sm text-zinc-500">
              {debouncedQ ? `没有匹配「${debouncedQ}」的应用` : "正在加载应用列表…"}
            </p>
          )}
          {apps.map((app) => (
            <AppRow
              key={app.name}
              app={app}
              running={!!running[app.name]}
              favorite={favoriteSet.has(app.name)}
              busy={busy === `app:${app.name}`}
              onToggleFavorite={toggleFavorite}
              onLaunch={(n) => onAppAction(n, "launch")}
              onQuit={(n) => onAppAction(n, "quit")}
              onForceQuit={(n) => onAppAction(n, "force-quit")}
            />
          ))}
        </div>
        {apps.length > 0 && (
          <p className="mt-3 text-center text-xs text-zinc-600">
            ⭐ 收藏常用应用，下次打开直接置顶
          </p>
        )}
      </section>

      {/* Toast */}
      {toast && (
        <div
          className={`fixed bottom-8 left-1/2 z-50 max-w-[90vw] -translate-x-1/2 rounded-lg border px-4 py-2.5 text-sm shadow-lg ${
            toast.type === "ok"
              ? "border-emerald-500/40 bg-emerald-950 text-emerald-300"
              : "border-red-500/40 bg-red-950 text-red-300"
          }`}
        >
          {toast.msg}
        </div>
      )}
    </main>
  );
}
