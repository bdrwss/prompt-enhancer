# Changelog

本文件记录 PromptCraft（`@local/prompt-enhancer`）的版本变更。

格式遵循 [Keep a Changelog 1.1.0](https://keepachangelog.com/zh-CN/1.1.0/)，版本号遵循[语义化版本](https://semver.org/lang/zh-CN/)。

## [Unreleased]

## [2.1.0] - 2026-11-30

### 新增

- 新增 `.github/workflows/e2e.yml`：在 PR、main 推送、每日定时与手动触发时自动运行浏览器冒烟测试（固定 DSH 版本、隔离 `DSH_HOME`、解析 token URL、失败上传截图并把 smoke 输出与页面状态写入公开注解）；当前为 advisory 非 required check。
- 浏览器冒烟测试适配全新 profile 与 Linux headless：关闭首次运行的账号登录/预览提示弹窗、通过 `documentsDirectory` 补丁创建默认工作区、模拟页面焦点，并在失败时输出 DOM 诊断；`e2e/profile-patch.yml` 记录首次运行所需的 profile 覆盖。
- 新增 `pnpm lint`（oxlint，`--deny-warnings` 门槛）与 `.oxlintrc.json`，并清理存量未使用变量/导入/参数、可选 catch 绑定等告警。
- 新增 `pnpm coverage`：Node 内置覆盖率并强制 line ≥ 90%，CI 中把 line/branch/functions 摘要写入 Actions step summary。
- 新增档位导入/导出：设置页头部提供「导出档位」（全部自定义档位写成 JSON，不含凭据/运行时 id）与「导入档位」（校验 ≤256 KB、≤100 个、格式版本与字段范围；重名加序号、id 重新生成，只新增不改动已有档位与当前档位）；新增 `tests/transfer.test.js` 与设置页交互用例。
- 新增设置页「试跑」：用当前已保存档位对示例文本执行一次增强并只在本面板展示结果（不写回输入框、不发送消息），支持取消、切换档位自动关闭；Host 新增 `promptEnhancer/preview` Remote，默认档无会话上下文时回退到 Agent 配置的默认路由。
- 补齐薄弱测试：新增 `tooltip` / `icons` / `remote-info` / `repair` / `helpers` / `toast` / `models` 七个测试文件并扩展 composer、settings、host 的边界用例，覆盖率提升至 **line 98.36% / branch 90.83%**；`pnpm coverage` 门槛同步上调为 **line ≥ 96%、branch ≥ 90%**。
- 新增插件详情预览图 `docs/preview.svg`（无文字、明暗主题均可读）：按 DSH 详情规范把详情文档改为单图（`docs/DETAIL.md` 英文 / `docs/DETAIL.zh.md` 中文），完整用户指南迁至 `docs/GUIDE.md` / `docs/GUIDE.en.md`，插件描述补充用法与已知限制，并新增资源/图片约束测试。
- 新增日文/韩文界面：客户端字典扩展为 zh/en/ja/ko（键集一致性、错误键与 `{count}` 占位符跨语言校验），新增 `locale/ja.json`、`locale/ko.json` 元数据与 `docs/DETAIL.ja.md`、`docs/DETAIL.ko.md`（复用同一张无文字预览图）；导入成功提示改为 `{count}` 模板，修正各语言量词拼接。日文已在 DSH 0.2.2-rc.5 的插件详情页（明/暗主题）与 PromptCraft 设置页实测；韩文词典随包提供，但该版本 DSH 未内置 ko 区域（核心内置 zh/en/ja/es/fr/de/ru/pt），安装韩文语言包后才会被选中。

### 变更

- `pnpm check` 从手工文件清单改为扫描仓库内全部 `.js/.mjs`（自动覆盖新增文件，避免再次漏检）。
- CI 扩展为 **Ubuntu + Windows** 双平台矩阵，并新增 lint 与覆盖率步骤。

## [2.0.1] - 2026-11-30

### 新增

- 新增 `e2e/smoke.mjs` 浏览器冒烟测试（`pnpm test:e2e`）：真实 Chromium 经 DevTools 协议驱动 DSH Web，覆盖按钮可见性、悬浮提示、右键「配置提示词」、设置深链与摘要卡/铅笔切换，共 10 项断言；不引入第三方依赖，CI 不运行。
- 新增 `CHANGELOG.md`（Keep a Changelog 1.1.0），补齐 2.0.0 起的版本记录。
- 发版脚本自动收口 CHANGELOG：把 `[Unreleased]` 条目移入带日期的版本段落并重建空的 `[Unreleased]`，条目为空时拒绝发版；`scripts/changelog.mjs` 新增 7 条单元测试。

### 变更

- 设置页状态机拆出为 `src/client/settings/use-profile-editor.js`，`page.js` 从 435 行降至 130 行、仅保留布局；组件导出、DOM 结构与行为不变，设置页 29 项 UI 测试保持通过。

### 修复

- 设置深链在外来设置壳（如 DS Bot 接管 `sidebar.settings`）占位且不发布 store 句柄时立即失败，返回 `foreign-shell` 错误码，不再空等 5 秒超时后给出不可执行的旧提示（8fb990b）。
- 深链仅在设置槽位仍为空时等待壳懒注册，槽位被占后立即拒绝，避免把外来壳误判为加载中的原生壳（8fb990b）。
- 补充外来设置壳立即失败与“注册但不发布 store 句柄”两条回归用例（compat / profiles）（8fb990b）。
- 修复 `tests/artifact.test.js` 硬编码包版本、导致每次版本号变更后 CI 失败的问题（改为校验 SemVer 形状）；发版脚本改为先升级版本、再构建与跑测试，让同类问题在发版流程内直接暴露。

### 文档

- README、`docs/DETAIL.md`、`docs/DETAIL.en.md` 与 `ANALYSIS.md` 对齐当前 UI：PromptCraft 命名、四行摘要卡与铅笔图标编辑、测试数量 10 个文件 / 118 用例、已知限制（外来设置壳导致右键深链无法自动定位）（021e62e）。
- 修正 README 配置节与详情文档「档位与设置」中的设置入口描述：改为「设置 → 通用」的「PromptCraft 设置」行与设置导航的「PromptCraft」分区，并说明侧栏设置入口始终可用（021e62e）。
- README 增加 Release 徽章（7e13a36）。

## [2.0.0] - 2026-11-30

重构自 v1.2.0。

### 新增

- 支持多个自定义档位，每个档位独立保存名称、模型、温度、推理档与提示词；默认档仍跟随当前会话模型、使用服务默认温度与最低可用推理档，内置提示词只读。
- 新增「PromptCraft」设置分区与「设置 → 通用」中的「PromptCraft 设置」行，支持下拉选择当前档位、`+` 新建自定义档、保存或放弃修改。
- 新增输入框右键「配置提示词」菜单直达设置页：等待懒注册的设置壳 store，无法定位时降级为“手动打开设置”的提示。
- Host 端新增流式聚合（`src/host/stream.js`），只接受正常停止与文本/推理块，空输出、截断、工具调用与超限均拒绝；新增 JSON 载荷解包与输出规范化。
- Host 端在结构校验失败时向模型发起一次自动修复请求，修复后仍不合规则返回结构错误，不写回半成品。
- 新增 `promptEnhancer/*` 命名空间错误码（如 `invalid-output`、`truncated`、`timeout`、`structure-mismatch`），并把 provider 的 `NO_ADAPTER` / `MISSING_CREDENTIAL` / `AUTH` / `MODEL_NOT_FOUND` 统一映射为 `unavailable`。
- 新增 esbuild 构建脚本（含 `--watch`），构建产物 `client.js` 提交入库，从 Git 安装无需本地构建。
- 新增 CI workflow（`pnpm check` → `pnpm test` → `pnpm build`）与 release workflow（校验 tag 与 `package.json` 版本一致、校验 `client.js` 无漂移、跑检查与测试、打包并发布 GitHub Release）。
- 新增本地发版脚本 `pnpm release`：构建 → 测试 → 更新版本 → 提交 `chore(release): vX.Y.Z` → 创建附注 tag → 推送 `main` 与 tag，支持 `--dry-run` / `--skip-tests` / `--no-push`。
- 测试扩展到 10 个测试文件 / 116 用例（host、remote、workflow、profiles、compat、settings-ui、composer-ui、cross-matrix、scenario-matrix、artifact）。

### 变更

- 重构自 v1.2.0，保留斜杠命令与结构化引用芯片、占位符校验、间隙写回与内联撤销等行为契约。
- 将单体设置页 `src/settings-page.js` 拆分为 `src/client/settings/` 下 8 个模块，原文件保留为 re-export shim；Host `index.js` 拆分出 `src/host/{errors,schema,stream,repair,payload,manifest}.js` 并保留原导出面。
- 中英双语字典合并为单一来源 `src/client/locale.js`；样式集中到唯一 `src/client/styles.js`，统一使用 `--dsw-alias-*` 主题令牌，并在 `prefers-reduced-motion` 下禁用动画。
- 设置页改为下拉选择档位 + 四行摘要卡 + 铅笔图标展开/收起编辑器 + 底部 sticky 操作栏。
- 插件显示名改为 PromptCraft，包名仍为 `@local/prompt-enhancer`。
- 插件图标使用扁平双色 SVG（`icon.svg`，无渐变与描边）。

### 修复

- 修复成功提示配色错误：`.dsh-pe-notice-ok` 由错误红 `--dsw-alias-state-error-primary` 改为成功色 `--dsw-alias-state-success-primary`，并补绿色边框、底色与对勾图标。
- 交互色统一改用 `--dsw-alias-*` 主题令牌（保留十六进制兜底），修复明暗主题下的一致性。

### 文档

- 新增 README、`ANALYSIS.md` 与 `docs/DETAIL.md` / `docs/DETAIL.en.md`（中英双语），记录安装方式、配置项、发版流程与重构对照。
