# PrismReel 迁移与底座重构指南（`prism-reel` → `prismreel`）

> 文档定位：本文档同时作为 **新会话快速接手说明书** 与 **架构迁移执行蓝图**。在开启新仓库 `prismreel` 的任意新会话时，先按「一、新会话必读上下文」建立全局认知，再按阶段推进。

---

## 一、新会话必读上下文（本地路径、阅读顺序与协作约定）

> 说明：作者在公司电脑与家里电脑上的本地工程路径**完全一致**，新会话可直接按以下绝对路径检索与对照。

| 角色                            | 本地绝对路径                       | 用途与读取要求                                                                                                  |
| ------------------------------- | ---------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| **1. 项目灵感与背景起源**       | `D:\github-project\ly-inspiration` | **新会话第一步必读**。了解项目最初的创意缘起、灵感原型、内容审美与产品初心。                                    |
| **2. 迁移原项目（原型演化仓）** | `D:\github-project\prism-reel`     | 完整的工程与业务演进参考仓，沉淀了全部已验证的桌面端底座、架构规则、渲染/导出/音频/AI 导演与 Three.js 3D 实践。 |
| **3. 迁移目标仓（纯净新仓）**   | `D:\github-project\prismreel`      | 新建主力开源仓库（去掉多余连字符 `-`，包作用域统一为 `@prismreel/*`），从纯净底座出发逐步演进。                 |

### 新会话推荐阅读顺序

1. 先查阅 `D:\github-project\ly-inspiration`，理解项目为什么而做、核心内容基因是什么；
2. 通读本文档（了解演进历程、产品红线、底座复刻清单、去连字符核对表、踩坑防回退备忘与阶段边界）；
3. 动手迁移具体模块时，按需对照 `D:\github-project\prism-reel` 中的 `AGENTS.md`、`.rules/*`、`docs/director.md`、`docs/ffmpeg.md`、`docs/storage-and-models.md` 与对应源码；原项目的 `docs/design.md` 仅作上一版 UI 心得参考，不强制约束新 UI。

### 作者背景与 AI 协作约定（新会话必守）

- **前端主权红线**：作者是 **11 年资深前端**，对 UI 质感、命名统一性与架构洁癖要求极高。Phase 0 的 `apps/renderer` **只留极简空入口**，前端 UI 重构与组件节奏完全由作者主导，AI 不得擅自塞入旧组件、旧布局、旧样式或未要求的前端样板。
- **开发流偏好**：复杂改造前先对齐方案并落文档 → 编码 → 严格按 `.rules/*` 与自动化门禁验收；作者常采用双模型分工（一方写代码、一方深度评审）。
- **本机环境与网络**：开发机为 **Windows（PowerShell 5.1）**，命令拼接用 `;` 而非 `&&`/`||`；部分环境可能无法直接 `git push`，如遇推送受限，输出可直接复制执行的 Git 命令/脚本由作者在本地执行即可。

---

## 二、项目演进历程（我们如何一步步走到今天）

了解这段演化史非常重要，新会话切勿走回头路、重踩已经定论的坑：

### 阶段 1：固定模板与流派预设期（最初形态）

- 最初聚焦「音乐视效」场景，手工打造了 8 套固定流派 WebGL2 程序着色器预设（流体丝绸极光、霓虹光柱舞台、午夜迷醉柔光、熔金黑曜冲击、暮色丁达尔云海、深空引力星环、墨韵玉岚山水、港风霓虹雨街）。
- 同时把硬核桌面底座彻底跑通：Electron 45 + Rsbuild 2 + Vue 3.5 + Pinia 4 + TS 6.0.3 strict、60fps GPU YUV420p 零拷贝 FFmpeg 导出 + 背压窗口、Web Worker 音频波形/BPM/段落分析、7 态 Web Audio / OfflineAudioContext 空间声场（8D / Slowed+Reverb / Lo-Fi 等）、4 级零 Key 封面解析、3 级自动歌词、受控本地自更新器、Windows + macOS 双端 GitHub Actions Release（已实打实发布过 `v0.1.0`）。
- **暴露的局限**：只靠固定流派模板，用户新鲜感一过就会觉得像“套壳换皮工具”，拉不开与普通模板软件的代差。

