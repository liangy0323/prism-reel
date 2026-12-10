<div align="center">

<img src="./assets/prism-reel.svg" width="84" height="84" alt="PrismReel Logo" />

# PrismReel

**开源、本地优先、零水印的桌面端前端动效视频工坊**

用 `WebGL2` + `Canvas 2D` + `Web Audio` + 本地 `FFmpeg` + AI 视觉导演（BYOK），将音乐与实时着色器直接渲染为帧精确 60fps MP4。

<p>
  <a href="https://github.com/liangy0323/prism-reel/releases/latest">
    <img src="https://img.shields.io/github/v/release/liangy0323/prism-reel?label=Release&color=42b883" alt="Latest Release" />
  </a>
  <a href="https://github.com/liangy0323/prism-reel/releases">
    <img src="https://img.shields.io/github/downloads/liangy0323/prism-reel/total?label=Downloads&color=3178C6" alt="Downloads" />
  </a>
  <a href="https://github.com/liangy0323/prism-reel/actions/workflows/ci.yml">
    <img src="https://github.com/liangy0323/prism-reel/actions/workflows/ci.yml/badge.svg" alt="CI" />
  </a>
  <a href="./LICENSE">
    <img src="https://img.shields.io/badge/license-MIT-42b883.svg" alt="License: MIT" />
  </a>
  <img src="https://img.shields.io/badge/Electron-45%2B-47848F?logo=electron&logoColor=white" alt="Electron 45+" />
  <img src="https://img.shields.io/badge/Vue-3.5%20%2B%20Rsbuild%202-42b883?logo=vuedotjs&logoColor=white" alt="Vue 3.5 + Rsbuild 2" />
  <img src="https://img.shields.io/badge/TypeScript-6.0-3178C6?logo=typescript&logoColor=white" alt="TypeScript 6.0" />
  <img src="https://img.shields.io/badge/WebGL2-OGL%20%2B%20GLSL%20300%20es-990000" alt="WebGL2" />
</p>

**简体中文** · [English](./README.en.md)

</div>

---

## 为什么做 PrismReel？

想给一首歌、一段播客或 AI 音乐（Suno / Udio 等）配上有电影质感的动态 MV，往往要在两个极端之间妥协：要么打开复杂的专业剪辑软件从零手调关键帧，要么忍受昂贵订阅制在线工具的云端排队、画质压缩与固定水印。

**PrismReel** 的思路完全不同——以**框架无关的确定性前端渲染引擎**为稳定底座，之上按垂直场景构建极简「动效专家工作台」：

- **100% 本地优先、零水印、零外部依赖**：音频分析、WebGL2 着色器渲染、FFmpeg 编码与 SQLite 存储全部在本机完成，无需上传音视频文件，无需手动安装 FFmpeg 或数据库。
- **帧精确确定性混合渲染**：纯 TypeScript `renderAt(t)` 内核融合 `OGL`（WebGL2）与 `Canvas 2D`，确保实时 60fps 预览、进度条任意拖拽与离线 MP4 导出逐帧 100% 一致。
- **BYOK 独立进程 AI 视觉导演**：支持 DeepSeek / 通义千问 / OpenAI / Anthropic Claude / **本地 Ollama（完全离线免 Key）** 及自定义 OpenAI 兼容端点；可自然语言调色改景、现场编写自定义 GLSL 300 es 着色器并自动捕获编译报错自愈。所有 API Key 经 Electron `safeStorage` 系统级加密存储，绝不明文落盘。
- **GPU 硬件加速极速出片**：GPU 直出 YUV420p + `MessagePort` Transferable 零拷贝 + 背压控制，自动探测并优先调用 NVIDIA NVENC / AMD AMF / Intel QSV / MediaFoundation / Apple VideoToolbox 硬件编码。

---

## 下载与安装（Releases）

