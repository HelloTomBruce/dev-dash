import { NextResponse } from "next/server";
import { run } from "@/lib/detectors/utils/shell";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const start = Date.now();
  try {
    const [versionRes, configRes, cacheRes, listRes, outdatedRes] =
      await Promise.all([
        run(`pip3 --version 2>/dev/null || pip --version`, 10000),
        run(`pip3 config list 2>/dev/null || pip config list`, 10000),
        run(`pip3 cache info 2>/dev/null || pip cache info`, 10000),
        run(
          `pip3 list --format=json --disable-pip-version-check 2>/dev/null || pip list --format=json --disable-pip-version-check`,
          30000
        ),
        run(
          `pip3 list --outdated --format=json --disable-pip-version-check 2>/dev/null || pip list --outdated --format=json --disable-pip-version-check`,
          60000
        ),
      ]);

    // 1. 解析版本号与 Python 宿主
    // 典型输出: pip 26.2.1 from /opt/homebrew/lib/python3.14/site-packages/pip (python 3.14)
    const versionOut = versionRes.stdout.trim();
    const versionMatch = versionOut.match(/^pip\s+(\S+)\s+from\s+(.+?)\s+\((?:python\s+)?([^)]+)\)/i);
    const version = versionMatch?.[1] ?? versionOut.match(/pip\s+(\S+)/)?.[1] ?? null;
    const location = versionMatch?.[2] ?? null;
    const pythonVersion = versionMatch?.[3] ?? null;

    // 2. 解析 pip 配置 (镜像源等)
    let indexUrl: string | null = null;
    let trustedHost: string | null = null;
    let extraIndexUrl: string | null = null;
    if (configRes.ok && configRes.stdout) {
      for (const line of configRes.stdout.split("\n")) {
        const idx = line.indexOf("=");
        if (idx > 0) {
          const key = line.slice(0, idx).trim().replace(/^global\./, "");
          const val = line.slice(idx + 1).trim().replace(/^['"]|['"]$/g, "");
          if (key === "index-url") indexUrl = val;
          if (key === "trusted-host") trustedHost = val;
          if (key === "extra-index-url") extraIndexUrl = val;
        }
      }
    }

    // 3. 解析缓存信息 (pip cache info)
    let httpLocation: string | null = null;
    let httpSize: string | null = null;
    let httpFiles: number | null = null;
    let wheelsLocation: string | null = null;
    let wheelsSize: string | null = null;
    let wheelsFiles: number | null = null;

    if (cacheRes.stdout) {
      for (const line of cacheRes.stdout.split("\n")) {
        const t = line.trim();
        if (t.startsWith("Package index page cache location") && !httpLocation) {
          const parts = t.split(":");
          httpLocation = parts.slice(1).join(":").trim() || null;
        } else if (t.startsWith("Package index page cache size:")) {
          httpSize = t.split(":")[1]?.trim() ?? null;
        } else if (t.startsWith("Number of HTTP files:")) {
          httpFiles = parseInt(t.split(":")[1]?.trim() || "0", 10);
        } else if (t.startsWith("Locally built wheels location:")) {
          const parts = t.split(":");
          wheelsLocation = parts.slice(1).join(":").trim() || null;
        } else if (t.startsWith("Locally built wheels size:")) {
          wheelsSize = t.split(":")[1]?.trim() ?? null;
        } else if (t.startsWith("Number of locally built wheels:")) {
          wheelsFiles = parseInt(t.split(":")[1]?.trim() || "0", 10);
        }
      }
    }

    // 4. 解析已安装包列表
    let rawPackages: Array<{ name: string; version: string }> = [];
    try {
      rawPackages = JSON.parse(listRes.stdout.trim() || "[]");
    } catch {
      rawPackages = [];
    }

    // 5. 解析过期包列表
    const outdatedMap = new Map<string, string>();
    try {
      const outdatedRaw = JSON.parse(outdatedRes.stdout.trim() || "[]") as Array<{
        name?: string;
        latest_version?: string;
      }>;
      for (const item of outdatedRaw) {
        if (item.name && item.latest_version) {
          outdatedMap.set(item.name.toLowerCase(), item.latest_version);
          outdatedMap.set(item.name.toLowerCase().replace(/[-_.]+/g, "-"), item.latest_version);
        }
      }
    } catch {
      // 忽略解析错误
    }

    const packages = rawPackages
      .map((pkg) => {
        const normalized = pkg.name.toLowerCase().replace(/[-_.]+/g, "-");
        const latest =
          outdatedMap.get(pkg.name.toLowerCase()) ?? outdatedMap.get(normalized) ?? null;
        return {
          name: pkg.name,
          version: pkg.version,
          latest,
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name));

    return NextResponse.json({
      version,
      location,
      pythonVersion,
      config: {
        indexUrl,
        trustedHost,
        extraIndexUrl,
      },
      cache: {
        httpLocation,
        httpSize,
        httpFiles,
        wheelsLocation,
        wheelsSize,
        wheelsFiles,
      },
      packages,
      outdatedCount: packages.filter((p) => p.latest).length,
      durationMs: Date.now() - start,
    });
  } catch (err) {
    return NextResponse.json({ error: String(err) }, { status: 500 });
  }
}
