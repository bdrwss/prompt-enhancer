# 原插件分析报告与重构对照

原项目：`C:\Users\ASUS\Downloads\prompt-enhancer`（`@local/prompt-enhancer` v1.2.0）
新项目：本目录（`@local/prompt-enhancer` v2.0.0）

## 一、原插件结构

| 文件 | 职责 |
|---|---|
| `package.json` | 插件清单：`dsh.bundle.patch` + `dsh.client`（web 客户端注入列表） |
| `cordis.patch.yml` | 插入 `prompt-enhancer` 行 |
| `index.js` | Host 服务：`enhance` / `listModels` 两个 Remote、流式聚合、结构校验 + 一次自动修复、错误映射、Config schema |
| `remote.js` | Typert Remote 契约（zod 严格 codec + JSON Schema），Host 与客户端共用 |
| `src/profiles.js` | 默认档/自定义档解析、系统提示词、命令与引用保护协议 |
| `src/compat.js` | 配置兼容读取（volatile 句柄）、客户端能力探测 |
| `src/workflow.js` | 草稿结构读写、占位符生成与校验、芯片保真的间隙改写/回滚、撤销 |
| `src/settings-navigation.js` | 设置页深链（通过 shell 的 `openSection` action） |
| `src/settings-page.js` | **1042 行单体**：全部设置页 UI（locale 字典、样式、行/页/编辑器、注册逻辑） |
| `src/client.js` | 客户端入口：语言包、星光按钮、提示气泡、错误 Toast、槽位注册 |
| `src/vendor/typert-remote-info.js` | 从协议包 vendor 的 Remote 信息组装器 |
| `client.js` | esbuild 构建产物（压缩并提交入库） |
| `tests/*` | 7 个测试文件、85 个用例（host/remote/workflow/profiles/compat/settings-ui/artifact） |

## 二、优点（保留）

1. **架构清晰**：Host 业务 + 严格 Remote 契约 + 客户端纯 UI；`workflow.js` 的结构校验被 Host 预检和客户端写回双重复用。
2. **失败即拒绝（fail-closed）**：占位符缺失/重复/换序/编造、空输出、截断、工具调用全部拒绝写回，绝不产生半成品草稿；结构违规自动修复一次后仍失败则明确报错。
3. **芯片保真写回**：只重写引用之间的纯文本间隙，命令/引用节点不删除不重建，带哨兵守卫与逐段回滚。
4. **草稿保护**：请求期间编辑/换会话自动取消旧请求，旧结果不会覆盖新草稿；永不自动发送。
5. **隐私最小化**：只发送命令名、参数和引用标签/剪贴板文本，不发送附件与历史。
6. **兼容性防御**：`compat.js` 对 DSH 内部形状变化降级而不崩溃；每个 UI 面独立注册，单个槽位失效不影响星光按钮。
7. **测试完备**：85 个用例覆盖协议、流式、结构校验、UI 状态机、构建产物一致性。
8. **本地化与无障碍基础**：中英双语、aria 属性、焦点环、`prefers-reduced-motion`。

## 三、缺点（解决）

| # | 问题 | 重构解决 |
|---|---|---|
| 1 | `src/settings-page.js` 为 1042 行单体，字典、样式、组件、注册逻辑混在一起 | 拆分为 `src/client/settings/` 下 8 个模块（page/row/editors/register/models/hooks/draft-store/helpers），`src/settings-page.js` 变为 9 行稳定 re-export shim |
| 2 | 样式散落两处（按钮内联 `<style>` + 设置页 `STYLES` 常量），难以维护、易漂移 | 集中为唯一 `src/client/styles.js`，两个 UI 面共用 |
| 3 | 语言包重复：`src/client.js` 里 zh/en 与 `settings-page.js` 里 settingsZh/settingsEn 两套字典 | 合并为单一 `src/client/locale.js`（含新增 `applied` 等键） |
| 4 | **配色 bug**：`.dsh-pe-notice-ok`（成功提示）用了错误红 `--dsw-alias-state-error-primary` | 改用主题令牌 `--dsw-alias-state-success-primary`，并配绿色边框/底色与对勾图标 |
| 5 | 大量硬编码十六进制色（#2563eb、#dc2626、#d1d5db…）依赖 color-mix 兜底，主题一致性差 | 交互色全面改回 `--dsw-alias-*` 令牌（通过运行时 `Theme.listTokens` 核验），仅插画（星光渐变）保留固定色 |
| 6 | UI 朴素：无成功反馈、Toast 无图标、设置页平面、按钮无状态色 | 见“美化清单” |
| 7 | Host `index.js` 381 行混合职责（错误/流式/修复/清单/服务类） | 拆分为 `src/host/{errors,schema,stream,repair,payload,manifest}.js`，`index.js` 保留全部导出兼容面 |
| 8 | 构建产物 `client.js` 手工重建容易遗忘；无 watch | `scripts/build.mjs` 支持 `--watch`；artifact 测试保证产物与源码逐字节一致 |
| 9 | 缺少 README/分析文档 | 新增 `README.md` 与本文件 |

