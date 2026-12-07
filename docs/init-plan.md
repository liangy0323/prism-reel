# PrismReel — 项目初始化与 Step 0 闭环实施计划

> 本文档对应 [tech-stack.md](./tech-stack.md) 的落地执行手册，工程结构全面对齐 `electrolyte`（自定义 Electron Monorepo）与 `ly-rsbuild-spa`（Rsbuild 2 + Vue 3 + TS），目标在 **2~3 天内** 干净完成骨架搭建并打通 **渲染导出** 与 **AI 导演进程通信** 两条核心高风险链路。

---

## 1. 阶段划分与验收标准（DoD）

| 里程碑 | 预计耗时 | 核心交付物 | 验收标准（Definition of Done） |
| --- | --- | --- | --- |
| **M0A：Monorepo 工程骨架** | 0.5 天 | 根配置、`AGENTS.md`、`rules/`、`scripts/`、`packages/shared`、`packages/preload`、`apps/main`、`apps/renderer`、`apps/agent` | `pnpm install`、`pnpm lint`、`pnpm typecheck`、`pnpm test`、`pnpm dev` 全部零报错跑通；Electron 暗黑窗口秒开无白屏，Rsbuild HMR 正常 |
| **M0B：Step 0 双核心闭环 POC** | 2 天 | 1) 确定性渲染 + FFmpeg 管道导出闭环<br>2) Mastra `UtilityProcess` 流式驱动画布热更新<br>3) 本地 `electron-builder` 解包运行冒烟测试 | 1) 一键导出 **10 秒 1080p 60fps 带音频无水印 MP4**，实测播放音画同步且内存平稳<br>2) AI 导演（支持 Mock 与真实 BYOK）输出合法 `ScenePatch` 实时热更新画布且可撤销<br>3) 解包后的独立 `.exe` 正常运行，FFmpeg 导出与 Agent 懒启动全部生效 |

---

## 2. Monorepo 目标目录结构（对齐 `electrolyte` + `ly-rsbuild-spa`）

