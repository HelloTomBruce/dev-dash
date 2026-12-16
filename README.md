# DevDash - 本地开发环境仪表盘

打开一个网页，一眼看清本机所有开发工具、版本、安装来源，以及各包管理器已装了什么。

## 快速开始

```bash
npm install
npm run dev                # 默认端口 3100
# 打开 http://localhost:3100
```

## 功能

### 工具探测（35 项）
- **运行时**：Node / Python / Go / Rust / Java / Bun / Deno
- **版本管理器**：n / nvm / pyenv / mise / asdf
- **包管理器**：npm / pnpm / yarn / pip / uv / pipx / cargo / gem / composer
- **容器**：Apple Container / Docker / Podman / Colima / kubectl
- **数据库**：PostgreSQL / MySQL / SQLite / Redis / MongoDB Shell
- **基础工具**：Git / Homebrew / gh / FFmpeg / Nginx

### 已装清单（点卡片上的 📋 按钮查看，支持搜索）
| 入口 | 命令 |
|------|------|
| npm 全局包 | `npm ls -g --depth=0 --json` |
| pnpm / yarn 全局包 | `pnpm ls -g` / `yarn global list` |
| pip 已装 Python 包 | `pip3 list --format=json` |
| uv 工具（含二进制名） | `uv tool list` |
| uv 管理的 Python | `uv python list --only-installed` |
| Homebrew 已装（formula + cask） | `brew list --versions` |
| cargo 已装 crate | `cargo install --list` |
| n 管理的 Node 版本 | `n ls` |
| nvm / pyenv 版本列表 | `nvm ls` / `pyenv versions` |

### 服务健康检查（P3）
对已安装的服务型工具自动检测运行状态，卡片显示 🟢运行中 / 🔴已停止 徽章，概览条统计“服务运行中”数量：

| 工具 | 检查方式 |
|------|---------|
| PostgreSQL | `pg_isready` |
| Redis | `redis-cli ping` |
| MySQL / MongoDB | 端口探测（3306 / 27017） |
| Docker | `docker info` |
| Apple Container | `container system status` |
| Nginx | `pgrep nginx` 进程与活跃数 |

新增健康检查 = `lib/health/providers.ts` 里加一条 `toolId: () => cmdCheck(...)` 或 `portCheck(...)`。

### 管理操作（P3+）
每张已安装工具的卡片右上角有 **⋯ 操作菜单**，包含：

**通用操作**（所有工具）：复制版本号 / 复制路径 / 打开所在目录

**工具专属操作**：

| 工具 | 操作 |
|------|------|
| Node.js | 检查全局过期包 · 安装 LTS/latest（n）· 清理旧版本（dangerous） |
| npm / pnpm | 检查全局过期包 · 升级所有全局包 |
| pip | 检查过期包 |
| uv | 升级所有 uv 工具 · brew 升级 |
| Rust | rustup update |
| Homebrew | 过期列表 · doctor 体检 · update · 全量升级 · 清理缓存 |
| Nginx | 测试配置（nginx -t）· 重载配置（nginx -s reload）· brew 升级 |
| brew 安装的工具 | brew upgrade 升级自身（go/python@3.14/postgresql@17/redis/git/gh/ffmpeg/uv/container/nginx） |
| RubyGems | gem update --system |
| PostgreSQL / Redis / MySQL / Apple Container / Nginx | 卡片上的 ▶启动/■停止 按钮 |

**信息类操作**（safe）在弹窗中展示命令与完整输出；**变更类**（careful）需确认，执行后自动强制刷新。

安全模型：
- **白名单动作**：`POST /api/action` 只执行 `lib/actions/registry.ts` 注册的固定命令模板，参数严格校验（白名单/路径校验），不接受任意命令字符串
- **来源限制**：只允许 localhost 调用
- **动作分级**：safe（直接执行）→ careful（弹确认）→ dangerous（加强确认）
- **退出码容错**：`npm outdated`/`brew doctor` 等发现问题时 exit≠0 但有有效输出，按 ok 处理

