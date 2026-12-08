# PrismReel — 技术选型与架构设计文档

> 本文档基于 [background.md](./background.md) 确立的项目边界与战略目标编写，作为 **Phase 1（纯净开源桌面端）** 的技术选型与架构实施真相源。
> 工程架构延续自已验证的开源 Electron Monorepo 模板 `electrolyte`，渲染端沿用 `ly-rsbuild-spa`（Rsbuild + Vue 3 + TS）工程体系。配套执行计划见 [init-plan.md](./init-plan.md)，本地 SQLite 与模型密钥方案见 [storage-and-models.md](./storage-and-models.md)。

---

## 1. 选型总原则与环境基线

### 1.1 硬性约束（继承自 `background.md`）

1. **100% 纯净开源本地优先**：所有渲染、音频分析、视频合成导出均在用户本地完成；AI 导演采用 **BYOK**（用户自备 API Key 或连接本地 Ollama），绝不混入商业计费、用户账号、私有密钥或云端商业服务代码。
2. **零外部环境依赖**：用户双击安装包即用，严禁依赖外部 PostgreSQL / Docker / 用户手工安装 FFmpeg。
3. **完全可自定义的构建与进程体系**：使用 `scripts/dev.mjs` 编排桌面开发，使用 `scripts/package.mjs` 编排编译与打包。主进程与 Agent 一起编译，预加载脚本和渲染端各自使用所属包的构建命令。
4. **渲染层框架无关**：动效引擎、WebGL Shader 注册表与音频信号管线全部用纯 TypeScript 实现，严禁与 Vue 响应式或组件生命周期耦合。

### 1.2 开发环境基线（已与本机及参考模板对齐）

| 工具            | 基线要求                     | 本机实测   | 说明                                                               |
| --------------- | ---------------------------- | ---------- | ------------------------------------------------------------------ |
| **Node.js**     | `>= 24.0.0`                  | `v24.23.0` | 匹配最新 Electron 45+ / Rsbuild / Mastra 运行时                    |
| **pnpm**        | `>= 12.0.0`                  | `12.26.0`  | Monorepo Workspace 统一管理                                        |
| **TypeScript**  | **`6.0.3`（固定 6.0 版本）** | `6.0.3`    | 全仓 strict 模式；兼容 `typescript-eslint 8.59+` 与 `vue-tsc 3.3+` |
| **系统 FFmpeg** | 不要求                       | 未安装     | 内置 `ffmpeg-static` 实现零门槛开发与全平台分发                    |

---

## 2. 核心技术栈总览与决策对比