### 阶段 2：初级提示词控制期（只能听懂简单参数指令）

- 接入本地 BYOK AI 视觉导演（独立 `UtilityProcess` + SSE 流式输出），最初使用 `scene-json` / `image-search` 简单围栏协议。
- **真机实测暴露的典型问题**：
  - AI 只能听懂改配色、改画幅、套 8 套预设等简单指令，面对多步复合指令（如同时要求保留原图、竖屏 contain、压暗保护歌词、加水印、电影胶片、8D 声场、自动裁剪高潮段、联网搜图）经常丢动作或彼此覆盖；
  - 缺乏原图保护机制：用户上传本地照片后，AI 经常擅自用程序化预设替换掉原图；
  - 生成整曲分镜时永远在 8 套固定预设里机械轮换，甚至覆盖掉用户明确要求保留的原图，且导演感知不到分镜接管后的真实画面；
  - 起始页带音频与指令跳转制作页时，曾出现音频仍在后台解码而导演提前发起导致跳过声场/裁剪的竞态问题。

### 阶段 3：真正通用 AI Agent 导演底座成形期（多媒介造物 + 自愈闭环）

- 对 AI 导演做了系统级架构升级：
  - 统一升级为现代工具动作协议（`director-actions`）+ 独立代码/场景围栏（`glsl` / `scene-3d`）；
  - 建立 **宿主强校验 + `studio-reflect` 自动反思自愈闭环**（参数非法自动修正、WebGL2 着色器编译报错带日志自动修复最多 2 次）；
  - 接入 `markdown-it-ts` + `morphdom` 真流式 Markdown 回复、多阶段实时进度步骤条、操作轨迹、原子化 SQLite 版本事务提交与草稿冲突合并；
  - 引入图像视觉观测（全图 `64×64` 主体焦点 + 裁切口 `96×96` 主色/色温/歌词区亮度）与音频就绪屏障，补齐真机竞态与原图保护（`image-backdrop` + `image-cinema` 原图电影运镜分镜）。
- **第三轮真机实测带来的三条决定性产品共识**：
  1. **8 套内置预设永远仅用于“快捷体验”，AI 导演严禁再做任何预设匹配**：用户上传歌曲说“根据歌曲生成意境画面”时，必须 100% 现场原创，绝不再偷懒匹配“午夜迷醉柔光”等预设，也不再在回复里说模板名称。
  2. **纯 2D 片段着色器有物理天花板，必须升级为「三媒介舞台架构」**：当用户提出“能不能 3D 建模一个唱片机”时，纯 2D GLSL 接不住具象 3D 物体；同时因为 Electron 渲染端实行严格 CSP（`script-src 'self'`，禁用 `'unsafe-eval'`），必须采用 **按需懒加载 Three.js + 零 `eval` 声明式 3D 场景图（`custom-3d` / `scene-3d`）**，并与现有 2-Pass 电影后期、GPU 转场、Canvas 2D 歌词及 60fps GPU YUV420p 导出无缝合流。由此确立 AI 导演三大造物媒介：
     - **真实影像（`image-backdrop`）**：原图电影级运镜与多图混剪；
     - **原创 2D 光影（`custom` GLSL 300 es）**：抽象氛围、极光、星云、流体、雨雾；
     - **原创 3D 舞台（`custom-3d` Three.js）**：3D 黑胶唱片机、磁带机、水晶棱镜、琴键、立体空间与 3D 多机位分镜。
  3. **快捷灵感画廊升级方向（场景灵感 2.0）**：在 Phase 3 迁回音乐视效时，淘汰平庸旧 2D 模板，保留最出彩的 2D 经典（如「流体丝绸极光」「深空引力星环」「墨韵玉岚山水」），其余主槽位升级为高引流 **3D 旗舰场景**（如 3D 复古黑胶唱片机、3D 棱镜声浪雕塑、3D 透明复古磁带机、3D 悬月琉璃琴键、3D 赛博霓虹长廊），并做好 9:16 竖屏视锥补偿与预烘焙 `.webp` 0ms 秒开。