新增操作 = `meta.ts` 注册元数据（+ 挂到 `TOOL_ACTIONS`）+ `registry.ts` 实现执行器。

### 工具详情页（P5 进行中）
卡片上带 ↗ 的工具名可点击进入专属详情页：

| 路由 | 内容 |
|------|------|
| `/tools/n` | Node 版本管理：当前激活版本、已装版本列表（含磁盘占用）、设为默认 / 删除 / 安装新版本（快捷版本来自 nodejs.org，带 LTS 标记 + 自定义输入）、目录可写性检测（sudo 提示） |
| `/tools/psql` | PostgreSQL：服务状态 + 启停/重启、端口 / 数据目录 / 活动连接、数据库列表（大小/属主/连接数）+ 新建/删除（系统库保护）+ 复制连接串、角色列表（过滤内置 pg_* 角色） |
| `/tools/redis` | Redis：服务状态 + 启停/重启、端口/模式/运行时长/内存峰值/连接数、Keyspace 分 db 展示（key 数/过期数）+ key 样例（类型/TTL）+ 删除 key + FLUSHDB（dangerous） |
| `/tools/brew` | Homebrew：formula/cask 清单（主装/依赖标记）、过期包专区（当前→最新 + 单包/全量升级）、Cellar/缓存占用（懒加载）、brew update/cleanup、单包卸载（dangerous） |
| `/tools/npm` | npm 全局包：registry 展示、过期包专区（current→latest）、单包升级/卸载、安装新包（npm 命名规则校验 + 已装动态校验） |
| `/tools/uv` | uv：工具清单（含 bins）+ 升级/卸载/安装、Python 解释器列表（uv 托管/外部区分）+ 安装/卸载、快捷版本按钮（过滤已装大版本） |
| `/tools/pnpm` | pnpm：全局 bin 目录配置诊断（PATH 问题检测 + 修复提示）、Store 管理（占用懒加载 + store prune）、全局包安装/升级/卸载 |
| `/tools/apple-container` | Apple Container：apiserver 状态 + 启停、内核配置检测、容器列表（状态/IP/镜像）+ 启停/删除、镜像列表 + 删除、清理已停止容器 |
| `/tools/nginx` | Nginx：服务状态 + 启停/重启/重载、语法测试（nginx -t）、站点路由与反向代理列表（带跳转链接）、在线配置文件编辑器（自动防错回滚）、访问/错误日志监控、进程与编译参数 |

### 全局搜索（⌘K）
仪表盘按 ⌘K / Ctrl+K（或点头部搜索按钮）打开命令面板：
- **详情页**：跳转所有已装工具的专属详情页
- **工具**：跳转详情页 / 打开清单 / 复制路径
- **已装清单**：打开对应抽屉
- **包索引**：扫描后后台预取 npm 全局包、brew、uv 工具、Node 版本，可直接搜包名跳转到所属工具页
- 键盘导航：↑↓ 选择、↵ 打开、esc 关闭

其他工具访问 `/tools/<id>` 显示通用兜底页。新增详情页 = `app/api/tools/<id>/route.ts`（数据接口）+ `components/panels/<id>-panel.tsx`（面板组件）+ `DETAIL_PAGES` 注册 id。面板通用件在 `components/panels/shared.tsx`（useActionRunner / InfoCard / PanelButton）。

### 环境变量文件维护（P9）
首页头部「环境文件」打开抽屉，盘点本机所有 PATH 注入源文件，看清"哪个文件维护了什么、谁在重复注入"：

