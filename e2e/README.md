# PromptCraft E2E（浏览器冒烟测试）

`e2e/smoke.mjs` 把此前“项目外的临时 Playwright 验证”沉淀成仓库内可重复运行的用例：在真实 Chromium 中加载一个正在运行的 DeepSeek Harness Web UI，验证 PromptCraft 的输入区按钮与设置深链。

## 覆盖范围

| 步骤 | 断言 |
|---|---|
| 空草稿 | 星光按钮不出现 |
| 输入草稿 | 按钮出现且带本地化 `aria-label` |
| 悬浮 | 约 400ms 后出现 `role="tooltip"` 提示 |
| 右键按钮 | 菜单出现「配置提示词」/「Configure prompt」 |
| 点击菜单 | 设置面板打开并停在 PromptCraft 分区 |
| 设置页 | 档位下拉、四行摘要卡、铅笔按钮初始为收起 |
| 铅笔按钮 | 点击展开编辑器（`aria-expanded=true`），再次点击收起 |
| Esc | 设置面板关闭 |
| 清理 | 清空草稿后按钮消失 |

不覆盖：真实模型调用（增强请求）、档位增删改的持久化、DS Bot 等外来设置壳下的深链降级（该路径由 `tests/compat.test.js`、`tests/profiles.test.js` 的单元测试覆盖）。

## 为什么没有第三方依赖

脚本直接使用 Node 22+ 内置的 `WebSocket` 连接浏览器 DevTools 协议：`Runtime.evaluate` 驱动 DOM、`Input.*` 输入真实文本、`Page.captureScreenshot` 在失败时留档。这样不需要 playwright/puppeteer，也不会给 CI 增加浏览器下载。

## 前置条件

- Node.js 22 或更高。
- 一个 Chromium 内核浏览器：Windows 的 Edge/Chrome、Linux 的 chromium/google-chrome、macOS 的 Chrome/Edge。找不到时用 `E2E_BROWSER=/path/to/browser` 指定。
- 一个**独立**的 DSH Web 实例（不要用日常 profile，测试会输入草稿并清空；虽然不会发送消息或写设置）。

## 准备独立实例

```bash
# 1. 把本仓库装进 web profile（首次执行；需要 pnpm 在 PATH 中）
dsh plugin --profile web add /path/to/prompt-enhancer

# 2. 启动 Web UI，终端会打印带 token 的地址
dsh web --no-open --port 0
#   dsh web: http://127.0.0.1:64752/?token=...
```

> 如果提示找不到 `pnpm`：DSH Desktop 自带 pnpm，位于
> `~/.dsh/dsh-runtimes/dsh-primary-runtime/dependencies/pnpm/bin/pnpm.mjs`，
> 可用 DSH 的 node 执行它，或把 pnpm 加入 PATH 后重试。

## 运行

```bash
node e2e/smoke.mjs "http://127.0.0.1:64752/?token=..."
# 或
E2E_DSH_URL="http://127.0.0.1:64752/?token=..." npm run test:e2e
```

参数与环境变量：

| 名称 | 作用 |
|---|---|
| `--headed` | 显示浏览器窗口，便于观察 |
| `--keep-screenshot` | 通过时也保存一张截图到 `e2e/artifacts/` |
| `--url <url>` | 与位置参数等价 |
| `E2E_DSH_URL` | 初始 URL，位置参数优先 |
| `E2E_BROWSER` | 浏览器可执行文件路径 |
| `E2E_ALLOW_DIRTY=1` | 输入框已有草稿时先清空，而不是直接失败 |

退出码：`0` 通过，`1` 断言失败，`64` 缺少 URL。失败时自动在 `e2e/artifacts/` 保存截图（该目录已被 `.gitignore` 忽略）。

## 常见问题

- **401 / “authentication required”**：URL 必须带 `?token=`，直接访问裸端口会被拒绝。
- **提示输入框已有草稿**：换独立实例，或临时用 `E2E_ALLOW_DIRTY=1`。
- **深链一步超时**：确认当前 profile 没有其他插件接管设置面板；DS Bot 一类插件会占用 `sidebar.settings`，此时右键深链按设计降级为“请手动打开设置”（单元测试覆盖该行为）。
- **找不到浏览器**：设置 `E2E_BROWSER`；Linux CI 镜像通常已带 `google-chrome`。

## CI

[`.github/workflows/e2e.yml`](../.github/workflows/e2e.yml) 在 **PR、main 推送、每日定时（02:00 Asia/Shanghai）与手动触发**时执行本测试：安装固定版本的 DSH CLI（`--ignore-scripts`，不依赖终端/原生模块）、在 `$RUNNER_TEMP` 下用隔离的 `DSH_HOME` 建 web profile、写入 [profile-patch.yml](profile-patch.yml)（跳过首次运行的账号登录与预览提示）、启动 `dsh web`、解析带 token 的 URL，然后运行 `node e2e/smoke.mjs`；失败时上传 `e2e/artifacts` 截图。

该 job 目前是 **advisory**：它不属于 CI 的 required checks，红灯不会阻断合并。稳定观察一段时间后，可把 `smoke` job 加入分支保护的 required status checks。`pnpm check` 仍会校验 `e2e/` 下两个文件的语法。