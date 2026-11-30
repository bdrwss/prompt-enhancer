# PromptCraft

DSH 插件包 `@local/prompt-enhancer`（界面显示名 **PromptCraft**）。

[![CI](https://github.com/bdrwss/prompt-enhancer/actions/workflows/ci.yml/badge.svg)](https://github.com/bdrwss/prompt-enhancer/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/bdrwss/prompt-enhancer?label=release)](https://github.com/bdrwss/prompt-enhancer/releases/latest)

在输入框右侧提供“增强提示词”星光按钮。保留斜杠命令与结构化引用芯片的前提下润色草稿，支持多个自定义模型/提示词档位（可导入/导出 JSON、设置页试跑）、右键直达配置、内联撤销；界面提供中/英/日三种语言，并随包附韩文词典（DSH 0.2.2-rc.5 未内置韩文语言包，启用后生效），绝不自动发送。重构自 v1.2.0，保留全部行为与测试契约，修复配色 bug 并全面美化 UI。

## 目录结构

```
index.js                 Host 服务（Remote 契约 + 流式聚合 + 结构校验 + 自动修复）
remote.js                Typert 严格 Remote 契约（Host 与客户端共用）
src/
  host/                  Host 端拆分模块（errors/schema/stream/repair/payload/manifest）
  profiles.js            档位解析与提示词协议
  compat.js              配置兼容读取与能力探测
  workflow.js            草稿结构读写、占位符校验、芯片保真写回、撤销
  settings-navigation.js 设置页深链
  settings-page.js       稳定 re-export shim（settings 系列符号）
  client/
    index.js             客户端入口（apply/inject）
    locale.js            中英文字典（单一来源）
    icons.js             SVG 图标集
    styles.js            全局唯一样式表
    composer/            星光按钮、提示气泡、Toast
    settings/            设置行/页面/编辑器/模型目录/草稿存储/导入导出/试跑/注册
  vendor/                typert-remote-info（vendor 自协议包）
client.js                esbuild 构建产物（提交入库，供 Git 安装直接使用）
locale/                  插件列表元数据与详情入口（zh / en / ja / ko）
tests/                   20 个测试文件 / 178 用例（host/remote/workflow/profiles/compat/settings-ui/composer-ui/cross-matrix/scenario-matrix/release-changelog/transfer/repair/helpers/models/toast/tooltip/icons/remote-info/locale/artifact）
e2e/                     浏览器冒烟测试（可选，见 e2e/README.md）
docs/                    插件详情（DETAIL.md 英文 / DETAIL.zh.md 中文，各一张 preview.svg）与用户指南（GUIDE.md / GUIDE.en.md）
icon.svg                 插件图标
```

## 开发

```bash
pnpm install
pnpm check            # 语法检查：扫描仓库内所有 .js/.mjs（node --check）
pnpm lint             # oxlint（0 warning 门槛，规则见 .oxlintrc.json）
pnpm test             # node --test 全部测试
pnpm coverage         # 测试 + Node 内置覆盖率（line ≥ 96% / branch ≥ 90% 门槛）
pnpm build            # 构建 client.js（提交前必须运行）
pnpm build:watch      # 监听构建
```

CI 在 **Ubuntu 与 Windows** 两个平台执行上述 check / lint / coverage / build（artifact 逐字节比对仍在测试中；覆盖率摘要写入 Actions step summary）。

构建产物 `client.js` 提交入库，`artifact.test.js` 会用 esbuild 内存构建并逐字节比对，防止产物与源码漂移。因此修改 `src/` 后必须重新执行 `pnpm build` 并提交 `client.js`，否则 CI 会失败。

### 浏览器冒烟测试（可选）

`e2e/smoke.mjs` 用真实浏览器驱动一个正在运行的 DSH Web UI，覆盖星光按钮可见性、悬浮提示、右键「配置提示词」、设置深链、摘要卡与铅笔编辑器的展开/收起；不发送消息、不写入设置，结束时清空自己输入的草稿。测试不引入第三方依赖（Node 22 内置 WebSocket 直连 Chrome DevTools 协议），需要先在本地启动一个独立的 DSH Web 实例：

```bash
# 首次：把本插件加入 web profile（需要 pnpm 在 PATH 中）
dsh plugin --profile web add /path/to/prompt-enhancer
# 启动 DSH Web 并打印带 token 的地址
dsh web --no-open --port 0
# 另开终端执行（--headed 可看到浏览器窗口）
node e2e/smoke.mjs "http://127.0.0.1:<port>/?token=..." --headed
```

CI 不运行浏览器测试（依赖运行中的 DSH 与本地浏览器），单元测试与构建校验仍由 CI 覆盖。详见 [e2e/README.md](e2e/README.md)。

此外 `.github/workflows/e2e.yml` 会在 **PR、main 推送、每日定时与手动触发**时自动完成上面三步（安装 DSH CLI → 建隔离 web profile → 启动并跑 smoke），失败时上传截图。它是 **advisory**（非 required check），红灯不会阻断合并；稳定观察一段时间后可把 `smoke` job 加入分支保护的 required checks。

## 安装

本插件针对 DSH 0.2.2-rc.5 生态构建，请使用相同或相近的 DSH 版本。

### 方式一：从 Git 仓库安装（推荐分享）

`client.js` 构建产物已提交入库，DSH 安装 Git 包时无需本地构建：

1. DSH 侧边栏 **插件 → 添加插件**；
2. 输入 `git+https://github.com/bdrwss/prompt-enhancer.git`（可加 `#<完整 commit sha>` 固定版本）；
3. 安装完成后启用插件，新开一个会话生效。

### 方式二：从本地目录安装

```bash
git clone https://github.com/bdrwss/prompt-enhancer.git
cd prompt-enhancer
pnpm install
pnpm build
```

然后在 **插件 → 添加插件** 中选择该目录的绝对路径。本地目录是 link 模式，修改源码后执行 `pnpm build` 并重启 DSH 即可生效。

### 方式三：从 Release tarball 安装

在 [Releases](https://github.com/bdrwss/prompt-enhancer/releases) 下载 `local-prompt-enhancer-X.Y.Z.tgz`（已包含构建好的 `client.js`），在 **插件 → 添加插件** 中粘贴该 tarball 的下载 URL 或本地路径。

> 本插件与原版同名同 id（`@local/prompt-enhancer` / `prompt-enhancer`）。若已安装旧版或同 id 插件，会被原位替换，请勿同时启用两者。

## 发版

```bash
pnpm release patch     # 或 minor / major / 2.1.0
```

脚本依次执行：重新构建 `client.js` → 跑全部测试 → 更新 `package.json` 版本 → 提交 `chore(release): vX.Y.Z` → 创建附注 tag `vX.Y.Z` → 推送 `main` 与 tag。

推送 tag 后 [Release workflow](.github/workflows/release.yml) 自动执行：

1. 校验 tag 与 `package.json` 版本一致；
2. 重新构建并校验提交的 `client.js` 与源码一致（漂移即失败）；
3. 运行语法检查与全部测试；
4. `pnpm pack` 生成安装包，创建 GitHub Release 并上传 tarball 附件。

选项：`--dry-run` 只打印计划、不改文件；`--skip-tests` 跳过测试；`--no-push` 只提交并打 tag、不推送。

## 配置

- 默认档：跟随会话模型、服务默认温度、最低推理档、内置提示词（只读）。
- 自定义档：名称、模型、温度、推理档、提示词独立保存；插件自动附加命令/引用占位符保护协议。
- 通过 `cordis.patch.yml` 可覆盖 `maxInputBytes` / `maxOutputTokens` / `maxOutputBytes` / `timeoutMs` 等参数。
- 若设置面板由其他插件接管（例如 DS Bot 的设置界面），DSH 不向第三方暴露“打开指定设置分区”的能力，右键“配置提示词”无法自动定位，此时请手动打开设置并选择“PromptCraft”；侧栏设置入口始终可用。

详见 [docs/GUIDE.md](docs/GUIDE.md)（中文）与 [docs/GUIDE.en.md](docs/GUIDE.en.md)（英文）。