- **注入源文件** Tab：`/etc/paths`、`/etc/paths.d/*`、`~/.zshenv/.zprofile/.zshrc/.zlogin`、`/etc/z*`（存在才列）。每条注入语句解析出行号、原文、展开后的目录、注入方向（前插/追加）、机制（export PATH / brew shellenv / source cargo env / path_helper）与安装器署名注释（如 `#Added by Antigravity CLI installer`）
- **PATH 条目** Tab：跨文件聚合视角，每个目录被哪些文件注入了几次；失效（红）/ 跨文件重复（黄）/ 悬空软链接高亮
- **问题与建议** Tab：失效条目、重复注入、悬空链接、依赖运行时变量的语句；paths.d 类问题一键复制 `sudo rm` 命令

维护动作（走动作白名单网关）：

| 动作 | 级别 | 行为 |
|------|------|------|
| `envfile.read` | safe | 只读返回带行号内容 |
| `envfile.removeLine` | dangerous | 用户 rc 精确删行：受管清单校验 → 行号范围 → 整行原文精确匹配（文件已变化即拒绝），删除前整文件备份到 `~/.dev-dash-backups/` |
| `envfile.pathsDRemoveCommand` | safe | 生成 `sudo rm` 清理命令供复制，**sudo 永不代跑** |

API：`GET /api/envfiles`（`lib/envfiles/scanner.ts` 扫描 + `aggregate.ts` 聚合）。

- **路径校验入口**：`lib/envfiles/maintenance.ts`（`assertManagedPath` 受管清单），envfile.* 动作不经过 `validators.ts`（域内耦合，见 validators.ts 顶部说明）
- **测试**：`npm run test:envfiles`（固化冒烟用例：解析边界 / 聚合判重 / 删行防错与备份，fixture 全落在 tmpdir 不触碰真实 rc）

### 其他
- 来源识别：brew / nvm / pyenv / rustup / npm-global / system / manual…
- 版本展示 + 一键复制路径，清单列表点击复制 `name@version`
- 扫描缓存 60s（缓存命中 < 5ms），清单按需加载 + 60s 缓存，支持手动强制刷新

### 手机远程控制（P8）

用手机浏览器（任意网络位置）远程控制这台 Mac：**服务启停**（PostgreSQL / Redis / MySQL / Nginx / Apple Container）+ **macOS 应用启动 / 退出 / 强制退出**（应用名白名单 = 本机已装 `.app`，可搜索、可收藏置顶）。

**开启步骤：**

1. 本机仪表盘 → 头部「远程控制」→ 生成配对令牌（存于 `~/.dev-dash/config.json`，600 权限）
2. 以远程模式启动服务（默认脚本仍只绑 localhost，不开启即无任何暴露面）：
   ```bash
   npm run dev:remote        # 开发（绑定 0.0.0.0:3100）
   npm run start:remote      # 生产
   ```