### 阶段 4：决定迁移至 `D:\github-project\prismreel`（轻装再出发）

- 经过前三阶段的实战验证，产品方向、AI 导演范式、桌面性能与安全红线已经彻底清晰。
- 但 `D:\github-project\prism-reel` 累积了探索期的历史兼容包袱：5 套早已下线的 legacy shader、旧 `scene-json / image-search` 双轨解析、SQLite 多版本迁移、以及若干膨胀到近千行的业务单体文件（如 `music-project-service.ts` 1360 行、`use-studio-cover-storyboard.ts` 997 行、`director-prompt.ts` 984 行）。
- 加上品牌名去掉 `-` 更名为 `prismreel` 更纯粹，以及作者即将亲自开展一轮前端 UI 重构，此时选择 **「1:1 精选复刻纯净底座 → 零负担重构前端 → 分阶段以终极形态迁入引擎与多工坊业务」**，性价比最高、架构最干净。

> **为什么不完全从零手重写？**
> 原项目 `D:\github-project\prism-reel` 中 85% 的底层基础设施（Electron 安全壳、Windows/macOS 打包与 CI Release、`ffmpeg-static` ASAR 解包、60fps GPU YUV420p 导出背压、BYOK `safeStorage` 加密、SHA-256 断点续传自更新、UtilityProcess SSE 流式网关、ESLint 10 边界校验）均已经过真机与 CI 充分验证。1:1 复刻这套纯净底座，可以省下 1~2 周重复踩坑的成本，同时彻底卸掉业务历史包袱。

---

## 三、如何保证底座绝对干净（Clean-Base 红线与文件清单）

### 1. 纯净底座 3 条铁律

1. **零业务词汇残留**：Phase 0 底座完成后，全仓搜索 `music-visual`、`musicVisual`、`lyric`、`vinyl`、`storyboard`、`velvet-bokeh` 等业务词必须为 **0 命中**。
2. **渲染端严格空入口**：Phase 0 的 `apps/renderer` 不搬运任何旧 `base-*` 组件、旧布局壳、旧样式体系或旧业务 Store，也不预装 `three` / `markdown-it-ts` / `morphdom` / `@lucide/vue` 等前端 UI/图形重包，仅保留构建配置、严格 CSP、自动导入、零白屏启动脚本、极简 `App.vue` 与 `window.electronAPI` 类型声明。
3. **工程与安全红线不退让**：继续严格执行 4 包单向依赖、`Node >= 24`、`pnpm 12+`（沿用 `pnpm-workspace.yaml` 的 `catalog:` + `allowBuilds:`）、**`TypeScript 6.0.3` 固定版本 strict**、`ESLint 10` 边界检查、`Prettier 3`、`Husky / Commitlint`、严格 CSP（`script-src 'self'`，禁用 `'unsafe-eval'`）、`contextIsolation + sandbox` 与 `safeStorage` 凭据加密。

### 2. 文件级「1:1 复刻」与「显式剥离」清单（源：`D:\github-project\prism-reel`）

#### （1）根工程、资源、脚本与 CI/CD