| 领域                    | 确定选型                                                                                                                            | 参考版本                                       | 否决 / 暂定方案                                     | 核心决策理由                                                                                                                                                                  |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------- | --------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Monorepo 与流程编排** | `pnpm 12+ workspace` + 自定义 `scripts/*.mjs`（参考 `electrolyte`）                                                                 | `pnpm >= 12`                                   | `electron-vite` / 重型元框架                        | 各子包独立编译、`extraResources` 聚合打包，开发与构建流程 100% 透明可定制，零黑盒约束                                                                                         |
| **桌面容器与打包**      | `Electron` + `tsc` + `tsc-alias` + `electron-builder`                                                                               | `electron ^45.6`、`electron-builder ^26.18`    | Tauri / Electron Forge                              | 锁定跨平台一致 Chromium 内核；`apps/main` 独立编译并用 `electron-builder` 统一打包 Win (`.exe`) / macOS (`.dmg`)                                                              |
| **Preload 桥接层**      | 独立包 `packages/preload`（`tsc` 声明 + esbuild 单文件）                                                                            | 随 Electron 对齐                               | 混在主进程源码中                                    | 将共享常量打入沙箱可加载的 CommonJS 文件，经 `contextBridge` 暴露窗口、存储及事件接口，并透传 `MessagePort`                                                                   |
| **渲染进程前端构建**    | **`Rsbuild 2` + `Vue 3.5` + `TypeScript` + `Pinia 4`**（参考 `ly-rsbuild-spa`）                                                     | `@rsbuild/core ^2.3`、`vue ^3.5`、`pinia ^4.1` | Vite / `electron-vite`                              | 复用个人成熟 Rsbuild + Rspack 构建体系（极速冷启与 HMR、`unplugin-auto-import`、`unplugin-vue-components`、`@rsbuild/plugin-sass`）；`apps/renderer` 可脱离 Electron 独立调试 |
| **UI 框架与样式**       | **不引入第三方 UI 组件库**；自研轻量基础组件（`base-scrollbar` / `base-select` / `base-dialog` 等）+ **SCSS + CSS Variables + BEM** | `sass ^1.108`、`@lucide/vue`（按需）           | Element Plus / Naive UI 等重型组件库                | 彻底消除第三方样式穿透与深浅主题覆盖包袱，按需参考成熟交互语义沉淀自有极简底座，保持打包体积极致轻快                                                                          |
| **底层动效与渲染内核**  | 纯 TS **Hybrid 渲染管线**：`OGL` (WebGL2 GLSL) + `Canvas 2D`                                                                        | `ogl ^1.0`                                     | 纯 Three.js / 纯 DOM CSS / Remotion                 | `OGL` 极轻（~30KB）、贴近原生 WebGL2、无 GC 抖动，契合 `vue-bits` / `reactbits` 级 Shader 背景；前景排版/歌词/频谱/黑胶用 `Canvas 2D` 保证中文字体与矢量精度                  |
| **音频分析与回放**      | `Web Audio API` + **Web Worker 离线 STFT/FFT & Beat 检测**                                                                          | 浏览器原生 + 纯 TS DSP                         | 仅用实时 `AnalyserNode`                             | 离线预计算 60Hz 频谱与鼓点时间轴，确保实时预览、拖动进度条、离线导出三者逐帧 **100% 确定性一致**                                                                              |
| **视频合成导出**        | 确定性 `renderAt(t)` → 二进制零拷贝通道 → **本地 `FFmpeg` (`ffmpeg-static`)**（后续叠加 `WebCodecs` 加速）                          | `ffmpeg-static ^5.3`                           | 仅 `MediaRecorder` 实时录屏 / 浏览器 WASM FFmpeg    | 彻底摆脱实时录屏掉帧与内存墙；原生输出 `yuv420p` 1080p/4K 60fps 无水印 MP4，全平台秒播                                                                                        |
| **跨进程共享层**        | 独立包 `packages/shared`（`constants` + `types` 双 barrel 导出）                                                                    | 纯 TS 零运行时依赖                             | 各端各自维护重复类型                                | 与 `electrolyte` 一致，`constants/` 与 `types/` 严格收口为跨进程唯一常量与类型真相源                                                                                          |
| **AI 导演编排**         | `apps/main/src/agent/`（`@mastra/core` 跑于 Electron `UtilityProcess`）                                                             | `@mastra/core ^1.x`                            | 额外拆独立子包 + 引入 `tsdown`                      | 随 `apps/main` 统一 `tsc` 编译至 `dist/agent/worker.js`，无需多余构建器；运行时仍由 `utilityProcess.fork` 独立进程隔离，支持 BYOK 动态路由                                    |
| **本地配置与密钥存储**  | Electron `safeStorage`（加密 BYOK Key）+ **Node 24 内置 `node:sqlite`**（`prism-reel.db`）+ `electron-store`（首帧轻量偏好）        | 零外部数据库、零原生编译依赖                   | PostgreSQL / `better-sqlite3` 原生编译 / 明文存 Key | 双击即用零配置；Electron 45 内置 `node:sqlite` 无 `electron-rebuild` 风险，敏感 API Key 经系统级安全存储加密落库（详见 [storage-and-models.md](./storage-and-models.md)）     |
| **代码规范与测试**      | `ESLint 10 (Flat Config)` + `Prettier 3` + `Husky` + `lint-staged` + `Commitlint` + **`Rstest` (`@rstest/core`)**                   | `eslint ^10.4`、`@rstest/core ^0.12`           | Jest / 多套测试框架混用                             | 延续 `electrolyte` 的 ESLint 10 + Git Hook 纪律，以及 `ly-rsbuild-spa` 的 Rstest 原生测试体验（复用 Rsbuild 配置且原生支持 Node 包单测）                                      |

---

## 3. 总体架构与进程隔离拓扑

PrismReel 采用 **四包 Monorepo + 四执行域物理隔离** 架构：

