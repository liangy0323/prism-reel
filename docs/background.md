# PrismReel — 项目背景与架构决策文档

> 本文档沉淀自前期灵感调研、竞品排雷与技术推演，用于作为 `PrismReel` 正式启动研发的**背景真相源（Single Source of Truth）**。后续任何架构设计、MVP 拆解与 `AGENTS.md` / `.rules/` 规范均应以此文档确立的边界与目标为准。

---

## 1. 项目定位与核心愿景

**PrismReel** 是一款**开源、本地优先（Local-first）、零水印的桌面端前端动效视频制作工坊**。

- **一句话英文定位**：
  > _Open-source, local-first motion video studio. Turn WebGL & Canvas animations into 60fps MP4s — music MVs, kinetic promos & data races, AI-directed (BYOK)._
- **核心产品隐喻（Prism × Reel）**：
  - **基础架构内核（稳定底座）**：浏览器 / Chromium 端 **`Canvas 2D / WebGL Shader / SVG → 帧精确视频合成与导出`** 引擎，不绑定任何单一业务领域，负责确定性时间轴 `renderAt(t)`、音频信号分析（FFT 频谱 / Beat 鼓点）与本地无水印视频导出。
  - **上层垂直领域「专家团」（可持续迭代的 Domain Studios）**：用户打开软件无需面对劝退的空白剪辑时间轴，而是按具体场景点选对应“专家”进入专属极简工作台，快速替换素材/文案/数据并出片：
    1. 🎵 **音乐 / 影音专家（Music MV Studio）**：面向 Suno/Udio AI 音乐创作者、音乐博主与播客主——导入 MP3/WAV + 封面 + 歌词，一键渲染 Apple Music 级流体弥散光背景、拟物黑胶/磁带、3D 音频脉冲频谱与动态歌词 MV。
    2. ⚡ **卡点 / 宣发专家（Kinetic Launch Studio）**：面向独立开发者、自媒体与职场汇报——上传 BGM 自动提取鼓点，输入卖点金句，自动按节拍触发苹果发布会风大字报弹簧切镜与扫光动效。
    3. 📊 **数据动效专家（Data Motion Studio）**：面向职场人（季度/年终汇报 PPT）与财经/科技自媒体——导入 Excel/CSV，生成平滑物理插值的动态排行条形图竞赛（Bar Chart Race）、折线生长与 KPI 翻牌动效视频（开源替代昂贵且带水印的 Flourish）。
    4. 🧩 **可持续扩编的未来专家**：代码演进、聊天气泡动画、3D 设备展示等，均作为独立模块挂载于同一内核之上。

---

## 2. 战略背景、目标与关键纪律

### 2.1 阶段目标（严格聚焦 Phase 1）

- **Phase 1 核心目标**：在零资金、零人脉条件下，以**纯粹的视觉惊艳度 + 双击即用的桌面体验**，打造一个 **1k+ Star 的爆款 GitHub 开源项目**，获取全球曝光、沉淀精准种子用户与个人技术名片。
- **Phase 2 远期愿景（现阶段完全不动）**：待开源桌面版拿到真实声量与市场反馈后，再考虑面向不懂技术、不愿配置 API Key 的非技术创作者推出收费网页 SaaS 版。

### 2.2 开源与商用严格分仓红线

- **本仓库（`prism-reel`）是 100% 纯净的公开开源桌面端仓库**：
  - 所有 AI 导演能力采用 **BYOK（Bring Your Own Key）**，由用户自行配置 DeepSeek / OpenAI / Claude 等模型 API Key 或连接本地 Ollama 模型；
  - **绝对不混入**任何商业计费、用户账号体系、个人私有付费 API Key 或云端商业服务端代码。
- **为什么必须分仓**：未来 Phase 2 商用网页版对外收费，需要托管个人自有付费 API Key、私有代理与计费配额逻辑（可复用 `common-agent` 的服务端模式），届时必须另建独立私有仓库，与本公开仓库彻底隔离。

### 2.3 市场调研依据（为什么做这个、为什么能打）

截至立项调研（2026-12-07），本选题已通过三项硬核验证：

1. **市场需求已被验证**：代码/Agent 驱动的前端 HTML 转视频工具 `nexu-io/html-video` 已达 **~5,000 Star**；商业产品 Flourish / Vizzy / Headliner 订阅昂贵且带水印；Suno/Udio 引爆了海量 AI 音乐视频配图需求。
2. **细分王座完全空缺**：实查 GitHub 最直接竞品星数均极低——音频可视化工具 `wav2bar`（146 Star）、`PulseForge`（20 Star）；动态数据图表视频 `sjvisualizer`（240 Star，纯 Python 库）；可视化快闪宣传工具 `launch-video-kit`（23 Star）、`depak7/kinetic`（2 Star）。同时主动避开了已有万星霸主的红海（Screen Studio 替代 `OpenScreen` / `Cap`、AI Coding 管家 `cc-switch` 等）。
3. **反 AI 替代护城河**：普通人问大模型无法得到实时可调参数、60fps 音画同步的 WebGL 动效视频渲染器；相反，AI 音乐与 AI 文案越普及，本工具作为“高质量视觉成片出口”的刚需越强。