| 类别       | 从 `D:\github-project\prism-reel` 复刻的文件                                                                                                                                                                                                                                                            | 迁移时同步清理项                                                                   |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| 根配置     | **`.gitattributes`（必须在首次 `git add` 前就位！）**、`package.json`、`pnpm-workspace.yaml`（含 `catalog:` 与 `allowBuilds:`）、`.nvmrc`、`tsconfig.base.json`、`eslint.config.mjs`、`.prettierrc`、`.prettierignore`、`.editorconfig`、`.gitignore`、`commitlint.config.mjs`、`.husky/*`、`.vscode/*` | 全部 `@prism-reel/*` → `@prismreel/*`；移除旧业务专属 lint 例外；确保换行符统一 LF |
| 品牌资源   | `assets/prism-reel.png`、`assets/prism-reel.svg`                                                                                                                                                                                                                                                        | 重命名为 `assets/prismreel.png`、`assets/prismreel.svg`                            |
| 编排脚本   | `scripts/dev.mjs`、`scripts/package.mjs`、`scripts/release-helper.mjs`、`scripts/verify-packaged-ffmpeg.mjs`、`scripts/build-macos-arm64-ffmpeg.sh`                                                                                                                                                     | 按第四节更名核对表统一改为 `prismreel` / `liangy0323/prismreel`                    |
| CI/CD      | `.github/workflows/ci.yml`、`.github/workflows/release.yml`                                                                                                                                                                                                                                             | 同步产物名 `prismreel-*` 与 Phase 0 底座冒烟脚本                                   |
| 规范与文档 | `AGENTS.md`、`.rules/*`、`docs/tech-stack.md`、`docs/ffmpeg.md`、`docs/publish.md`、`docs/storage-and-models.md`                                                                                                                                                                                        | **不搬运** `docs/local-*.md`、`docs/init-plan.md` 等过程草稿                       |

#### （2）`packages/shared`（仅保留 6 组纯通用跨进程契约）

- **1:1 复刻（剥离音乐业务字段）**：
  - `constants/modules/`: `ipc.ts`（仅 `app / window / theme / model / update / agent / export`）、`theme.ts`、`model.ts`、`update.ts`（更新仓库路径为 `liangy0323/prismreel`）
  - `types/modules/`: `electron.ts`（仅暴露通用 `window.electronAPI`）、`theme.ts`、`model.ts`、`update.ts`、`protocol.ts`（通用 Agent 生命周期、状态、错误与取消协议）、`director.ts`（通用进度阶段、动作轨迹结构）
- **明确剥离（留待 Phase 2/3）**：
  - `constants/modules/{music-visual,scene}.ts`、音乐专属工具定义、`types/modules/{music-visual,scene}.ts`

#### （3）`packages/preload`（纯通用安全桥接）

- 复刻 `packages/preload/src/index.ts`、`package.json`、`tsconfig.json` 与 `esbuild` 打包配置，仅通过 `contextBridge.exposeInMainWorld('electronAPI', ...)` 暴露 `app / window / theme / model / update / agent / export`，移除全部 `musicVisual` 桥接。

#### （4）`apps/main`（完整纯净桌面端与底层服务）

- **1:1 复刻**：
  - 打包与脚本：`package.json`、`tsconfig.json`、`electron-builder.base.yml`、`electron-builder.prod.yml`、`scripts/after-pack.mjs`
  - 入口与常量：`src/main.ts`、`src/constants/modules/{agent,app,window}.ts`（注：`com.prismreel.app` / `com.prismreel.dev` / 端口 `3166` 本身无连字符，直接沿用）
  - 工具模块：`src/utils/modules/{env,ffmpeg-path,paths,renderer-url}.ts`
  - 通用类型：`src/types/modules/{agent,database,export,store,update}.ts`（清理 `database.ts` 中音乐表行类型）
  - 核心服务：`src/core/{window-manager,database-service,store-service,secret-service,theme-service,model-service,update-semver,update-manifest,update-runner,update-service,export-dir-resolver,export-dir-service,export-session-runner,ffmpeg-args,ffmpeg-export-service}.ts`（`database-service.ts` 保留 `VACUUM INTO` 升级前备份机制，但 Schema 精简为干净 v1，仅建 `ai_models` 表）
  - 通用 Agent 壳：`src/agent/{index,worker}.ts`、`src/agent/modules/{bridge,llm-stream,director-fences}.ts`
  - 通用 IPC：`src/ipc/{index,renderer}.ts`、`src/ipc/modules/{app,window,theme,models,update,agent,export}.ts`
  - 底座单元测试：`tests/unit/{export-dir-resolver,export-session-runner,ffmpeg-args,update-manager}.test.mjs`
  - 底座冒烟测试：精简版 `tests/smoke/packaged-app.mjs`（验证打包冷启动、窗口控制、主题 IPC、零控制台报错）