```mermaid
flowchart TB
    Shared["packages/shared (constants + types 双 barrel 导出)"]
    Preload["packages/preload (窗口、主题等业务 API 与 MessagePort 安全透传)"]

    subgraph RendererApp["apps/renderer (Rsbuild 2 + Vue 3 + TS)"]
        UI["Vue 3 + Pinia UI (低频状态 / 12fps 节流时间读数)"]
        Engine["纯 TS RenderEngine (非响应式 rAF / WebGL2 OGL + Canvas 2D)"]
        AudioWorker["Web Worker (离线 FFT / 频段能量 / Beat 鼓点提取)"]
    end

    subgraph MainApp["apps/main (Electron Main Process + electron-builder)"]
        WindowMgr["WindowManager (暗黑底色 + ready-to-show)"]
        StoreSvc["StoreService (electron-store 本地持久化) + SecretStore (safeStorage)"]
        ExportHost["ExportHost (背压帧队列 + FFmpeg 子进程管理)"]
        AgentBroker["AgentBridge (apps/main/src/agent/bridge.ts 懒启动 + MessageChannelMain)"]
    end

    subgraph AgentWorker["Agent UtilityProcess (apps/main/src/agent/worker.ts - 按需懒启动)"]
        Mastra["Mastra Director Agent (BYOK 动态路由 + Structured Output)"]
        LocalStore["本地零配置存储 (Step 0 JSON / 后续按需 SQLite)"]
    end

    FFmpeg["FFmpeg Child Process (ffmpeg-static / 自定义路径)"]

    Shared --> MainApp
    Shared --> RendererApp
    Shared --> Preload

    UI -- "低频场景参数 / 指令" --> Engine
    Engine -- "12fps 节流状态快照" --> UI
    Engine <-- "Transferable Float32Array" --> AudioWorker

    RendererApp <-- "控制面 IPC" --> Preload
    Preload <-- "控制面 IPC" --> MainApp

    RendererApp -. "MessagePort 零拷贝 Transferable RGBA 帧 + 背压 ACK" .-> ExportHost
    ExportHost -- "stdin pipe rawvideo + 音频混流" --> FFmpeg

    AgentBroker -- "utilityProcess.fork + 传递 port1" --> AgentWorker
    RendererApp -. "MessagePort 直连流式对话与 ScenePatch" .-> Mastra
    Mastra --> LocalStore
    StoreSvc -. "按需经 parentPort 下发当前解密凭据 (仅驻内存)" .-> AgentBroker
```

### 3.1 硬性依赖与解耦边界

- **单向依赖红线**：
  - `apps/main` → `packages/shared`、`packages/preload`
  - `apps/renderer` → `packages/shared`
  - `packages/preload` → `packages/shared`
  - **严禁** `apps/main` 与 `apps/renderer` 互相直接 import 源码；`apps/main/src/agent/worker.ts` 保持纯 Node `UtilityProcess` 运行时，禁止引入 `electron`。
- **打包聚合方式（延续 `electrolyte` 模式）**：
  - `apps/main/electron-builder.base.yml` 通过 `extraResources` 将构建完成的 `packages/preload/dist` 与 `apps/renderer/dist` 聚合到 `process.resourcesPath` 下的 `preload/` 与 `renderer/` 目录；
  - `apps/main/src/agent/worker.ts` 随 `apps/main` 统一编译至 `dist/agent/worker.js`，开发态与打包态均通过相对 `dist` 路径直接 `utilityProcess.fork()` 启动。
- **渲染内核零框架污染**：`apps/renderer/src/engine/**` 目录下**严禁 import `vue` / `pinia` / `vue-router`**（将在 `eslint.config.mjs` 中配置 `no-restricted-imports` 强制拦截）。

---

## 4. `ly-rsbuild-spa` 接入 Electron 的关键适配点

`apps/renderer` 继承 `ly-rsbuild-spa` 的 Rsbuild 2 工程体系时，需做以下 4 项针对桌面端（Electron）的定向裁剪与适配：