前往 **[GitHub Releases 最新版本](https://github.com/liangy0323/prism-reel/releases/latest)** 直接下载对应平台的开箱即用安装包（内置 FFmpeg 与 SQLite，无需配置任何运行环境）：

| 系统平台    | 架构                  | 安装包格式                                       | 下载入口                                                                       |
| ----------- | --------------------- | ------------------------------------------------ | ------------------------------------------------------------------------------ |
| **Windows** | `x64`（Win 10 / 11）  | `*-win-x64-setup.exe`（安装版）/ `*-win-x64.zip` | [前往 Releases 下载](https://github.com/liangy0323/prism-reel/releases/latest) |
| **macOS**   | Apple Silicon (M1–M4) | `*-mac-arm64.dmg` / `*-mac-arm64.zip`            | [前往 Releases 下载](https://github.com/liangy0323/prism-reel/releases/latest) |
| **macOS**   | Intel (`x64`)         | `*-mac-x64.dmg` / `*-mac-x64.zip`                | [前往 Releases 下载](https://github.com/liangy0323/prism-reel/releases/latest) |

> **开源未签名应用首次打开提示**
>
> - **Windows**：若弹出 Windows Defender SmartScreen 提示，点击 **「更多信息」→「仍要运行」** 即可。
> - **macOS**：将 `PrismReel.app` 拖入「应用程序」后，若首次打开提示「已损坏」或「无法验证开发者」，在终端执行以下命令清除隔离属性后重新打开即可：
>   ```bash
>   xattr -cr /Applications/PrismReel.app
>   ```

---

发行包中 FFmpeg 的许可证与源码位置见 [FFmpeg 分发说明](./docs/ffmpeg.md)。

## 核心功能：音乐视效工作台（Music Visual Studio）

首期已完整落地**音乐视效**工作台，从导入音频到导出成片一站式闭环：

### 1. 八大音乐流派实时 WebGL2 着色器画廊

全部基于纯 GLSL 300 es 编写，实时响应低频鼓点、中高频人声与空间声场偏转：

| 流派定位                | 场景名称       | 视觉特征                           |
| ----------------------- | -------------- | ---------------------------------- |
| 通用 · 流行 / 氛围      | 流体丝绸极光   | 域扭曲液态丝绸、柔光弥散折射       |
| 电音 · EDM / 打击乐     | 霓虹光柱舞台   | 冰晶体积激光聚光、湿润镜面脉冲反射 |
| R&B · 都市深夜 / Slowed | 午夜迷醉柔光   | 暗调勃艮第丝绒、柔焦烛光散景       |
| 嘻哈 · Hip-Hop / Trap   | 熔金黑曜冲击   | 玄武岩熔金脉络、808 余烬火星       |
| 民谣 · 吉他 / 治愈      | 暮色丁达尔云海 | 冷暖黄昏云海、斜射丁达尔体积金光   |
| 摇滚 · 后摇 / 史诗      | 深空引力星环   | 引力透镜黑洞吸积盘、钴蓝深空星云   |
| 国风 · 钢琴 / 轻音乐    | 墨韵玉岚山水   | 水墨五重远山、石青玉岚云海与胧月   |
| Lo-Fi · 复古港风 / 爵士 | 港风霓虹雨街   | CineStill 胶片夜色、湿街霓虹倒影   |

### 2. 离线音频分析、波形裁剪与 7 态空间声场

- **Web Worker 离线特征提取**：支持 `MP3 / WAV / FLAC / M4A / AAC / OGG`，后台线程离线计算 60Hz 对数频谱、低中高频能量包络、BPM 与鼓点时间轴，不阻塞 UI 与渲染线程。
- **可视化波形区间裁剪**：支持一键锁定 `副歌 15s` / `30s` / `全曲`、左右双柄拖拽与选区平移，以及首尾 2s 平滑淡入淡出。
- **7 态空间与氛围声场（预览与离线导出同构）**：
  - `原声高保真` · `8D 环绕声场`（声像左右环绕实时联动画面光向）· `Live 万人场馆` · `深夜黑胶 Lo-Fi` · `Slowed + Reverb`（0.86× 丝滑降速降调 + 梦幻大混响，歌词与导出成片时长自动同步拉伸）· `隔壁房间 / 车内闷响` · `超重低音`。

### 3. 电影级画面增强与排版系统

- **2-Pass FBO 电影后期管线**：提供 `纯净原画`、`电影胶片`、`高能现场` 三档预设，支持微调辉光（Bloom）、35mm 胶片颗粒、强拍 RGB 色散与鼓点虚拟镜头推拉。
- **智能封面与 AI 视觉择位**：按需开启作为画面加分项；内置 4 级零 Key 封面解析（优先无损提取 MP3 ID3v2 / FLAC / M4A 内嵌封面与同目录图片，支持本地上传及免 Key 公开图源回退）；实时采样画布九宫格亮度并由 AI 自动避让主体落位，提供 `3D 悬浮卡`、`黑胶封套`、`电影徽标` 3 种融合形态，严格保留原背景光影。
- **自动歌词与多形态排版**：自动匹配同目录同名 `.lrc` 文件，支持标准时间轴与逐字卡拉 OK 时间轴；内置 `聚焦景深`、`影院字幕`、`杂志爆发` 与隐藏模式，支持歌词整体时间偏移微调。
- **多画幅与平台安全区**：支持 `16:9` / `9:16` / `1:1` 实时切换，提供抖音、B 站、小红书预览安全区参考线（导出时自动隐藏）与自定义频道印记。

### 4. BYOK AI 视觉导演与整曲情绪分镜

- **对话式调景 & 自定义 GLSL 自愈闭环**：输入自然语言即可调整色板、流速、律动强度、前景主体或现场编写自定义 WebGL2 GLSL 300 es 着色器；若生成的 GLSL 编译报错，引擎会自动收集真实 WebGL2 诊断日志回传模型静默修复；每次生成均保存场景快照，支持一键回滚历史版本。
- **整曲情绪分镜编排**：基于音频能量自动切分前奏、主歌、预副歌、副歌 Drop、间奏与尾奏，由 AI 导演为每段编排专属着色器、色板、后期档位与双着色器转场（`crossfade` / `beat-flash` / `zoom-cut`），底部极简分镜条支持点击任意段落试看与微调。

### 5. 本地无水印高清 MP4 导出

- 支持 `720p` / `1080p`、`30 fps` / `60 fps`、`标准 / 高画质 / 母带级` VBR 智能控码，兼顾发片清晰度与文件体积。
- 输出全平台秒播的 `H.264 (yuv420p) + AAC (44.1kHz Stereo) + faststart` 无水印 MP4；支持实时进度、编码帧率、预计剩余时间展示与随时安全取消。
- 支持在设置中自定义默认保存目录（Windows 存在可写 D 盘时默认落盘 `D:\prism-reel-download`，macOS/Linux 默认落盘至用户下载目录子文件夹）。

---

## 技术栈与架构设计

### 核心技术栈

| 领域       | 选型                                                                        |
| ---------- | --------------------------------------------------------------------------- |
| 包管理     | `pnpm 12+` Workspace + 自定义 `scripts/*.mjs` 构建编排                      |
| 运行时     | **Node.js `24+` (LTS)**（`.nvmrc` 锁定 `24`）                               |
| 语言       | **TypeScript `6.0.3`（strict）**                                            |
| 桌面容器   | `Electron 45+` + `tsc` + `tsc-alias` + `electron-builder 26`                |
| 渲染端前端 | `Rsbuild 2` + `Vue 3.5` + `Pinia 4` + `SCSS (BEM)`（自研轻量基础组件底座）  |
| 渲染内核   | 框架无关纯 TS `OGL` (WebGL2 GLSL 300 es) + `Canvas 2D` + `Web Audio`        |
| AI 导演    | 原生 `fetch` + SSE，运行于 Electron `UtilityProcess`（BYOK 多模型路由）     |
| 本地持久化 | Node 24 内置 `node:sqlite` + Electron `safeStorage` + `electron-store`      |
| 视频编码   | 内置 `ffmpeg-static` + GPU 硬件编码自动探测 + 零拷贝背压帧通道              |
| 工程质量   | `ESLint 10` + `Prettier 3` + `Husky` + `Commitlint` + `Rstest` + 打包端冒烟 |

### 进程隔离与数据流拓扑

```mermaid
flowchart TB
    Shared["packages/shared (跨进程唯一类型与常量契约)"]
    Preload["packages/preload (contextBridge 安全桥接 + MessagePort 透传)"]

    subgraph Renderer["apps/renderer (Rsbuild 2 + Vue 3)"]
        UI["Vue 3 + Pinia UI (12fps 节流状态同步)"]
        Engine["纯 TS RenderEngine (非响应式 rAF / OGL WebGL2 + Canvas 2D)"]
        AudioWorker["Web Worker (离线 60Hz FFT / BPM / Beat 分析)"]
    end

    subgraph Main["apps/main (Electron Main Process)"]
        Window["WindowManager (主题底色预设 + ready-to-show 零白屏)"]
        Store["SQLite (node:sqlite) + safeStorage 密钥加密"]
        ExportHost["ExportSessionRunner (Credit Window 背压 + 临时文件原子替换)"]
        AgentBridge["AgentBridge (按需懒启动 UtilityProcess)"]
    end

    AgentWorker["AI 导演 UtilityProcess (纯 Node + fetch / SSE)"]
    FFmpeg["FFmpeg 子进程 (NVENC / AMF / QSV / VideoToolbox / x264)"]

    Shared --> Main
    Shared --> Renderer
    Shared --> Preload

    UI -- "低频场景与参数指令" --> Engine
    Engine -- "12fps 节流快照" --> UI
    Engine <-- "Transferable Float32Array" --> AudioWorker

    Renderer <-- "受控 IPC" --> Preload
    Preload <-- "受控 IPC" --> Main

    Renderer -. "MessagePort 零拷贝二进制帧 + ACK 背压" .-> ExportHost
    ExportHost -- "stdin pipe + 离线混流音频" --> FFmpeg

    AgentBridge -- "utilityProcess.fork + MessageChannelMain" --> AgentWorker
    Renderer -. "MessagePort 流式 SSE / 场景补丁 / 情绪分镜" .-> AgentWorker
```

### 关键工程与安全红线

1. **纯净开源与密钥安全**：零云端商业依赖；BYOK API Key 仅通过 Electron 主进程 `safeStorage` 加密存储，绝不明文落盘或写入渲染进程 `localStorage`。
2. **严禁 Vue 响应式进入 60fps 渲染循环**：`apps/renderer/src/engine/**` 经 ESLint 强制禁止引入 `vue` / `pinia` / `vue-router` / `electron`，高频播放时间与频谱数组直接驱动画布。
3. **二进制零拷贝与背压防 OOM**：导出视频帧走 Transferable `ArrayBuffer` + `MessagePort` 直写 FFmpeg 管道，并受 Credit Window 背压约束，导出取消时绝不破坏用户既有文件。
4. **严格依赖边界**：单向依赖 `apps/* → @prism-reel/shared`、`@prism-reel/preload → @prism-reel/shared`，禁止 `apps/main` 与 `apps/renderer` 互相直接引用源码。

### 目录结构

```text
prism-reel/
├── apps/
│   ├── main/          # Electron 主进程（SQLite / safeStorage / FFmpeg 导出托管 / src/agent/ UtilityProcess / 打包配置）
│   └── renderer/      # Rsbuild 2 + Vue 3 工作台 + 纯 TS 动效渲染内核 (src/engine/)
├── packages/
│   ├── preload/       # Electron Preload 安全桥接包（受控业务 API 与 MessagePort 转发）
│   └── shared/        # 跨进程共享常量与类型（constants/ + types/ 双 barrel 导出）
├── scripts/           # dev.mjs 本地桌面开发编排，package.mjs 全仓编译与打包
├── assets/            # 品牌图标与打包资源
├── docs/              # 项目背景、技术选型、存储与主题设计文档
└── .rules/            # 按技术栈拆分的编码、性能与架构规范
```

---

## 快速开始

### 环境要求

- **Node.js** `>= 24.0.0`（项目根目录提供 `.nvmrc`，推荐直接使用 Node 24 LTS）
- **pnpm** `>= 12.0.0`
- 无需额外安装 FFmpeg、PostgreSQL 或 Docker，依赖安装完成即可直接开发与打包导出。

### 本地开发

```bash
# 1. 克隆仓库
git clone https://github.com/liangy0323/prism-reel.git
cd prism-reel

# 2. 安装全仓依赖
pnpm install

# 3. 启动桌面端开发会话（自动编译 shared/preload/main 并等待 Rsbuild 就绪后拉起 Electron）
pnpm dev
```

> 默认渲染开发端口为 `3166`，可通过环境变量 `RENDERER_DEV_PORT` 临时覆盖。退出 Electron 或按 `Ctrl+C` 即可结束会话。
>
> 如需体验 AI 视觉导演或整曲 AI 分镜，在应用右上角打开 **设置 → AI 模型** 配置任意支持的模型即可；若使用本地 **Ollama**，无需 API Key 即可完全离线运行。

### 常用命令

| 命令                                          | 说明                                                              |
| --------------------------------------------- | ----------------------------------------------------------------- |
| `pnpm dev`                                    | 启动完整桌面开发模式                                              |
| `pnpm package`                                | 按 `shared → preload → renderer → main` 顺序编译并生成当前平台包  |
| `pnpm package --dir`                          | 编译并生成免安装目录（输出至 `release/`），供本地实机验证         |
| `pnpm lint`                                   | 运行 ESLint 10 语法与架构依赖边界检查                             |
| `pnpm format` / `pnpm format:check`           | Prettier 代码格式化 / 风格检查                                    |
| `pnpm typecheck`                              | 全仓 TypeScript 6.0 严格类型检查                                  |
| `pnpm test`                                   | 运行全仓单元测试（Shared / Renderer Rstest / Main Node Test）     |
| `node apps/main/tests/smoke/packaged-app.mjs` | 对 `release/win-unpacked` 执行全链路端到端冒烟（含真实 MP4 导出） |

> 在无硬件 GPU 环境或模拟 CI 软渲染复测时，可通过环境变量 `PRISM_REEL_SMOKE_FORCE_CPU=1` 运行上述端到端冒烟脚本。

---

## 路线图（Roadmap）

- [x] **Phase 1 · 音乐视效工作台**：8 大流派 WebGL2 着色器、Web Worker 离线波形与鼓点分析、7 态声场、2-Pass 电影后期、4 级智能封面与 AI 择位、动态歌词、BYOK AI 视觉导演与 GLSL 自动修复、AI 整曲情绪分镜、GPU 硬件加速无水印 MP4 导出
- [x] **GitHub Releases 自动发版**：推送 `v*` 标签自动云端构建 Windows（`.exe` / `.zip`）与 macOS（Apple Silicon & Intel `.dmg` / `.zip`）安装包并附 SHA256 校验文件
- [ ] **角色陪伴与国风舞台模板（v0.2）**：支持透明视频角色层与音乐场景光影融合
- [ ] **更多垂直动效专家工作台**：卡点宣发工坊（Kinetic Launch）、数据动效工坊（Bar Chart Race 等）
- [ ] **国际化（i18n）与多语言工作台**：完善英文等语言界面支持

---

## 相关文档

- [项目背景与架构决策](./docs/background.md)
- [技术选型与总体架构](./docs/tech-stack.md)
- [本地存储与 BYOK 模型配置](./docs/storage-and-models.md)
- [UI 设计体系与多主题规范](./docs/design.md)
- [开发与架构指南](./AGENTS.md)

---

## 开源协议

本项目基于 [MIT License](./LICENSE) 开源，欢迎提交 Issue 与 Pull Request 共同完善。