- **明确剥离（留待 Phase 3 按新架构迁入）**：
  - `src/core/music-{project,asset,audio,cover}-*.ts`
  - `src/ipc/modules/music-visual.ts`
  - `src/agent/handlers/music-visual.ts`、`src/agent/modules/director-prompt.ts`
  - `tests/unit/{director-prompt,director-turn-store,music-asset-store,music-cover-service}.test.mjs`

#### （5）`apps/renderer`（Phase 0 极简空入口）

仅保留以下最小骨架，其余全部由作者在 Phase 1 亲自主导节奏建设：

- 构建与测试配置：`package.json`（只装 `vue`、`pinia`、`vue-router`、`@prismreel/shared` 与 Rsbuild/Sass/AutoImport/Rstest 开发依赖）、`tsconfig.json`、`rstest.config.ts`、`build/rsbuild.{base,dev,prod}.config.ts`（保留严格 CSP `script-src 'self'`、`unplugin-auto-import`、SCSS 配置）
- 启动入口：`index.html`、`public/theme-init.js`、`src/main.ts`、`src/App.vue`（极简空入口）、`src/types/env.d.ts`（挂接 `window.electronAPI` 类型与静态资源声明）
- 1 条最小化 `tests/unit/smoke.test.ts` 验证 Rstest 管线畅通

### 3. 目标目录骨架（面向多工坊长期演进）

```text
D:\github-project\prismreel\
├── assets/
│   ├── prismreel.png
│   └── prismreel.svg
├── apps/
│   ├── main/
│   │   ├── electron-builder.{base,prod}.yml
│   │   ├── scripts/after-pack.mjs
│   │   └── src/
│   │       ├── constants/
│   │       ├── core/          # 通用窗口、SQLite、存储/加密、模型、主题、自更新、通用导出
│   │       ├── agent/
│   │       │   ├── modules/   # bridge、llm-stream、通用围栏读取器
│   │       │   └── studios/   # [Phase 3+] 各业务工坊独立注册的 Agent Handler
│   │       ├── ipc/
│   │       │   ├── modules/   # 通用 IPC（app/window/theme/models/update/agent/export）
│   │       │   └── studios/   # [Phase 3+] 各业务工坊独立注册的 IPC 模块
│   │       └── studios/       # [Phase 3+] 各业务工坊独立的仓储、资产与领域服务
│   └── renderer/src/
│       ├── main.ts            # [Phase 0] 极简空入口
│       ├── App.vue            # [Phase 0] 极简空入口
│       ├── styles/            # [Phase 1] 作者主导全新 UI 设计体系
│       ├── components/        # [Phase 1] 作者主导原子组件与通用交互组件
│       ├── layouts/           # [Phase 1] 作者主导全新工作台主壳
│       ├── engine/            # [Phase 2] 通用纯 TS 渲染内核（WebGL2 / 懒加载 Three.js / YUV420p 导出）
│       └── studios/           # [Phase 3+] 音乐视效、卡点宣发、数据动态等独立业务工坊
├── packages/
│   ├── preload/
│   └── shared/
├── scripts/
├── .rules/
└── docs/
```

---

## 四、全仓去连字符更名精确核对表（`prism-reel` → `prismreel`）

除所有 `package.json` / `import` 中的 `@prism-reel/*` → `@prismreel/*` 与根包名 `prism-reel` → `prismreel` 外，以下 **10 处容易漏改的硬编码标识** 在 Phase 0 必须逐一替换，完成后用全文检索确认 `prism-reel` 为 **0 命中**：