| 配置项                        | `ly-rsbuild-spa`（纯 Web SPA）                               | `PrismReel apps/renderer`（Electron 渲染端）                                                                | 原因说明                                                                                                                  |
| ----------------------------- | ------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| **`output.assetPrefix`**      | `'/'`                                                        | 开发态 `'/'`；生产态 **`'./'`**                                                                             | Electron 打包后通过 `window.loadFile(PROD_INDEX_PATH)` 以 `file://` 协议加载本地文件，绝对路径 `/` 会导致 JS/CSS 资源 404 |
| **离线 SW / 版本轮询 / Gzip** | 启用 `build/runtime/offline`、`version`、`CompressionPlugin` | **全部移除**                                                                                                | 本地桌面包无需浏览器 Service Worker 离线缓存和服务端 `.gz` 预压缩，避免在 `file://` 协议下报错并缩短构建时间              |
| **`server.open`**             | `true`（自动弹系统浏览器）                                   | **`false`**（启动开发服务后由 Electron 加载页面）                                                           | `pnpm dev` 等 Rsbuild 页面就绪后启动 Electron                                                                             |
| **路由模式**                  | Web History                                                  | **Hash 路由**（`createWebHashHistory`）或单工作台视图                                                       | 兼容 Electron `loadFile(..., { hash })` 协议，刷新页面不会白屏                                                            |
| **Web Worker 与 GLSL**        | 标准配置                                                     | Rspack 原生支持 `new Worker(new URL('./analyzer.worker.ts', import.meta.url))` 与 `.glsl` / `?raw` 文本导入 | 保障音频离线分析 Worker 与 GLSL Shader 模块化开发零障碍                                                                   |

---

## 5. 四大核心子系统技术方案

### 5.1 确定性混合渲染内核（Hybrid Render Engine）

1. **纯函数渲染入口**：
   ```ts
   renderAt(timeSec: number, audioFrame: AudioFrame, scene: SceneSpec): void
   ```
   所有动画相位、粒子轨迹（固定随机种子）、黑胶旋转、歌词扫光、弹簧位移必须完全由 `(timeSec, audioFrame, scene)` 决定，绝不依赖 `Date.now()` 或帧间累加状态。
2. **双层合成管线（`OGL` WebGL2 + `Canvas 2D`）**：
   - **背景特效层（WebGL2 / `OGL`）**：负责极光流体、液态光晕、棱镜折射、粒子场、音频网格等高视觉冲击力 Shader，统一托管于自有纯净 `ShaderRegistry`（严禁搬运任何付费 Pro 源码）。
   - **前景精排层（`Canvas 2D`）**：主画布按目标导出分辨率（如 `1920x1080` / `1080x1920`，舞台视口通过 CSS 等比缩放）先 `drawImage(webglCanvas)` 再叠加中文字体排版、歌词进度扫光、黑胶/频谱与动态图表。
3. **非响应式 60fps 驱动循环**：
   - `RenderController` 内部用普通 JS 对象持有 `currentTime`、`isPlaying`、`sceneSnapshot`、`audioAnalysis`，通过 `requestAnimationFrame` 直接渲染，绝不触发 Vue 响应式重绘；
   - 按 `~80ms`（约 12fps）节流回调给 Pinia Store，仅刷新 UI 进度条与时间文本。

### 5.2 离线音频分析与节拍引擎（Audio Worker）

1. 用户导入 MP3 / WAV / FLAC 后，经 `AudioContext.decodeAudioData` 解码为 PCM，以 `Transferable Float32Array` 零拷贝送入 `analyzer.worker.ts`。
2. Worker 按 `60Hz` 固定步长离线提取：64 段对数频谱、`bass` / `mid` / `treble` / `rms` 能量包络、基于谱通量（Spectral Flux）的 `beats: number[]` 鼓点数组与估算 `bpm`。
3. 未导入音频时，内置 120 BPM 确定性程序合成节拍轨与配套频谱数据，确保**启动即播、3 秒出片**。

### 5.3 零拷贝 + 背压控制的 FFmpeg 导出管线

- **Step 0 & v0.1 主力路线（稳定优先：RGBA 零拷贝管道 + FFmpeg `libx264`）**：
  1. `apps/main` 启动 `ffmpeg-static` 子进程：
     - 视频输入：`-f rawvideo -pix_fmt rgba -s {W}x{H} -r {fps} -i pipe:0`
     - 音频输入：`-i {audioFilePath} -shortest`（内置合成音频在导出前先由 `OfflineAudioContext` 离线渲染为临时 WAV）
     - 输出编码：`-c:v libx264 -preset medium -crf 18 -pix_fmt yuv420p -c:a aac -b:a 192k -movflags +faststart`
  2. **背压控制（Credit Window = 3 帧）**：Renderer 按精确 $t_k = k / \text{fps}$ 渲染并提取 `Uint8Array`，通过 `MessagePort` 以 Transferable (`[buffer]`) 零拷贝发给 Main；Main 写入 `ffmpeg.stdin` 并等待 `drain` 后回发 `ack(seq)` 归还额度。1080p 常驻帧缓冲严格锁在 `~25MB` 以内，杜绝 OOM，且支持随时一键取消与子进程干净回收。