---

## 3. 已拍板的技术选型

| 领域               | 确定选型                                                                                           | 核心决策理由                                                                                                                                                                                                                                                                   |
| ------------------ | -------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **工程架构**       | **pnpm workspace + 自定义 `scripts/` 编排 + TypeScript 6**（承袭 `electrolyte` 架构）              | 进程与构建全可控、无黑盒封装，边界清晰且支持跨应用共享契约                                                                                                                                                                                                                     |
| **桌面容器**       | **Electron**（锁定统一 Chromium 内核，独立 `apps/main` + `packages/preload` + `electron-builder`） | 明确接受体积偏大，换取 Win / macOS / Linux 全平台 **100% 一致的 Chromium WebGL Shader、中文字体排版、离屏渲染与 Node.js 主进程环境**；彻底规避 Tauri 兼容坑与 `electron-vite` 黑盒限制                                                                                         |
| **前端工作台 UI**  | **Rsbuild + Vue 3 + TypeScript + Pinia**（承袭 `ly-rsbuild-spa` 工程骨架，**UI 框架暂定**）        | 极速构建与完全可定制的 Rspack/Rsbuild 体系；最大化维护者核心主力掌控力，初期无 UI 框架包袱，待视觉定型后按需引入                                                                                                                                                               |
| **动效与渲染内核** | **框架无关纯 TS + Canvas 2D / WebGL GLSL Shader + Web Audio API**                                  | 渲染内核与 Vue 解耦，保证确定性 `renderAt(t)` 逐帧一致；视觉动效与 Shader 美学可参考开源免费的 [`reactbits.dev`](https://reactbits.dev) 与 Vue 生态 [`DavidHDev/vue-bits`](https://github.com/DavidHDev/vue-bits)（**严禁直接搬运任何付费 Pro 源码，沉淀自有纯净特效注册表**） |
| **AI 导演编排**    | **Mastra**（归入 `apps/main/src/agent/`，跑在 Electron `UtilityProcess`）                          | 沿用成熟的 TypeScript Agent 框架；随 `apps/main` 统一编译，无需额外拆包或打包器；**开源桌面端零外部数据库依赖**（绝不依赖 PostgreSQL/Docker），支持 BYOK 接入多模型                                                                                                            |
| **视频合成导出**   | **Chromium 帧精确渲染 + 本地 `FFmpeg` 管道合成**（可结合 `WebCodecs` 加速）                        | 突破浏览器沙箱与内存墙，支持读取本机系统字体、后台队列渲染、无水印 1080p/4K 60fps MP4 与高压缩 GIF 导出                                                                                                                                                                        |
| **分发与发布**     | **`electron-builder` + GitHub Actions 自动发布 Releases**                                          | 对标 [`clash-verge-rev`](https://github.com/clash-verge-rev/clash-verge-rev/releases) 的极致开源体验，提供 Windows (`.exe`) / macOS (`.dmg`) 双击即用安装包，彻底消除“配置运行环境”的劝退门槛                                                                                  |

---

## 4. Monorepo 目录规划（承袭 `electrolyte` + `ly-rsbuild-spa`）

遵循“进程彻底解耦、构建全自主可控、不过度拆包”原则，按 Electron 多进程与独立渲染/AI 应用清晰拆分：

```text
prism-reel/
├── apps/
│   ├── main/             # Electron 主进程（窗口管理 / 持久化存储 / FFmpeg 导出托管 / safeStorage / src/agent/ UtilityProcess 导演模块 / electron-builder）
│   └── renderer/         # 渲染进程 Vue 3 工程（基于 ly-rsbuild-spa：Rsbuild + Vue 3 + TS + 纯 TS 动效内核 + 特效库 + 专家团 UI）
├── packages/
│   ├── preload/          # Electron Preload 安全桥接包（窗口、主题等业务 API 与 MessagePort 转发）
│   └── shared/           # 跨进程共享常量与类型（constants/ + types/，barrel 导出）
├── scripts/              # dev.mjs 启动桌面端，package.mjs 编译与打包
├── .rules/               # 按技术栈拆分的编码与性能规范
├── docs/
│   ├── background.md     # 本项目背景与架构决策文档
│   ├── tech-stack.md     # 技术选型与架构设计文档
│   └── init-plan.md      # 项目初始化与 Step 0 闭环实施计划
├── pnpm-workspace.yaml
└── tsconfig.base.json
```

### 硬性架构与依赖边界

- **严格单向依赖**：`apps/main`、`apps/renderer` 与 `packages/preload` 仅允许向下依赖 `packages/shared`（`apps/main` 另可引用 `packages/preload` 路径与构建产物）；禁止 `apps/main` 与 `apps/renderer` 互相直接 import 业务源码；`apps/main/src/agent/worker.ts` 保持纯 Node `UtilityProcess` 运行时，不引入 `electron`。
- **类型与校验边界驱动**：`packages/shared` 通过 `constants/` 与 `types/` 双 barrel 定义跨进程唯一真相源，AI 导演模块（Mastra Structured Output）与渲染内核共享同一场景类型契约，防止模型输出非法参数破坏渲染。
- **纯渲染层与 UI 解耦**：`Canvas / WebGL / GLSL Shader` 渲染内核与特效注册表必须保持框架无关的纯 TypeScript 实现，不耦合 Vue 组件生命周期。

---

## 5. Electron 丝滑体验性能铁律（对标 VS Code / Figma Desktop）

为彻底避免“Electron 应用卡顿”的通病，编码阶段必须严格遵守以下 5 条底线：

1. **极致进程隔离**：AI 导演（`apps/main/src/agent/worker.ts` + Mastra）运行在 Electron `UtilityProcess`、`FFmpeg` 跑独立子进程、音频解码与 FFT/Beat 离线分析放 Web Worker；渲染主线程只负责 UI 响应与 60fps 驱动画布。
2. **严禁 Vue 响应式进入 60fps 渲染循环**：时间轴 `currentTime`、实时频谱数组等 60fps 高频变量走普通 JS 对象 + `requestAnimationFrame` 直喂 Canvas/WebGL，绝不塞入 `ref` / `reactive` / Pinia 触发组件树 diff（界面时间数字与滑块按 10~15fps 节流同步）。
3. **二进制零拷贝传输**：视频导出帧严禁转 Base64 或经 JSON IPC 传输，统一走 `WebCodecs` 压缩包或裸 `Uint8Array` Transferable 直写 `FFmpeg` 管道。
4. **冷启动零白屏与按需懒加载**：Electron `BrowserWindow` 预设暗黑底色 + `ready-to-show` 防白屏；AI 导演进程、各领域专家模块与大型 WebGL Shader 全部动态按需加载。
5. **克制 GPU 合成层杀手**：避免在 60fps WebGL 舞台画布上方大面积叠加多层 `backdrop-filter: blur()` 与高开销阴影动画。

---

## 6. 交付节奏与开源引爆原则

1. **Step 0 — 最小内核闭环 POC（2~3 天）**：
   - 搭建 `apps/main`（含 `src/agent/`）+ `apps/renderer` + `packages/preload` + `packages/shared` 极简骨架；
   - 优先打通最核心的技术风险：**确定性 `renderAt(t)`（WebGL + Canvas）+ 音频轨 → 本地 `FFmpeg` 稳定导出音画同步的 1080p 60fps 无水印 MP4**，并跑通 `UtilityProcess` AI 导演流式输出场景补丁驱动画布热更新。
2. **Step 1 — `v0.1` 首发引爆（严格控制 1.5~2 周，绝不贪大求全）**：
   - 聚焦打磨 **1~2 位视觉冲击力最强的首发专家**（如 🎵 音乐 MV 专家 + ⚡ 鼓点大字报专家，共享音频节拍内核与 6~8 套 `vue-bits` 级 WebGL 背景 Shader）；
   - 保证 **10 秒看懂 + 30 秒出片**：英文主 README 第一屏放置用 PrismReel 自身导出的 15 秒电影级带音效演示视频/GIF；GitHub Releases 直接提供 Win/Mac 双击安装包；
   - 全球免费高权重渠道首发：`Show HN`、Reddit（`r/SunoAI`、`r/SideProject`、`r/vuejs`、`r/WeAreTheMusicMakers`）、X（Twitter）、Product Hunt、V2EX（分享创造）、阮一峰《科技爱好者周刊》自荐、HelloGitHub、小红书 / B 站。
3. **Step 2 — 专家团迭代滚雪球（`v0.2` / `v0.3`）**：
   - 后续按 1~2 周节奏陆续扩编新专家（如 `v0.2` 数据竞赛专家、`v0.3` 本地离线 Whisper 自动歌词打轴 / 代码演进专家），通过同一仓库的多波高质量发布持续拉升 Star 与社区生态。