| 序号 | 原文件位置                                                                       | 原值                                                   | 目标新值                                             |
| ---- | -------------------------------------------------------------------------------- | ------------------------------------------------------ | ---------------------------------------------------- |
| 1    | `assets/` + `electron-builder.base.yml` + `apps/main/src/utils/modules/paths.ts` | `prism-reel.png` / `prism-reel.svg`                    | `prismreel.png` / `prismreel.svg`                    |
| 2    | `apps/main/electron-builder.prod.yml`                                            | `extraMetadata.name: prism-reel`                       | `extraMetadata.name: prismreel`                      |
| 3    | `apps/main/src/constants/modules/agent.ts`                                       | `AGENT_SERVICE_NAME = 'prism-reel-agent'`              | `'prismreel-agent'`                                  |
| 4    | `apps/main/src/core/database-service.ts`                                         | `DATABASE_FILENAME = 'prism-reel.db'`                  | `'prismreel.db'`                                     |
| 5    | `apps/main/src/core/export-dir-resolver.ts`                                      | `'prism-reel-download'` / `'.prism-reel-write-probe-'` | `'prismreel-download'` / `'.prismreel-write-probe-'` |
| 6    | `apps/main/scripts/after-pack.mjs`                                               | `'prism-reel-ffmpeg-'`                                 | `'prismreel-ffmpeg-'`                                |
| 7    | `packages/shared/src/constants/modules/update.ts`                                | `UPDATE_GITHUB_REPO = 'liangy0323/prism-reel'`         | `'liangy0323/prismreel'`                             |
| 8    | `scripts/release-helper.mjs`                                                     | `github.com/liangy0323/prism-reel/...`                 | `github.com/liangy0323/prismreel/...`                |
| 9    | `.github/workflows/release.yml`                                                  | `prism-reel-${{ matrix.name }}` / `prism-reel-*`       | `prismreel-${{ matrix.name }}` / `prismreel-*`       |
| 10   | 对应单元测试断言与注释                                                           | `prism-reel-download` 等旧断言                         | 同步更新为 `prismreel-download`                      |

> 注：`com.prismreel.app`、`com.prismreel.dev`、`PrismReel` 本身不含连字符，直接沿用即可。

---

## 五、分阶段逐步迁移路线（Phase 0 → Phase 4）

坚持 **“每阶段独立可运行、门禁全绿、可随时封板”**，拒绝一次性大爆炸搬家：

### Phase 0：纯净底座落盘与门禁验证

- 在 `D:\github-project\prismreel` 初始化全新 Git 仓库（**先建 `.gitattributes` 再首次提交**）；
- 按「三、2」与「四」完成 1:1 底座复刻并彻底清除 `prism-reel` 残余命名；
- 将 `database-service.ts` 精简为干净 v1 基线，将 `agent/worker.ts` 升级为可注册空调度壳；
- 跑通 `pnpm format:check`、`pnpm lint`、`pnpm typecheck`、`pnpm test`、`pnpm dev`、`pnpm package --dir` 及底座冒烟测试，提交首条干净基线 commit。

### Phase 1：作者主导前端 UI 重构与系统壳建设

- 在零历史包袱的 `apps/renderer` 上，由作者按自己的审美与节奏重建主题系统、主壳布局、原子组件库与设置中心（主题/强化色/模型配置/检查更新）；
- AI 仅按作者节奏配合联调 Phase 0 已就绪的主进程 IPC，并同步沉淀新版 `docs/design.md`。

### Phase 2：通用渲染中台与通用 AI 交互基建迁入