## 四、美化清单（UI）

- **星光按钮**：渐变星光图标（蓝→紫），悬停放大旋转 + 品牌色光晕，忙碌态为旋转加载环（悬停变红提示可取消），撤销态为成功绿回退图标。
- **提示气泡**：毛玻璃底、指向锚点的箭头、淡入动画。
- **Toast**：成功/错误双态，左侧状态图标 + 彩色描边，底部滑入动画，悬停/聚焦暂停自动关闭，成功提示引导“点击 ✦ 可撤销”。
- **设置页**：标题旁渐变图标块；面板卡片化（圆角 + 柔和阴影）；档位选择器自定义下拉箭头、悬停高亮；`+` 按钮品牌色描边与光晕；未保存/新档状态用琥珀色药丸徽章；保存按钮渐变主色；成功/警告/错误通知带图标（成功为绿色）；加载态为旋转指示；编辑器展开淡入；提示词输入带字数统计；窄屏响应式单列布局。
- **动效克制**：全部过渡 0.1–0.22s，`prefers-reduced-motion` 下全部禁用。

## 五、测试策略

- 原有 7 个测试文件全部保留：`workflow/profiles/remote/compat/host` 因导出面不变**零改动**；`settings-ui` 仅更新样式子串断言（对应新样式表）与成功色断言；`artifact` 仅更新版本号断言。
- 新增 `tests/composer-ui.test.js`（6 个用例）：可见性、成功 Toast 与撤销态、撤销恢复并关闭成功 Toast、错误键映射、请求失败兜底、忙碌取消与取消确认。

## 六、UX 评审与修正

经独立 UI/UX 子代理评审（对照当前 DSH 宿主真实令牌与组件样式）后，已修复：

- **高**：强调色由 `--dsw-alias-brand-primary`（宿主中解析为墨色）改为 `--dsw-alias-link`/`--dsw-alias-state-business-primary`；Toast 自动消失不再抢夺输入焦点（仅点 ✕ 才回焦）；撤销后同步关闭“点击 ✦ 可撤销”成功 Toast。
- **中**：浮层改用 `--dsw-alias-tooltip-bg/-label`、`--dsw-alias-toast-bg/-label`（暗底白字，与宿主一致）；圆角/阴影改用字面值与令牌兜底；设置行悬停用 `--dsw-alias-interactive-bg-hover`；“详情”入口改为可聚焦的铅笔图标按钮（摘要卡收起时显示，展开后同一位置切换为收起）；焦点环跟随 `--dsw-focus-ring-color` 并受宿主指针模态抑制；表单错误按字段加 `aria-invalid`/`aria-describedby`；主按钮渐变两端全部令牌化；成功/警告/错误文字色经 `color-mix` 加深以满足对比度。
- **低**：命中区用 `::before` 扩大、禁用 `+` 按钮的 aria-label 带原因、取消/不可用点击均有 Toast 反馈、hover 提示延迟 400ms 且滚动时隐藏、字符计数 12/18、`prefers-reduced-motion` 下加载动画降速而非停止、断点对齐宿主 767px。

## 七、安装

新项目与原插件同名同 id（`@local/prompt-enhancer` / `prompt-enhancer`），安装到配置后即**原位替换**原版本；所有行为保持向后兼容（默认档行为、配置形状、槽位与右键菜单不变）。
