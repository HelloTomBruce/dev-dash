"use client";

import { useParams } from "next/navigation";
import Link from "next/link";
import { ArrowLeftIcon } from "@phosphor-icons/react";
import { NDetailPanel } from "@/components/panels/n-panel";
import { PsqlDetailPanel } from "@/components/panels/psql-panel";
import { RedisDetailPanel } from "@/components/panels/redis-panel";
import { BrewDetailPanel } from "@/components/panels/brew-panel";
import { NpmDetailPanel } from "@/components/panels/npm-panel";
import { UvDetailPanel } from "@/components/panels/uv-panel";
import { PnpmDetailPanel } from "@/components/panels/pnpm-panel";
import { ContainerDetailPanel } from "@/components/panels/container-panel";
import { GhPanel } from "@/components/panels/gh/gh-panel";
import { NginxDetailPanel } from "@/components/panels/nginx-panel";
import { GitPanel } from "@/components/panels/git-panel";
import { PythonPanel } from "@/components/panels/python-panel";
import { PipDetailPanel } from "@/components/panels/pip-panel";

export default function ToolDetailPage() {
  const { id } = useParams<{ id: string }>();
  if (id === "n") return <NDetailPanel />;
  if (id === "psql") return <PsqlDetailPanel />;
  if (id === "redis") return <RedisDetailPanel />;
  if (id === "brew") return <BrewDetailPanel />;
  if (id === "npm") return <NpmDetailPanel />;
  if (id === "uv") return <UvDetailPanel />;
  if (id === "pnpm") return <PnpmDetailPanel />;
  if (id === "pip") return <PipDetailPanel />;
  if (id === "apple-container") return <ContainerDetailPanel />;
  if (id === "gh") return <GhPanel />;
  if (id === "nginx") return <NginxDetailPanel />;
  if (id === "git") return <GitPanel />;
  if (id === "python") return <PythonPanel />;
  return <GenericDetail id={id} />;
}

function GenericDetail({ id }: { id: string }) {
  return (
    <main className="mx-auto max-w-3xl px-6 py-10">
      <Link
        href="/"
        className="flex items-center gap-1 text-xs text-zinc-500 hover:text-zinc-300"
      >
        <ArrowLeftIcon size={12} weight="bold" /> 返回仪表盘
      </Link>
      <div className="mt-12 text-center">
        <p className="text-lg font-semibold text-zinc-300">{id}</p>
        <p className="mt-2 text-sm text-zinc-500">
          该工具暂无专属详情页。目前已有：
          <code className="text-emerald-400">/tools/n</code>、
          <code className="text-emerald-400">/tools/psql</code>、
          <code className="text-emerald-400">/tools/redis</code>、
          <code className="text-emerald-400">/tools/brew</code>、
          <code className="text-emerald-400">/tools/npm</code>、
          <code className="text-emerald-400">/tools/uv</code>、
          <code className="text-emerald-400">/tools/pnpm</code>
        </p>
      </div>
    </main>
  );
}
