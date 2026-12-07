# PrismReel — 开发与架构指南

> 项目背景与战略红线见 [docs/background.md](./docs/background.md)，技术选型见 [docs/tech-stack.md](./docs/tech-stack.md)，初始化与 Step 0 实施计划见 [docs/init-plan.md](./docs/init-plan.md)。

## 1. 技术栈基线

| 领域 | 选型 | 备注 |
| --- | --- | --- |
| 包管理 | `pnpm 12+` workspace | 自定义 `scripts/*.mjs` 编排，不使用 `electron-vite` |
| 运行时 | **Node.js `24+` (LTS)** | `.nvmrc` 锁定 `24` |
| 语言 | **TypeScript `6.0.3`（固定 6.0 版本，strict）** | 全仓统一类型基线 |
| 桌面容器 | `Electron 45+` + `tsc` + `tsc-alias` + `electron-builder 26` | 承袭 `electrolyte` 多进程拆分 |
| 渲染端前端 | `Rsbuild 2` + `Vue 3.5` + `Pinia 4` + `SCSS` | 承袭 `ly-rsbuild-spa`；UI 组件库暂定 |
| 渲染内核 | 纯 TS `OGL` (WebGL2 GLSL) + `Canvas 2D` + `Web Audio` | 框架无关，确定性 `renderAt(t)` |
| AI 导演 | `@mastra/core`（独立 `apps/agent`，运行于 `UtilityProcess`） | BYOK 多模型路由 + Zod 结构化输出 |
| 共享契约 | `packages/shared`（`Zod v4` + TS 类型 + 协议常量） | 跨应用唯一真相源 |
| 质量与测试 | `ESLint 10` + `Prettier 3` + `Husky` + `Commitlint` + `Rstest` | Conventional Commits |

## 2. 目录结构

```text
prism-reel/
├── apps/
│   ├── main/          # Electron 主进程与 electron-builder 打包配置
│   ├── renderer/      # Rsbuild + Vue 3 工作台 + 纯 TS 动效渲染内核 (src/engine/)
│   └── agent/         # 独立 Mastra AI 导演进程 (UtilityProcess)
├── packages/
│   ├── preload/       # Electron Preload 安全桥接包 (contextBridge + MessagePort)
│   └── shared/        # 跨应用 Zod Schema、类型与协议常量
├── scripts/           # 自定义开发启动、5 阶段构建与环境检查脚本
└── docs/              # 背景、选型与实施计划文档
```

## 3. 常用命令

```bash
pnpm install           # 安装全仓依赖
pnpm dev               # 启动开发环境（Rsbuild Renderer -> 构建依赖包 -> 启动 Electron）
pnpm dev:renderer      # 仅启动 Renderer (Rsbuild, port 3166)
pnpm dev:main          # 仅启动 Electron 主进程
pnpm build             # 生产环境 5 阶段全量构建 (shared -> preload -> agent -> renderer -> main)
pnpm build:test        # 测试环境全量构建
pnpm pack:unpack       # 本地解包构建 (electron-builder --dir) 冒烟测试
pnpm typecheck         # 全仓 TypeScript 类型检查
pnpm test              # 运行全仓 Rstest 单元测试
pnpm lint              # ESLint 架构边界与语法检查
pnpm format            # Prettier 格式化
pnpm clean             # 清理所有 dist / node_modules / lock
```

## 4. 硬性红线（绝对不妥协）

### 4.1 开源与安全红线
- 本仓库为 **100% 纯净公开开源桌面端**，严禁混入商业计费、用户账号、私有付费 API Key 或云端服务端代码。
- BYOK API Key 必须经 Electron 主进程 `safeStorage` 加密存储，绝不明文落盘或写入渲染进程 `localStorage`。
- 严禁直接搬运任何付费 Pro 特效或 Shader 源码，所有特效沉淀至自有纯净注册表。

### 4.2 依赖边界红线（ESLint 强拦截）
- 只允许单向依赖：`apps/* → @prism-reel/shared`、`@prism-reel/preload → @prism-reel/shared`（`apps/main` 另引用 `@prism-reel/preload` 构建产物）。
- 严禁 `apps/main`、`apps/renderer`、`apps/agent` 互相直接 import 源码。
- `apps/renderer/src/engine/**` 必须保持框架无关纯 TS，严禁引入 `vue`、`pinia`、`vue-router` 或 `electron`。

### 4.3 Electron 丝滑性能 5 条铁律
1. **极致进程隔离**：AI 导演跑 `UtilityProcess`、FFmpeg 跑子进程、音频 FFT/Beat 离线分析跑 Web Worker。
2. **严禁 Vue 响应式进 60fps 循环**：`currentTime`、频谱数组走普通 JS 对象 + `requestAnimationFrame` 直喂画布；UI 进度条按 10~15fps 节流同步。
3. **二进制零拷贝 + 背压**：导出帧严禁 Base64 / JSON IPC，必须用 Transferable `ArrayBuffer` 经 `MessagePort` 直传，并实行 Credit Window 背压（2~4 帧）。
4. **冷启动零白屏与懒加载**：窗口预设暗黑背景 `#09090d` + `ready-to-show`；`apps/agent`、专家模块与重型 Shader 全部按需懒加载。
5. **克制 GPU 合成层开销**：严禁在 60fps WebGL 画布上方大面积叠加多层 `backdrop-filter: blur()`。

### 4.4 编码原则
- 不使用 `any`；不使用 `enum`（改用字面量联合类型）；Vue 3 仅使用 `<script setup lang="ts">` Composition API。
- 不在 `apps/main/src/main.ts` 内编写业务 IPC，所有 IPC 按模块拆分在 `apps/main/src/ipc/`。
- 注释解释 WHY 而非 WHAT；完成改动后自查：资源关闭、空值容错、快速连续操作、错误提示、无残留调试日志。