```text
prism-reel/
├── .github/
│   └── workflows/
│       ├── ci.yml                         # lint + typecheck + test
│       └── release.yml                    # Tag 触发 Win/Mac 矩阵打包发布 Releases (Step 0.6 建模板)
├── .husky/
│   ├── pre-commit                         # lint-staged
│   └── commit-msg                         # commitlint
├── docs/
│   ├── background.md                      # 项目背景与战略红线（真相源）
│   ├── tech-stack.md                      # 技术选型与架构设计文档
│   └── init-plan.md                       # 本文档：初始化与 Step 0 计划
├── rules/                                 # 按技术栈拆分的编码规范（精选适配自 electrolyte/rules + 渲染性能铁律）
│   ├── directory.md
│   ├── electron.md
│   ├── monorepo.md
│   ├── naming.md
│   ├── pinia.md
│   ├── render-engine.md                   # PrismReel 专属：确定性 renderAt(t) 与 5 条性能铁律
│   ├── security.md
│   ├── typescript.md
│   └── vue3.md
├── scripts/                               # 完全自定义的 Node 开发/构建编排脚本（参考 electrolyte/scripts）
│   ├── check-env.mjs                      # 校验 Node >= 24 与 pnpm >= 12
│   ├── dev.mjs                            # 一键拉起 Rsbuild dev -> 构建 shared/preload/agent -> 启动 Electron
│   ├── build.base.mjs                     # 统一 5 阶段有序构建：shared -> preload -> agent -> renderer -> main
│   ├── build.prod.mjs
│   ├── build.test.mjs
│   ├── clean.mjs
│   └── install-electron.mjs
├── packages/
│   ├── shared/                            # 跨应用唯一真相源（Zod v4 Schema + TS 类型 + 协议常量）
│   │   ├── package.json
│   │   ├── tsconfig.json
│   │   └── src/
│   │       ├── index.ts
│   │       ├── constants/
│   │       │   └── ipc-channels.ts        # IPC 通道常量与默认主题背景色
│   │       ├── schemas/
│   │       │   ├── scene.ts               # SceneSpec / ScenePatch / Theme / AspectRatio
│   │       │   ├── audio.ts               # AudioTrackMeta / BeatMarker
│   │       │   ├── export.ts              # ExportConfig / ExportProgress
│   │       │   └── ai.ts                  # ByokProviderConfig / DirectorRequest
│   │       ├── contracts/
│   │       │   ├── ipc.ts                 # Preload API 类型契约
│   │       │   ├── export-protocol.ts     # MessagePort 二进制帧传输 + 背压 ACK 协议
│   │       │   └── agent-protocol.ts      # Renderer <-> Agent 直连流式协议
│   │       └── __tests__/
│   │           └── schemas.test.ts
│   └── preload/                           # Electron Preload 桥接包（独立编译）
│       ├── package.json
│       ├── tsconfig.json
│       └── src/
│           └── index.ts                   # contextBridge 暴露安全控制面 IPC 与 MessagePort 接收钩子
├── apps/
│   ├── main/                              # Electron 主进程与打包中心（tsc + tsc-alias）
│   │   ├── package.json
│   │   ├── tsconfig.json
│   │   ├── electron-builder.base.yml      # extraResources 聚合 preload / renderer / agent + asarUnpack ffmpeg-static
│   │   ├── electron-builder.prod.yml
│   │   ├── electron-builder.test.yml
│   │   ├── resources/                     # 应用图标与主进程运行时静态资源
│   │   └── src/
│   │       ├── main.ts                    # 单实例锁、暗黑主窗口生命周期、优雅退出回收子进程
│   │       ├── config/
│   │       │   └── index.ts               # 窗口默认/最小尺寸、默认暗黑底色 #09090d
│   │       ├── core/
│   │       │   ├── window-manager.ts      # 暗黑防白屏窗口 + ready-to-show + 窗口位置记忆
│   │       │   ├── secret-store.ts        # Electron safeStorage 加密读写 BYOK API Key
│   │       │   ├── ffmpeg-exporter.ts     # 管理 ffmpeg-static 子进程 + 背压帧管道 + 取消清理
│   │       │   └── agent-bridge.ts        # 懒启动 UtilityProcess + MessageChannelMain 撮合
│   │       ├── ipc/
│   │       │   ├── index.ts               # 模块化统一注册 IPC（严禁在 main.ts 写业务 IPC）
│   │       │   ├── window.ipc.ts
│   │       │   ├── file.ipc.ts            # 音频文件选择 / 导出保存路径对话框
│   │       │   ├── export.ipc.ts          # 导出启动 / 取消
│   │       │   └── agent.ipc.ts           # BYOK 配置安全存储 / Agent 懒连接与会话准备
│   │       └── utils/
│   │           ├── env.ts
│   │           ├── paths.ts               # 统一解析 dev/prod 下的 preload、renderer、agent 与 ffmpeg 路径
│   │           └── window-state.ts
│   ├── renderer/                          # Rsbuild 2 + Vue 3 + TS 渲染工作台（继承 ly-rsbuild-spa，UI 框架暂定）
│   │   ├── package.json
│   │   ├── tsconfig.json
│   │   ├── rstest.config.ts
│   │   ├── index.html                     # 预设暗黑底色 #09090d，防止加载瞬间闪白
│   │   ├── build/
│   │   │   ├── rsbuild.base.config.ts     # Vue / Sass / AutoImport / Components / 路径别名 @
│   │   │   ├── rsbuild.dev.config.ts      # 监听统一端口、server.open: false、HMR
│   │   │   └── rsbuild.prod.config.ts     # assetPrefix: './' 适配 Electron file:// 加载
│   │   ├── public/
│   │   ├── src/
│   │   │   ├── index.ts                   # Vue 3 + Pinia 启动入口
│   │   │   ├── App.vue
│   │   │   ├── env.d.ts                   # Window.electronAPI 强类型声明
│   │   │   ├── styles/                    # 纯 SCSS + CSS Variables 暗黑基础主题（待定 UI 框架前零包袱）
│   │   │   ├── engine/                    # 【铁律】框架无关纯 TS 内核，ESLint 禁引 vue/pinia
│   │   │   │   ├── index.ts
│   │   │   │   ├── types.ts
│   │   │   │   ├── controller.ts          # 非响应式 60fps rAF 控制器 + 导出逐帧步进
│   │   │   │   ├── compositor.ts          # WebGL2 + Canvas 2D 混合合成 + 确定性 renderAt(t)
│   │   │   │   ├── webgl/
│   │   │   │   │   ├── host.ts            # OGL WebGL2 上下文与资源销毁管理
│   │   │   │   │   └── shaders/
│   │   │   │   │       ├── registry.ts    # 自有纯净 Shader 特效注册表
│   │   │   │   │       └── aurora.ts      # Step 0 极光流体弥散光 GLSL Shader
│   │   │   │   ├── audio/
│   │   │   │   │   ├── synth-demo.ts      # 内置 120 BPM 确定性合成节拍（3 秒即播）
│   │   │   │   │   ├── analyzer.worker.ts # Web Worker 离线 STFT/FFT & Beat 鼓点提取
│   │   │   │   │   └── player.ts          # Web Audio 主时钟播放器
│   │   │   │   └── studios/
│   │   │   │       ├── registry.ts        # 垂直专家团接口契约与注册表
│   │   │   │       └── poc-stage.ts       # Step 0 验证前景（标题 + 频谱脉冲 + 时间码）
│   │   │   ├── stores/
│   │   │   │   ├── index.ts
│   │   │   │   ├── studio.ts              # 低频场景参数、撤销栈、12fps 节流时间
│   │   │   │   ├── export.ts              # 导出任务与进度状态
│   │   │   │   └── director.ts            # AI 导演对话与 Provider 配置状态
│   │   │   ├── components/
│   │   │   │   ├── base/                  # 自动扫描的基础暗黑控件（按钮/滑块/输入）
│   │   │   │   └── business/              # 舞台容器 / 播放条 / 右侧参数面板 / AI 导演抽屉
│   │   │   ├── views/
│   │   │   │   └── studio/                # 主工作台视图
│   │   │   └── utils/
│   │   └── tests/
│   │       └── unit/
│   └── agent/                             # 独立 Mastra AI 导演应用（编译为单入口供 UtilityProcess fork）
│       ├── package.json
│       ├── tsconfig.json
│       ├── tsdown.config.ts               # 打包产出 dist/index.mjs 供 main extraResources 打包
│       └── src/
│           ├── index.ts                   # UtilityProcess 入口：监听 parentPort -> 接收 MessagePortMain
│           ├── protocol-handler.ts        # 处理 direct / cancel / ping 消息
│           ├── mastra/
│           │   ├── model-router.ts        # BYOK 动态路由（DeepSeek/OpenAI/Anthropic/Ollama/Custom）
│           │   ├── director-agent.ts      # Mastra Agent + Zod structuredOutput
│           │   └── prompts.ts
│           └── storage/
│               └── json-store.ts          # Step 0 零原生依赖本地会话存储
├── AGENTS.md                              # 全仓 AI 与人类协同研发指南与红线
├── .env.example                           # 开发端口（RENDERER_DEV_PORT=3166）等本地示例配置
├── .gitignore
├── .npmrc
├── .nvmrc
├── .prettierrc
├── .prettierignore
├── commitlint.config.mjs
├── eslint.config.mjs                      # ESLint 10 Flat Config（含 engine/** 零 Vue 导入强拦截）
├── pnpm-workspace.yaml                    # apps/* + packages/* + allowBuilds
├── tsconfig.base.json
├── package.json
└── LICENSE
```