- 从 `D:\github-project\prism-reel` 提炼纯通用、无业务耦合的中台能力并迁入：
  - **通用 AI 交互层**：`agent-client`、`agent-turn-runner`、流式 Markdown（`markdown-it-ts` + `morphdom`）、进度步骤与动作轨迹协议；
  - **通用 60fps 导出内核**：`yuv-packer`、`render-dimensions`、`runMp4Export`（Transferable `ArrayBuffer` + Credit Window 背压）；
  - **通用纯 TS 双模态图形引擎**：WebGL2 2-Pass FBO 电影后期/转场管线 + 严格 CSP 零 `eval` 的按需懒加载 Three.js 声明式 3D 舞台引擎（直接吸收 `prism-reel` 中最新验证过的 `Custom3DSceneSpec` + `PMREM` 影棚光影 + 程序纹理成果）。

### Phase 3：「音乐视效」作为 1 号标准工坊纯净迁回（`studios/music-visual`）

- 挂接到全新 UI 与通用中台上，彻底丢弃原项目的全部历史债：
  - 仅保留唯一现代协议（`director-actions` + `glsl` + `scene-3d`），零旧围栏兼容代码；
  - 彻底清除 5 套 legacy shader，落实「快捷预设仅用于快速体验，AI 导演 100% 原创（2D GLSL / 3D Three.js / 原图电影运镜）」；
  - 同步上线 **场景灵感 2.0**（王牌 3D 旗舰如 3D 复古黑胶唱片机、棱镜声浪雕塑、透明复古磁带机、悬月琉璃琴键、赛博霓虹长廊 + 精选经典 2D，保留预烘焙 `.webp` 0ms 秒开与 9:16 竖屏视锥补偿）；
  - 补齐单测与端到端导出回归后，对 1 号工坊正式**封版（Freeze）**。

### Phase 4：横向扩展新工坊与新仓正式发版

- 按同一套工坊规范接入 2 号/3 号场景（如「卡点宣发」「数据动态」），验证多工坊解耦效果，通过新仓库 GitHub Actions Release 自动发布 `prismreel v0.1.0`。

---

## 六、迁移过程中的渐进式优化清单（边迁边提纯）

每迁入一个模块，只顺手做对应的定点优化，绝不盲目过度设计：

| 优化维度                    | 原仓 `prism-reel` 痛点                                                                                                                  | 新仓 `prismreel` 的渐进式优化方案                                                                                       | 落地阶段          |
| --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- | ----------------- |
| **1. 工坊注册表解耦**       | 主进程 `ipc/index.ts`、`agent/worker.ts`、`database-service.ts` 直接硬编码 import `music-visual`                                        | 改为显式注册机制（`registerStudioIpc`、`registerStudioAgentHandler`、`registerStudioSchema`），底座永不反向依赖具体工坊 | Phase 0           |
| **2. 导出底层业务剥离**     | `ffmpeg-args.ts` 与 `export-session-runner.ts` 中少量选项隐含音乐 8D 声场假设                                                           | 底座保留纯通用视频帧 + 音频源/WAV 混流封装；音乐专属声场滤镜链作为扩展插件留在 `studios/music-visual`                   | Phase 0 → Phase 3 |
| **3. 单文件职责瘦身**       | 业务层出现 3 个近千行大文件（`music-project-service.ts` 1360 行、`use-studio-cover-storyboard.ts` 997 行、`director-prompt.ts` 984 行） | 迁移业务时设定**单文件软上限 ~350 行**：仓储/校验/提示词/解析/封面/分镜各自独立拆文件，模块边界与单测一一对应           | Phase 3           |
| **4. 唯一真相源（零双轨）** | 同时维护新旧围栏协议、16 个新旧 shader ID、v1→v4 数据库升级                                                                             | 新仓只保留最新唯一协议与干净 v1 Schema，所有冗余历史兼容分支直接删除                                                    | Phase 0 & Phase 3 |
| **5. 首屏包体与懒加载防线** | 随功能增加容易误把重型库打进首屏主包                                                                                                    | 每阶段核对 Rsbuild 产物报告：`three` 等重型图形库强制走独立动态 `import()` 异步 chunk，起始页 0 加载、0 冷编译          | Phase 2 & Phase 3 |
| **6. 文档与测试常绿**       | 过程草稿 `local-*.md` 与正式文档混杂                                                                                                    | 正式仓库只维护“当前真相文档”（`AGENTS.md`、`.rules/*`、`docs/` 正式设计），每迁一个模块同步迁入并补全单测，保持全绿     | 全阶段            |

