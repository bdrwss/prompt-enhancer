# @local/prompt-enhancer

DSH 插件：在输入框右侧提供“增强提示词”星光按钮。保留斜杠命令与结构化引用芯片的前提下润色草稿，支持多个自定义模型/提示词档位、右键直达配置、内联撤销；绝不自动发送。重构自 v1.2.0，保留全部行为与测试契约，修复配色 bug 并全面美化 UI。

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
    settings/            设置行/页面/编辑器/模型目录/草稿存储/注册
  vendor/                typert-remote-info（vendor 自协议包）
client.js                esbuild 构建产物（由 scripts/build.mjs 生成）
tests/                   8 个测试文件（host/remote/workflow/profiles/compat/settings-ui/composer-ui/artifact）
docs/                    详情文档（zh/en）
icon.png                 插件图标
```

## 开发

```bash
pnpm install
pnpm run check        # node --check 全部源文件
pnpm test             # node --test 全部测试
pnpm run build        # 构建 client.js（提交前必须运行）
pnpm run build:watch  # 监听构建
```

构建产物 `client.js` 提交入库，`artifact.test.js` 会用 esbuild 内存构建并逐字节比对，防止产物与源码漂移。

## 安装

本插件与原版同名同 id（`@local/prompt-enhancer` / `prompt-enhancer`）。在 DSH 中通过 **插件 → 添加插件** 选择本目录安装，或由管理员用 `install_bundle` 安装本目录；若配置中已安装旧版，会原位替换。

## 配置

- 默认档：跟随会话模型、服务默认温度、最低推理档、内置提示词（只读）。
- 自定义档：名称、模型、温度、推理档、提示词独立保存；插件自动附加命令/引用占位符保护协议。
- 通过 `cordis.patch.yml` 可覆盖 `maxInputBytes` / `maxOutputTokens` / `maxOutputBytes` / `timeoutMs` 等参数。

详见 [docs/DETAIL.md](docs/DETAIL.md)（中文）与 [docs/DETAIL.en.md](docs/DETAIL.en.md)（英文）。