---

## 3. 核心通信协议设计（初始化即定稿）

### 3.1 零拷贝 + 背压视频导出协议（`export-protocol.ts`）

```mermaid
sequenceDiagram
    participant R as Renderer (RenderController)
    participant M as Main (ffmpeg-exporter)
    participant F as FFmpeg Child Process

    R->>M: IPC invoke export:start (ExportConfig + audioPath)
    M->>F: spawn(ffmpeg-static, rawvideo rgba pipe:0 + audio -> mp4)
    M-->>R: postMessage export:port (port2, initialCredits=3)

    loop frameIndex = 0 .. totalFrames - 1
        Note over R: 等待 credits > 0
        R->>R: renderAt(frameIndex / fps) -> Uint8Array (RGBA)
        R->>M: port2.postMessage({ type: "frame", seq, buffer }, [buffer])
        Note over R: credits-- (buffer 零拷贝移交)
        M->>F: stdin.write(buffer) (如返回 false 等待 drain)
        M-->>R: port1.postMessage({ type: "ack", seq, encodedFrames })
        Note over R: credits++ & 更新 UI 进度
    end

    R->>M: port2.postMessage({ type: "finish" })
    M->>F: stdin.end() 并等待 exit(0)
    M-->>R: port1.postMessage({ type: "done", outputPath, durationMs, fileSize })
```

### 3.2 AI 导演懒启动与流式热更新协议（`agent-protocol.ts`）

```mermaid
sequenceDiagram
    participant U as User / Vue UI
    participant R as Renderer
    participant M as Main (agent-bridge + secret-store)
    participant A as Agent UtilityProcess (Mastra)

    U->>R: 首次打开 AI 导演面板
    R->>M: IPC invoke agent:connect
    M->>A: utilityProcess.fork(getAgentEntryPath())
    M->>M: 创建 MessageChannelMain (port1, port2)
    M->>A: postMessage(init, [port1])
    M-->>R: postMessage agent:port [port2]

    U->>R: 输入“换落日熔金极光风格，把标题改成 PrismReel Launch”
    R->>M: IPC invoke agent:prepare-session (providerId)
    M->>A: 经安全 parentPort 下发当前解密后的 BYOK 凭据（仅驻内存）
    R->>A: port2.postMessage({ type: "direct", prompt, currentScene })
    A-->>R: port1.postMessage({ type: "text-delta", chunk })
    A-->>R: port1.postMessage({ type: "scene-patch", patch })
    R->>R: ScenePatchSchema.safeParse(patch) -> 合并并触发 renderAt(t)
    A-->>R: port1.postMessage({ type: "done" })
```