---

## 七、历史生产踩坑防回退备忘录（血泪清单）

以下 6 条坑都在 `prism-reel` 真实踩过并付过代价，迁移后严禁回退：

1. **Windows / CI 换行符炸 205 个文件**：`.gitattributes`（`* text=auto eol=lf`）必须在首次 `git add` 前就位，防止 GitHub Actions Windows Runner 的 `core.autocrlf=true` 让 `pnpm format:check` 失败。
2. **`ffmpeg-static` 打包不可执行 & macOS ARM64 兼容**：必须保留 `electron-builder.base.yml` 的 `asarUnpack: ['**/ffmpeg-static/**']`、`apps/main/scripts/after-pack.mjs`、`scripts/build-macos-arm64-ffmpeg.sh`、`scripts/verify-packaged-ffmpeg.mjs` 以及打包态 `app.asar.unpacked` 路径改写。
3. **Electron 严格 CSP 零 `'unsafe-eval'`**：`apps/renderer/build/rsbuild.base.config.ts` 保持 `script-src 'self'` 且开发态禁用 eval 类 sourcemap；所有 AI 3D 场景必须走声明式 JSON 场景图，禁止 `eval` / `new Function`。
4. **开源纯净 + 国内网络友好**：100% 开源无云端账号/计费；BYOK API Key 只走主进程 `safeStorage` 加密；自更新器必须保留可选 HTTPS 镜像加速前缀与离线校验安装路径。
5. **60fps 渲染性能红线**：`currentTime` / 频谱数组严禁进 Vue 响应式；严禁在 60fps 画布上方大面积叠加多层 `backdrop-filter: blur()`；导出严禁 Base64/JSON IPC，只走 Transferable `ArrayBuffer` + Credit Window 背压。
6. **工具链版本锁定与自动导入纪律**：固定 `TypeScript 6.0.3`、`Node >= 24`、`pnpm 12+`（`pnpm-workspace.yaml` 保留 `allowBuilds` 白名单）；启用 `unplugin-auto-import` 后，ESLint 禁止手动重复 `import { ref, computed, watch } from 'vue'` 等已自动导入 API。

---

## 八、每阶段完成验收门禁（Done Definition）

任一阶段宣称完成前，必须全部通过以下 4 项检查：

1. `pnpm format:check`、`pnpm lint`、`pnpm typecheck`、`pnpm test` 全部退出码为 `0`；
2. `pnpm dev` 冷启动无白屏，控制台零 Vue 警告、零 CSP 违规、零未捕获异常；
3. `pnpm package --dir` 产出免安装目录并通过冒烟验证；
4. 边界审计全绿：4 包单向依赖无越界、`engine/**` 零 Vue/Pinia/Electron、`agent/worker` 零 `electron`、零 `:deep()`、零明文 API Key 落盘，且 Phase 0 全仓搜索 `prism-reel` 与 `music-visual` 均为 `0` 命中。

---

## 九、新会话开场引导词模板（直接复制使用）

在公司或家里开启新仓库 `D:\github-project\prismreel` 的新会话时，直接粘贴以下指令即可完成上下文交接：

```text
请先按以下顺序阅读本地上下文，不要跳过：
1. 读取 D:\github-project\ly-inspiration 了解项目最初的创意起源与背景；
2. 通读 D:\github-project\prism-reel\docs\migration-to-prismreel.md 了解完整演进历程、纯净底座红线与迁移规划。
读完后简明复述你的理解，并确认我们接下来按 Phase 0 在 D:\github-project\prismreel 开始执行（注意 apps/renderer 只留极简空入口，前端节奏由我主导）。
```