- **v0.1+ 性能加速路线（可选增强：WebCodecs 硬编直封）**：
  - 探测 `VideoEncoder.isConfigSupported` 可用时，GPU 硬编 H.264 码流经 `MessagePort` 直传 FFmpeg `-c:v copy` 封装，不可用自动回退主力路线。
- **跨平台打包规范**：
  - `electron-builder.base.yml` 配置 `asarUnpack: ['**/ffmpeg-static/**']`；
  - `apps/main` 提供 `resolveFfmpegPath()` 统一处理 `app.isPackaged` 时的 `app.asar → app.asar.unpacked` 路径替换，并支持用户在设置中覆盖自定义本机 FFmpeg 路径。

### 5.4 AI 导演独立进程（`apps/main/src/agent/` + Mastra `UtilityProcess`）

1. **懒启动与直连通道**：软件冷启动时不拉起导演进程；用户首次打开 AI 导演面板时，`apps/main/src/agent/bridge.ts` 才调用 `utilityProcess.fork(getAgentWorkerPath())` 并通过 `MessageChannelMain` 建立 `Renderer ↔ Agent Worker` 直连 `MessagePort`。
2. **BYOK 密钥安全**：用户配置的 API Key 经 `apps/main` 的 `safeStorage.encryptString()` 加密保存，绝不明文落盘或进渲染进程 `localStorage`；发起会话时仅由 `apps/main` 通过 `parentPort` 将当前解密凭据注入 Agent 进程内存。
3. **动态多模型路由 + Zod 结构化输出**：
   - Mastra `Agent` 动态 `model` 路由覆盖 **DeepSeek / OpenAI / Anthropic / 自定义 OpenAI-Compatible / 本地 Ollama**；
   - `structuredOutput` 直接绑定 `packages/shared` 的 `ScenePatchSchema`，Renderer 侧再做一次 `safeParse` 兜底校验后热更新画布，并自动压入撤销栈（Undo）。
4. **本地存储演进**：主进程已通过 Electron 45 内置 Node 24 `node:sqlite`（`userData/prism-reel.db`）落地结构化存储与 `ai_models` 表（详见 [storage-and-models.md](./storage-and-models.md)）；后续本地项目记录与多轮会话记忆可直接在同一数据库上增量迁移扩展。

---

## 6. 关键技术风险与应对预案

| 风险点                                           | 触发场景                                                                 | 应对策略                                                                                                                   |
| ------------------------------------------------ | ------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------- |
| **Rsbuild 产物在 Electron `file://` 下资源 404** | `assetPrefix` 错配为 `'/'` 或保留了 Web Service Worker                   | 生产配置强制 `assetPrefix: './'`、移除 SW 与 gzip 插件、路由使用 Hash 模式，Step 0.6 打包冒烟实测验证                      |
| **导出高分辨率视频内存暴涨（OOM）**              | 渲染快于编码，帧数据在进程间无限堆积                                     | 强制实施 **Credit Window 背压协议（3 帧窗口）+ Transferable 零拷贝**，内存恒定                                             |
| **打包后 `ffmpeg-static` 路径找不到**            | `asar` 内二进制不可执行或解包路径偏差                                    | `ffmpeg-static` 走 `asarUnpack` + `app.asar → app.asar.unpacked` 路径替换；Step 0.6 本地解包运行 `.exe` 实测               |
| **Electron 渲染卡顿**                            | 60fps `currentTime` 或频谱进入 Vue 响应式 / 画布上滥用 `backdrop-filter` | ESLint 强制隔离 `engine/**` 零 Vue 依赖；UI 状态 12fps 节流；画布上方禁止大面积毛玻璃滤镜                                  |
| **pnpm workspace 依赖未打入 Electron 包**        | `apps/main` 缺少显式运行时依赖声明或 workspace 产物未构建                | `pnpm package` 按 `shared → preload → renderer → main` 顺序编译并打包。`apps/main/package.json` 显式声明主进程的运行时依赖 |