---

## 4. 分步执行计划（Step 0.1 → 0.6）

### Step 0.1 — 根仓库工程基建、脚本编排与规范落盘（M0A）
- **动作**：
  1. 创建根 `package.json`、`pnpm-workspace.yaml`（含 `allowBuilds` 放行 `electron` / `esbuild` / `ffmpeg-static` 等必要构建脚本）、`tsconfig.base.json`、`.env.example`、`.gitignore`、`.npmrc`、`.nvmrc`、`.prettierrc`、`.prettierignore`、`commitlint.config.mjs`。
  2. 配置根 `eslint.config.mjs`（ESLint 10 Flat Config + Vue 3 + TypeScript + Prettier，并专门增加边界校验规则：
     - 禁止 `apps/renderer/src/engine/**` 引入 `vue`、`pinia`、`vue-router`；
     - 禁止 `apps/main`、`apps/renderer`、`apps/agent` 互相跨应用 import 源码）。
  3. 参考 `electrolyte/scripts` 落地自定义编排脚本：`check-env.mjs`、`dev.mjs`（Rsbuild 就绪检测 → 构建依赖包 → 拉起 Electron）、`build.base.mjs`（5 阶段有序构建：`shared → preload → agent → renderer → main`）、`build.prod.mjs`、`build.test.mjs`、`clean.mjs`。
  4. 编写根目录 `AGENTS.md` 与 `rules/`（合并 `electrolyte` 编码纪律与 PrismReel 专属的 `rules/render-engine.md` 性能铁律）。
- **验证**：`node scripts/check-env.mjs` 通过，根级 lint / format 脚本就绪。

### Step 0.2 — 初始化 `packages/shared` 与 `packages/preload`（M0A）
- **动作**：
  1. 搭建 `packages/shared`（`zod ^4` + `tsc` 输出 ESM/CJS 产物与类型），落地第一版最小核心契约：`SceneSpec`、`ScenePatch`、`ExportConfig`、`ByokProviderConfig`、IPC 通道常量、导出背压协议与 Agent 流式协议。
  2. 为 `packages/shared` 编写 `Rstest` 单元测试，覆盖合法场景、非法 AI Patch 拦截与默认值补全。
  3. 搭建 `packages/preload`，通过 `contextBridge.exposeInMainWorld('electronAPI', ...)` 极薄暴露窗口控制、文件对话框、导出启停、Agent 连接、以及安全的 `onExportPort` / `onAgentPort` 透传钩子。
- **验证**：`pnpm --filter shared build && pnpm --filter shared test && pnpm --filter preload build` 全绿。

### Step 0.3 — 初始化 `apps/renderer`（Rsbuild 2 + Vue 3）与 `apps/main`（Electron）（M0A → M0B）
- **动作**：
  1. 参考 `ly-rsbuild-spa` 搭建 `apps/renderer`（精简掉纯 Web SW 离线缓存与 gzip 插件，生产态设置 `output.assetPrefix: './'`，开发态 `server.open: false`；UI 暂以干净的纯 SCSS + CSS Variables 暗黑主题起手）。
  2. 参考 `electrolyte/apps/main` 搭建 `apps/main`（去掉登录窗与 auth 业务，保留单实例锁、暗黑防白屏窗口、`ready-to-show`、窗口状态记忆、模块化 `ipc/` 与统一 `paths.ts`）。
  3. 在 `apps/renderer/src/engine/` 中落地最小确定性渲染闭环：
     - `OGL` WebGL2 宿主 + 1 套自研 **极光流体弥散光 GLSL Shader**；
     - `Canvas 2D` 前景合成层（标题、频谱脉冲、时间码，支持 `16:9` / `9:16` 切换）；
     - `synth-demo.ts`（内置 120 BPM 确定性合成轨）+ `analyzer.worker.ts`（支持拖入本地 MP3/WAV 离线解码 + Web Worker 60Hz FFT 与 Beat 鼓点提取）；
     - 非响应式 `RenderController`（60fps `rAF` 直驱画布，12fps 节流同步给 Pinia 进度条）。