3. 手机访问（三选一）：
   - **外网（推荐）**：Mac 与手机同装 [Tailscale](https://tailscale.com) 并登录同一账号，手机用 `100.x.y.z` 地址（WireGuard 加密，无需公网端口）
   - 局域网：同一 WiFi 下用 `192.168.x.x` 地址
   - 扫描面板上的二维码（URL 携带令牌，打开即自动配对），或手动输入令牌
4. 配对一次长期有效（HttpOnly Cookie，90 天）；远程页面 15s 自动刷新

**安全模型：**

- 默认绑定 `127.0.0.1`，未开启远程模式时与外部完全隔离（桌面端体验不变）
- 全局鉴权代理（`proxy.ts`）：非本机请求一律要求有效会话，否则 API 返回 401、页面重定向 `/remote`
- 动作仍走白名单注册表（`lib/actions/registry.ts`）：应用名必须命中本机扫描结果，参数经校验/转义，不接受任意命令
- 配对接口恒时比较 + 按来源限流（5 分钟 10 次），防爆破
- 重新生成令牌 / 停用远程控制 即刻吊销所有已配对设备
- 注意：局域网 HTTP 为明文（Tailscale 路径全程加密），公共 WiFi 下建议走 Tailscale

## 架构

```
浏览器 (app/page.tsx)
  ├─ GET /api/scan?force=1        全量工具扫描（并行 + 60s 缓存）
  │    └─ lib/scan.ts → lib/detectors/registry.ts
  │         └─ 每个工具一个 Detector（commandDetector 工厂 / 自定义）
  └─ GET /api/inventory?id=npm-global   已装清单（按需 + 60s 缓存）
       └─ lib/inventories/providers.ts
  └─ GET /api/envfiles            环境变量注入源扫描与聚合（lib/envfiles/）
       └─ scanner.ts 文件盘点解析 → aggregate.ts 条目↔来源双向映射
```

### 添加新工具

`lib/detectors/` 对应分类文件里加一个 `commandDetector({...})`：

```ts
commandDetector({
  id: "docker",
  name: "Docker",
  category: "container",
  binaries: ["docker"],
  parseVersion: (out) => out.match(/Docker version (\S+)/)?.[1] ?? null,
}),
```

### 添加新清单

1. `lib/inventories/meta.ts` 注册 `{ id, label, toolId, entryLabel }`
2. `lib/inventories/providers.ts` 实现 `list()` 并挂到 `inventoryProviders[id]`

### 关键设计

- **登录 shell PATH 预取**（`lib/detectors/utils/shell.ts`）：Node 服务端 exec 默认 PATH 找不到 nvm/pyenv 装的工具，启动时通过 `zsh -ilc` 预取用户 PATH 并缓存
- **nvm 是 shell 函数**：需 `zsh -ilc` 交互式登录 shell 检测（`lib/detectors/version-managers.ts`）
- **未安装 ≠ 错误**：`command -v` 失败返回 `not-found`（灰显），命令存在但解析失败才是 `error`（红显）
- **永不阻塞**：所有命令带超时 + `Promise.allSettled`，单个工具卡死不影响全局

## Roadmap

- [x] P2a：版本管理器多版本列表（n / nvm / pyenv / uv python）
- [x] P2b：包管理器已装清单（npm / pnpm / yarn / pip / uv / brew / cargo）
- [x] P3：服务健康检查 + 启停管理（brew services / container system）
- [x] P4：每工具操作菜单（通用 + 专属操作、结果弹窗、分级确认）
- [x] P5a：n 专属详情页（版本管理 / 安装 / 切换 / 删除 / 磁盘占用）
- [x] P5b：PostgreSQL 专属详情页（服务管理 / 数据库列表 / 建删库 / 角色）
- [x] P5c：Redis 专属详情页（Keyspace 浏览 / 删除 key / FLUSHDB / 内存与连接统计）
- [x] P5d：brew 专属详情页（清单 / 过期高亮 / 单包升级卸载 / 动态白名单）
- [x] P5e：npm 专属详情页（全局包升级 / 卸载 / 安装 / registry 展示）
- [x] P5f：uv 专属详情页（工具管理 / Python 解释器管理）
- [x] P5g：pnpm 专属详情页（Store 管理 / 配置诊断 / 全局包管理）
- [x] P6a：Apple Container 详情页（容器/镜像管理、内核检测）+ ⌘K 全局搜索
- [x] P6b：长任务异步化、版本过期徽章上仪表盘、JSON 导出
- [x] P7a：全局端口占用监控 (Port Inspector) 与进程一键安全释放
- [x] P7b：开发磁盘清理助手 (Dev Cleaner)
- [x] P7c：PATH 与版本遮蔽冲突诊断 (Environment Doctor)
- [x] P8：手机远程控制（配对令牌 + 全局鉴权代理 + /remote 移动端页面 + macOS 应用启停）
- [x] P7d：Git 专属深度面板 (`/tools/git`)：本地仓库雷达、SSH 密钥管理与全局配置
- [x] P7e：Python 多环境深度面板 (`/tools/python`) 与虚拟环境集中清理
- [x] P9：环境变量文件维护（注入源盘点 / 失效与重复诊断 / rc 精确删行 + 自动备份 / paths.d 清理命令生成）