- **验证**：执行 `pnpm dev`，Rsbuild 极速就绪、Electron 暗黑窗口秒开无白屏，播放稳定 60fps，拖入 MP3 后拖动进度条与播放画面 100% 确定一致。

### Step 0.4 — 高风险闭环 #1：FFmpeg 帧精确导出管线（M0B 核心）
- **动作**：
  1. 在 `apps/main` 引入 `ffmpeg-static`，在 `utils/paths.ts` 实现 `getFfmpegPath()`（自动兼容开发期 `node_modules`、打包后 `app.asar.unpacked` 与用户自定义路径）。
  2. 实现 `core/ffmpeg-exporter.ts` + `ipc/export.ipc.ts`：
     - 创建 `MessageChannelMain`，按 `creditWindow = 3` 接收 Renderer Transferable RGBA 帧写入 FFmpeg stdin 管道，并混入音频轨输出 `yuv420p` H.264 MP4；
     - 支持实时进度回传、取消任务并干净回收子进程与临时文件。
  3. 在 `RenderController` 中实现离屏逐帧步进导出（内置合成音频自动经 `OfflineAudioContext` 导出临时 WAV 混流）。
- **验证（硬指标）**：
  - 成功导出 **10 秒 1920×1080 60fps 带音频无水印 MP4**；
  - 系统播放器播放无花屏绿屏、音画精准同步；
  - 导出期间进程内存曲线平稳，取消导出不留僵尸 `ffmpeg` 进程。

### Step 0.5 — 高风险闭环 #2：`apps/agent` Mastra UtilityProcess 编排（M0B 核心）
- **动作**：
  1. 初始化 `apps/agent`（`@mastra/core` + `zod` + `tsdown` 打包单入口 `dist/index.mjs`）。
  2. 在 `apps/main` 实现 `core/secret-store.ts`（`safeStorage` 加密存 BYOK Key）与 `core/agent-bridge.ts`（首次打开 AI 面板才懒启动 `utilityProcess.fork(getAgentEntryPath())` 并桥接 `MessagePort`）。
  3. 实现 `model-router.ts` + `director-agent.ts`（支持 DeepSeek / OpenAI / Anthropic / 自定义 OpenAI-Compatible / 本地 Ollama，并内置 **离线 Mock 导演模式** 便于无 Key 时端到端联调与 CI 验证）。
  4. 渲染端验证收到 `ScenePatch` 后经 `packages/shared` Zod 校验热更新画布并支持一键撤销。
- **验证**：
  - 未打开 AI 面板时任务管理器无 Agent 子进程；
  - 打开后懒启动成功，发送指令（Mock 与真实 BYOK 均测通），画布配色/文案/Shader 实时热更新且可撤销。

### Step 0.6 — `electron-builder` 解包运行冒烟与 CI 模板（M0B 收官）
- **动作**：
  1. 编写 `apps/main/electron-builder.base.yml` / `.test.yml` / `.prod.yml`：
     - `extraResources` 聚合 `packages/preload/dist` → `preload`、`apps/renderer/dist` → `renderer`、`apps/agent/dist` → `agent`；
     - `asar: true` + `asarUnpack: ['**/ffmpeg-static/**']`。
  2. 在 Windows 本机执行全量构建与解包打包（`electron-builder --dir`），**直接双击运行生成的 `.exe`**，复测：
     - `file://` 下 Rsbuild 资源全部正常加载、冷启动无白屏；
     - `app.asar.unpacked` 中的 FFmpeg 导出 1080p MP4 成功；
     - `resources/agent` 下的 Mastra `UtilityProcess` 懒启动并热更新成功。
  3. 补充 `.github/workflows/ci.yml` 与 `release.yml` 模板，结束 Step 0，正式进入 `v0.1` 首发专家（🎵 音乐 MV + ⚡ 鼓点大字报）视觉与交互打磨。

---

## 5. 当前状态与待定项备忘

- **已完全对齐**：
  - 工程骨架：参考 `electrolyte`（`apps/main` + `apps/renderer` + `apps/agent` + `packages/preload` + `packages/shared` + `scripts/` + `rules/`，零 `electron-vite` 黑盒）；
  - 前端工程：参考 `ly-rsbuild-spa`（Rsbuild 2 + Vue 3 + TS + Pinia + SCSS + Rstest）；
  - 质量体系：ESLint 10 + Prettier + Husky + Commitlint + TypeScript 6.0 strict。
- **刻意留白待后定**：
  - **UI 组件库暂定**：Step 0 沿用纯 SCSS + CSS Variables 暗黑基础控件极速推进核心闭环；等 Step 0 跑通、进入 `v0.1` 界面精修前再定是否接入具体 UI 库。
