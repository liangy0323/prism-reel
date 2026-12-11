# PrismReel 通用 AI 视觉导演（Studio Agent）架构设计文档

> 状态：**Stage 1–3 已接入音乐视效** · 方案基线：`v0.1.5`（`5106b2a`） · 更新日期：2026-12-11
> 关联规范：[项目背景](./background.md) · [开发与架构指南](../AGENTS.md) · [UI 设计体系](./design.md) · [本地图片背景问题复盘](./director-local-image-background-issue.md)

---

## 1. 产品形态定锚：为什么必须现在沉淀通用 Agent 底座

经过「音乐视效」从原型到 `v0.1.5` 的完整实战验证，PrismReel 真正清晰的产品结构已经浮现：

- **唯一核心主干（产品灵魂）**：**对话式 AI 视觉导演 Agent → 驱动确定性 60fps 舞台渲染 → 本地零拷贝无水印导出**。
- **左翼加分项（快速起手）**：场景灵感画廊与个人模板，负责让用户 3 秒看见画质天花板、零门槛进入状态。
- **右翼加分项（专业精调）**：AI 增强抽屉、波形裁剪、微调面板，负责让专业创作者在 AI 搭好 80% 骨架后，手动将最后 20% 细节拧到满分。

这里有一条极其关键的设计原则：**可视化精调面板与 AI 视觉导演必须操纵同一份状态真相源，并共享同一套纯校验、状态归约与持久化原语**，而不是两套割裂的系统。

之所以要在开建第二个工坊（「卡点宣发」「数据动效」等）之前停下来建设本文档所述的通用 Agent 底座，原因非常现实：

1. **避免多工坊重复造轮子**：流式 Markdown 渲染、实时阶段进度反馈、多附件受控落盘、未配模型拦截与自动续发、动作前置校验、单事务防假版本卡、校验/编译失败静默自愈、执行轨迹展示与持久化——这些能力与“音乐”本身无关，是所有视频工坊的共同骨架。
2. **让 Agent 真正成为与“套模板工具”拉开代差的护城河**：只有当用户在左侧对话框里说出一句复杂人话，导演就能**看懂画面、透明播报每一步处理进度、调动工作台全套工具、展示可追溯执行轨迹并在出错时自己兜底修正**，PrismReel 才真正是一款 AI 原生创作 Agent，而不是“带了个聊天框的预设播放器”。
3. **务实演进，先闭环再抽象**：Stage 1 先沉淀通用的动作契约、流式呈现与执行状态机，在「音乐视效」内完整闭环跑通并验收；精确的跨工坊插件注册接口留待第 2 个工坊（「卡点宣发」）接入、暴露真实跨工坊差异后再正式定型，避免过早抽象。

---

## 2. 现状审计（基于 `v0.1.5` / `5106b2a`）

### 2.1 `v0.1.5` 已经打好的重要地基

1. **统一通用输入入口**：[`PromptComposer`](../apps/renderer/src/components/business/prompt-composer/index.vue) 已收口起始页与制作页交互，统一支持多类型附件队列、粘贴本地图片路径显式确认导入（[`local-path-detector.ts`](../apps/renderer/src/components/business/prompt-composer/utils/local-path-detector.ts)）、未配模型发前弹窗拦截与关闭设置后精确续发一次（[`use-composer-model-resume.ts`](../apps/renderer/src/components/business/prompt-composer/composables/use-composer-model-resume.ts)）。
2. **受控磁盘资产存储与显存隔离**：主进程 [`music-asset-store.ts`](../apps/main/src/core/music-asset-store.ts) 实现了白名单校验、真像素解码、`2560px` 缩放、`manifest.json` 原子写入、项目/模板独立副本及删除联动清理；渲染端 [`use-studio-background-assets.ts`](../apps/renderer/src/views/music-visual/components/studio-view/composables/use-studio-background-assets.ts) 使用非响应式普通 JS `Map`（12 张 LRU），严格隔离「导入附件」与「切换舞台背景」。
3. **预览与双导出同构的图片背景管线**：新增内置参数化 `image-backdrop` GLSL 300 es 着色器，打通实时预览、2-Pass FBO 后期、双着色器转场以及 GPU YUV420p / RGBA 双路径导出。
4. **诚实执行与隔离纪律**：确立了“`summary` 不单独触发补丁、纯说明或失败不建版本卡、严禁虚构不存在的按钮、外部搜图仅发预定义抽象英文氛围词”等生产级 Agent 底线。

### 2.2 当前仍卡住「真 Agent」与「多工坊复用」的 6 个结构性局限

| #   | 结构性局限                          | 现状代码证据                                                                                                                                                                        | 直接后果                                                                                                               |
| --- | ----------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| 1   | **工具面只接通不足 40%**            | [`director-prompt.ts`](../apps/main/src/agent/modules/director-prompt.ts#L398-L480) 仅支持 `shaderId / backgroundImage / palette / intensity / speed / foregroundMode / lyricStyle` | 用户说“改 9:16 竖屏发抖音、开 Slowed + Reverb、加胶片颗粒、歌词调小加水印、裁副歌 30 秒并分镜”时，超过一半诉求无法执行 |
| 2   | **正则硬猜 + 编排文件过度膨胀**     | [`use-studio-director.ts`](../apps/renderer/src/views/music-visual/components/studio-view/composables/use-studio-director.ts) 已达 **1,535 行**，内含近 300 行意图/防幻觉正则       | 规则分散在 Prompt 文案、正则判定和补丁合并三处，维护成本随能力增长呈指数上升                                           |
| 3   | **单动作互斥 + 两步写库非原子**     | [`use-studio-director.ts`](../apps/renderer/src/views/music-visual/components/studio-view/composables/use-studio-director.ts#L849) 搜图掐死补丁；`L974` 存项目与 `L1095` 存消息分离 | “找几张雨夜图顺便改 9:16”会掐死后半句；两步写库间异常会导致舞台变更与版本记录脱节                                      |
| 4   | **无视觉感知（盲人导演）**          | [`buildMusicDirectorUserPrompt`](../apps/main/src/agent/modules/director-prompt.ts#L226-L237) 仅提供文件名与宽高                                                                    | 模型看不见主体构图、冷暖主色与歌词区实际裁切亮度，焦点与压暗全靠盲猜                                                   |
| 5   | **无透明行动轨迹，校验拒绝即中断**  | 仅 `music-repair` 有 GLSL 编译自愈；其他冲突/非法参数直接报错终止                                                                                                                   | 用户看不到 Agent 到底拧了哪些旋钮；偶发模型输出冲突时体验生硬                                                          |
| 6   | **纯文本气泡 + 缺少细粒度阶段进度** | [`director-panel.vue`](../apps/renderer/src/views/music-visual/components/studio-view/components/director-panel.vue#L157) 仅 `<p>{{ content }}</p>`，状态栏只有单一静态提示文本     | 长回复缺乏结构化 Markdown 排版与防闪烁流式渲染；导入压缩图片、构思场景、编译校验、落盘等等待过程黑盒不透明             |

---

## 3. 总体架构：通用 Studio Agent 底座 + 渐进式场景演进

### 3.1 分层与跨进程边界

架构严格遵守 [`AGENTS.md`](../AGENTS.md) 的四包单向依赖、`apps/renderer/src/engine/**` 纯 TS 洁净度、`apps/main/src/agent/worker.ts` 与 `handlers/**` 纯 Node 运行时，以及 `safeStorage` 凭据绝不回传渲染端的安全红线：

```mermaid
flowchart TB
    subgraph Renderer["apps/renderer（工作台与渲染进程）"]
        Composer["通用 PromptComposer\n多附件 · 路径/链接确认 · BYOK 自动续发"]
        RenderUI["通用对话呈现层\nDirectorMessageMarkdown（markdown-it-ts + morphdom）\nDirectorProgressSteps · DirectorActionTrace"]
        Runner["通用 AgentTurnRunner\n阶段进度 · 并发冲突保护 · 单事务提交 · 反思自愈"]
        Domain["工坊领域执行层（首阶段：音乐视效）\n纯校验/状态归约原语 · 领域工具 · 硬约束 · 本地视觉观测"]
        Engine["纯 TS engine/\n确定性 renderAt(t) · 10ms 视觉观测 · 60fps 零响应式"]
    end

    subgraph Shared["packages/shared（唯一契约真相源）"]
        Contract["DirectorToolCall · DirectorActionTraceItem · DirectorProgressStage\nAgentClientMessage / AgentServerMessage"]
    end

    subgraph Main["apps/main（主进程 · 权限与存储边界）"]
        Assets["受控项目资产仓库\nuserData/assets/<ownerId>/ · 校验/缩放/原子清单"]
        DB["SQLite (node:sqlite)\n单事务 commit-turn · 项目快照 · 对话流 · action_trace_json"]
        Creds["safeStorage 加密凭据\n仅经 parentPort 按需下发"]
    end

    subgraph Worker["UtilityProcess（纯 Node 隔离进程）"]
        Dispatch["worker.ts 通用消息分发与取消管理"]
        Handler["通用/场景 LLM 编排与流式过滤\nSSE · 思考链 · 阶段事件 · director-actions 解析"]
    end

    Composer --> Runner
    Runner <--> Domain
    Domain <--> Engine
    Runner --> RenderUI
    Runner <-->|"受控 IPC"| Assets
    Runner <-->|"单事务 IPC"| DB
    Runner <-->|"直连 MessagePort"| Dispatch
    Creds -. "parentPort 仅驻内存" .-> Dispatch
    Dispatch --> Handler
    Renderer -.-> Contract
    Main -.-> Contract
```

### 3.2 核心设计原则（六条硬纪律）

1. **务实边界与单一真相源**：每个工具的 `name`、中文语义说明、参数契约与前置条件集中维护在一处，Worker 侧自动拼装 System Prompt、Renderer 侧严格校验执行。Stage 1 留出通用动作请求/结果与轨迹契约，先在「音乐视效」闭环跑通；待 2 号工坊接入时按真实差异定型跨工坊插件注册接口。
2. **LLM 决策与宿主执行分离，彻底剥离 UI 副作用**：模型只负责理解意图、阅读观测、规划 `actions[]` 与自然语言沟通；文件落盘、像素缩放、外网请求、WebGL 编译自检与 SQLite 持久化一律由宿主受控执行。**手动面板与导演共享纯校验、状态归约与持久化原语**，分离预览更新与写库操作，严禁导演直接调用会触发 UI 副作用或零散写库的按钮事件。
3. **计划措辞 + 单笔 SQLite 原子提交，拒绝一切假版本卡**：
   - 模型在流式正文阶段使用**计划/进行中措辞**（如“我会先保留原图并调整为 9:16”），绝不在宿主执行前抢先宣称已完成；
   - 本地合法改动通过单笔 SQLite 事务将「项目更新 + 轻量版本快照 + 动作轨迹」原子落盘，**确认事务提交后再更新舞台、展示版本卡并写入 `applied` 轨迹**；若失败则完整保留原画面，不新增版本卡。
4. **复合动作独立记账 + 并发手动编辑保护**：
   - 一轮允许同时包含本地状态改动与外部开源搜图；合法本地改动先原子提交，搜图在事务外独立执行并回写轨迹，搜图失败不影响已生效改动；
   - 轮次启动时记录项目基准快照，提交前核对作用域与当前最新草稿：用户在 AI 生成期间手动修改了**无关字段**时保留该编辑（三方合并）；若出现**同一字段冲突**，优先保留用户手动修改并在轨迹中明示原因；切项目或取消后丢弃全部过期结果。
5. **模型无关的高兼容性协议（BYOK 现实优先）**：PrismReel 需兼容 DeepSeek Chat/Reasoner、通义千问、Claude、GPT、各类中转站及本地 Ollama，因此默认主通道采用 **「纯文本 Markdown 流 + 统一 fenced `director-actions` JSON 协议」**，兼容 100% 模型、完整保留 `reasoning_content` 思考链，并向下兼容旧 `scene-json` / `image-search` 围栏。
6. **严守 60fps 性能铁律与 Electron 安全红线**：Agent 状态、观测与工具调用停留在低频会话层；位图 LRU、视觉观测保持非响应式纯 TS；Markdown 流式打字机 `rAF` 按 `32ms` 节流且纯非响应式变量驱动、`html: false` 零 XSS、严禁绕过主进程外链安全策略。

---

## 4. 通用 Studio Agent 底座详细设计

### 4.1 统一工具契约、阶段进度与执行轨迹（`packages/shared`）

在 `packages/shared/src/types/modules/` 中新增 `director.ts`（并从 `types/index.ts` 统一 barrel 导出），沉淀跨工坊共用的协议原语：

```ts
/**
 * 单个导演工具动作的宿主执行结果状态
 *
 * - `running`：异步动作执行中（如开源配图检索或独立分镜生成，应用重开若残留自动归一化为 `failed`）
 * - `applied`：校验通过并已真实改变作品状态或完成请求
 * - `skipped`：因前置条件不满足或用户并行手动修改冲突而安全跳过
 * - `rejected`：违反领域硬约束或参数非法被宿主拦截（可触发反思自愈）
 * - `failed`：运行时外部依赖或落盘异常导致未能完成
 */
export type DirectorActionStatus = 'running' | 'applied' | 'skipped' | 'rejected' | 'failed';

/**
 * 导演回合实时阶段标识（驱动气泡顶部的可视化阶段进度流）
 */
export type DirectorProgressStage =
  | 'ingesting-assets'
  | 'analyzing-vision'
  | 'thinking'
  | 'streaming-prose'
  | 'planning-actions'
  | 'authoring-shader'
  | 'validating'
  | 'reflecting'
  | 'committing'
  | 'searching-images';

/**
 * 导演回合单条实时进度记录（仅用于进行中的可视化过程反馈）
 */
export interface DirectorProgressStepItem {
  /**
   * 阶段标识
   */
  stage: DirectorProgressStage;

  /**
   * 面向创作者的简明中文进度文案（如：图片校验与压缩中（1/2）…、导演场景规划中…）
   */
  label: string;

  /**
   * 阶段当前态
   */
  status: 'active' | 'done' | 'warning' | 'error';

  /**
   * 可选阶段补充信息（如：重试轮次、耗时毫秒或失败原因）
   */
  detail?: string;
}

/**
 * 导演模型输出的原子工具调用描述（跨工坊通用包络）
 */
export interface DirectorToolCall {
  /**
   * 对应工具注册表中的稳定工具名，如 `update_scene`、`update_audio_fx`、`search_images`
   */
  tool: string;

  /**
   * 结构化参数对象，由目标工坊对应工具的纯校验器负责严格清洗与裁剪
   */
  args: Record<string, unknown>;
}

/**
 * 宿主执行单条动作后生成的透明轨迹记录（持久化随消息展示）
 */
export interface DirectorActionTraceItem {
  /**
   * 工具名（用于图标语义映射与统计）
   */
  tool: string;

  /**
   * 最终执行结果状态（本地改动类仅在事务提交成功后写入 `applied`）
   */
  status: DirectorActionStatus;

  /**
   * 面向创作者的精简中文动作标签（如：切换至 9:16 竖屏、开启 Slowed + Reverb 0.88x）
   */
  label: string;

  /**
   * 可选补充原因（skipped / rejected / failed 时必填，帮助用户理解未生效或保留手动修改的原因）
   */
  detail?: string;
}

/**
 * 导演模型单轮输出解析后的通用结果结构
 */
export interface DirectorModelOutput {
  /**
   * 清洗全部协议代码块后的自然语言 Markdown 正文
   */
  replyText: string;

  /**
   * 可选本轮版本短标题（6~16 字，仅当实际产生状态变更时作为版本卡标题）
   */
  versionSummary?: string;

  /**
   * 模型规划的有序原子动作列表；纯问答、解释或澄清时为空数组
   */
  actions: DirectorToolCall[];

  /**
   * 可选随本轮附带的源码块（如音乐视效自定义 GLSL 300 es）
   */
  codeArtifacts?: Record<string, string>;
}
```

### 4.2 模型输出格式协议与诚实流式措辞（向后兼容 `v0.1.5`）

模型在流式回复中遵守极简统一格式：

1. 先输出 **2~3 句自然中文 Markdown**（支持加粗、列表、要点说明），**严禁在宿主执行前抢先使用“已完成/已保存”等过去时断言**，统一使用**计划或进行中措辞**；
2. 若本轮确实需要操作工作台，输出一个 `director-actions` 代码块：

````markdown
我会先保留你导入的雨夜霓虹原图，把画幅调整为适合抖音的 **9:16 竖屏**，并采用人物偏上构图配合适度暗场压暗来保护白色歌词；同时为你检索 4 张暗夜雨街意境备选图。

```director-actions
{
  "summary": "竖屏原图 · 暗场压暗与雨街备选",
  "actions": [
    {
      "tool": "update_scene",
      "args": {
        "aspectRatio": "9:16",
        "shaderId": "image-backdrop",
        "backgroundImage": { "assetId": "img-abc123", "focalX": 0.5, "focalY": 0.34, "dim": 0.42, "beatZoom": 0.45 },
        "postFx": { "preset": "cinema" },
        "lyricScale": 0.92
      }
    },
    {
      "tool": "search_images",
      "args": { "query": "rainy neon city night reflection" }
    }
  ]
}
```
````

**宿主事实结论与兼容规则**：

- **流式阶段**：Worker 过滤协议围栏并将正文实时推送至前端 `DirectorMessageMarkdown`，同时在命中围栏时发出 `planning-actions` / `authoring-shader` 阶段进度事件。
- **执行收尾**：
  - 全部动作真实生效时，保留自然的导演 Markdown 正文，并在下方以 `DirectorActionTrace` 胶囊清晰呈现每一项 `applied` 结果；
  - 若出现 `skipped`（如无音轨跳过 8D、并发手动修改冲突保留）、`rejected` 或 `failed`（如开源图库超时、保存失败），由宿主基于真实执行结果自动补充诚实的最终结论（例如：“已切换至 9:16 并保留原图；开源 CC 图库当前连接超时，未能返回候选图。”），绝不向用户撒谎。
- **向下兼容**：解析器优先识别 ` ```director-actions `；若旧模型或第三方网关仍输出 ` ```scene-json ` 或 ` ```image-search `，自动归一化为等价的 `update_scene` / `search_images` `DirectorToolCall`，确保零断崖回归。查询授权继续完全由宿主把关（明确请求搜图、拒网优先、英文氛围词白名单清洗）。

### 4.3 `UtilityProcess` 通用流式协议与反思通道

在 [`packages/shared/src/types/modules/protocol.ts`](../packages/shared/src/types/modules/protocol.ts) 中演进直连端口消息协议：

- **通用执行入口**：按 `studioId`（`'music-visual' | 'beat-promo' | 'data-motion'`）分发至对应 handler（延续现有 [`apps/main/src/agent/worker.ts`](../apps/main/src/agent/worker.ts) 的 `studioHandlers` 架构）。
- **细粒度流式阶段事件**：Worker 在流状态迁移（进入 `reasoning`、`prose`、`director-actions` 围栏、`glsl` 围栏、`reflect`）时向渲染端推送结构化阶段事件（复用现有 `status` 通道并附带可选 `stage: DirectorProgressStage`），驱动前端实时阶段进度条。
- **通用反思修正消息（`studio-reflect`）**：
  - 统一承载两类由 Renderer 侧宿主诊断发起、Worker 纯无状态推理执行的自愈回路：
    1. **动作校验自愈（`kind: 'action-validation'`，最多 1 轮）**：当宿主校验拒绝某条动作（如冲突着色器、伪造 `assetId`、JSON 残缺）时，携带精确 `validationErrors[]` 与约束摘要回喂模型静默修正 1 次；
    2. **产物编译自愈（`kind: 'code-compile'`，最多 2 轮）**：优先复用现有 GLSL 编译报错回喂修复链路；
  - 所有重试受严格次数上限与 `AbortController` 取消保护。

### 4.4 通用回合编排引擎 `AgentTurnRunner`（Renderer 侧）

抽离至 `apps/renderer/src/utils/modules/agent-turn-runner.ts`，作为各工坊共用的标准执行状态机：

```mermaid
stateDiagram-v2
    [*] --> IngestAssets: 用户提交（文本 + 附件）\n记录基准快照 baseState & 作用域令牌
    IngestAssets --> BuildObservation: 附件受控校验/压缩落盘\n（进度：图片校验与压缩中）
    IngestAssets --> EmitErrorOnly: 全部附件失败（不建版本卡）
    BuildObservation --> StreamLLM: 注入实时状态 + 视觉观测 + 工具清单\n（进度：画面分析 / 导演思考 / 回复生成）
    StreamLLM --> ValidateActions: 收到计划正文 + actions[]\n（进度：导演场景规划 / 校验中）
    ValidateActions --> ReflectRetry: 触发硬约束拒绝或编译失败且未超上限\n（进度：自动修正中）
    ReflectRetry --> StreamLLM: 回喂精确诊断静默修正
    ValidateActions --> MergeConcurrency: 校验通过，在隔离 draftState 归约本地动作
    MergeConcurrency --> CheckRealChange: 比对 baseState vs 最新 liveState\n无关字段保留手动编辑 · 同字段冲突保留用户并记轨迹
    CheckRealChange --> AtomicCommit: 存在合法且真实的作品差异\n（进度：正在保存到本地项目）
    CheckRealChange --> RunExternalOrPlain: 无本地改动（纯问答/澄清/纯搜图）
    AtomicCommit --> StageApplied: 单笔 SQLite 事务成功\n切换舞台 + 转场 + 展示版本卡
    AtomicCommit --> RollbackStage: 事务失败 → 保留原画面，不建版本卡
    StageApplied --> AsyncExternalSearch: 若同轮含 search_images\n（事务外异步搜图，不阻塞舞台）
    AsyncExternalSearch --> PatchTrace: 搜图完成/失败 → 回写 action_trace_json 与候选卡
    RunExternalOrPlain --> SavePlainReply: 搜图（若有）后写 1 条普通消息（不建版本卡）
    StageApplied --> [*]
    PatchTrace --> [*]
    SavePlainReply --> [*]
    RollbackStage --> [*]
    EmitErrorOnly --> [*]
```

**关键健壮性保证**：

1. **作用域令牌防竞态**：每轮绑定 `(projectId, sessionSeq)`，任意 `await` 后均校验当前项目与会话序号；切项目、取消或卸载时立即中止 `AbortController` 并丢弃全部过期结果。
2. **纯原语归约与并发安全**：本地改动动作均先在隔离克隆草稿上调用纯校验与归约函数计算目标状态，与轮次起始 `baseState` 及当前最新 `liveState` 做字段级三方比对：
   - 用户并行手动编辑的**无关字段**自动保留，不丢手动操作；
   - **同一字段冲突**时优先保留用户最新手动设置，并将对应动作项记为 `skipped`（附原因：“该项已由你手动修改，已保留你的设置”）。
3. **本地原子提交 + 外部搜图解耦**：
   - 合法且存在真实差异的本地改动，通过**单笔 SQLite 事务**同时落盘 `music_projects` 与 `music_director_messages`（含版本快照及 `actionTrace`；若同轮还包含 `search_images`，此时轨迹中该搜图项暂记为 `running`），提交成功后立即更新舞台并签发版本卡；
   - 随后在事务外独立发起 `search_images` 网络请求，完成后仅回写该条消息的 `action_trace_json`（更新为 `applied` 或 `failed`）并挂载候选图卡——既保证舞台零网络延迟响应、绝不跨网持有数据库锁，又确保搜图失败或超时完全不影响已落盘改动；
   - 若本轮无本地改动（纯搜图），直接完成搜图后写入 1 条无版本卡的普通助手消息。

### 4.5 通用「流式 Markdown 渲染器」组件（`DirectorMessageMarkdown`）

参考实战打磨的流式 Markdown 方案，将其沉淀为 PrismReel 通用业务组件 `apps/renderer/src/components/business/director-message-markdown/`（包含 `index.vue`、`markdown.ts`、`index.scss`），取代现行 `<p>{{ msg.content }}</p>` 纯文本渲染，兼顾强扩展性、流式无闪烁与 60fps 舞台零卡顿。

#### 依赖引入（统一由 `pnpm-workspace.yaml` `catalog:` 管理）

- `markdown-it-ts`：原生 TypeScript 编写的 `markdown-it` 现代发行版，完整支持标题、加粗、列表、引用、表格、围栏代码块及自定义 renderer 扩展。
- `morphdom`：极轻量增量 DOM diff 引擎，流式输出期间仅就地修补变动节点，消除整块 `innerHTML` 重绘造成的闪屏、选区丢失与按钮状态重置。

#### 核心设计要点

1. **Electron 级安全基线（零 XSS、零越权跳转）**：
   - 初始化单例 `new MarkdownIt({ html: false, linkify: true, breaks: true, typographer: true, langPrefix: 'language-' })`，彻底关闭 raw HTML 注入；
   - 覆写 `md.validateLink`，硬拦截 `javascript:`、`vbscript:`、`data:` 等危险协议；
   - 覆写 `md.renderer.rules.image = () => ''`，禁用陌生外链图片自动加载，杜绝破图与隐私追踪像素（受控图片统一通过安全候选图卡渲染）；
   - 鉴于主进程 [`window-manager.ts`](../apps/main/src/core/window-manager.ts#L66) 已通过 `setWindowOpenHandler(() => ({ action: 'deny' }))` 禁止渲染层直开新窗，外链 `<a>` 统一设置 `rel="noopener noreferrer"` 并由组件点击委托安全拦截（仅放行 `https://` 经受控复制或后续白名单外部打开，绝不破坏沙箱安全）。
2. **流式防闪烁预处理器（`preprocessMarkdown(content, isStreaming)`）**：
   - 流式传输期间，自动补齐尚未闭合的围栏代码块结尾 ` ``` `；
   - 剔除末尾刚吐出但尚未有正文的孤立标题符号（如 `### `）；
   - 检测代码块外部未配对的行内反引号 `` ` `` 与加粗标记 `**` 并临时闭合，彻底消除流式阶段半截语法反复闪烁的问题；流式结束后关闭补全并执行一次完整终态渲染。
3. **非响应式平滑打字机 + `morphdom` 增量 Diff**：
   - 渲染游标与帧控变量（`displayedLength`、`rafId`、`lastRenderTime`、`lastRenderedText`、`lastRenderedFinal`）**全部采用普通 JS 变量**，严禁进入 Vue 响应式；
   - 以 `STREAM_RENDER_INTERVAL = 32`（约 30fps）驱动 `requestAnimationFrame`，在保证流畅阅读手感的同时把主线程算力优先让给 60fps WebGL 舞台；
   - `alignSurrogateBoundary` 对齐 UTF-16 代理对边界，防止 Emoji 或扩展汉字在打字机切片时短暂出现乱码；
   - `getTypewriterStep` 按待输出缓冲长度与收尾状态动态加速追帧；流结束时若剩余 `<= 160` 字符平滑收尾，超出则直接落定终态；
   - `morphdom(container, wrapper, { childrenOnly: true })` 在 `onBeforeElUpdated` 中用 `fromEl.isEqualNode(toEl)` 跳过未变化子树，并保留代码块按钮的 `.copied` 复制反馈态；组件卸载时彻底取消 `rAF` 并清空全部 `copyResetTimers`。
4. **可扩展渲染能力与 PrismReel 体系融合**：
   - **代码块增强**：围栏代码块自带语言标签头与一键复制按钮（事件委托调用 `navigator.clipboard.writeText`，反馈统一走 PrismReel 原生 [`useToast()`](../apps/renderer/src/composables/use-toast.ts)）；
   - **表格响应式包裹**：`table_open / table_close` 外包 `.director-markdown__table-wrap` 横向滚动容器，避免窄导演侧栏下表格撑破布局；
   - **工坊规则扩展口**：`markdown.ts` 预留可选行级/Token 扩展插件注册机制（如未来「卡点宣发」的分镜时间码高亮标签、「数据动效」的字段指标徽章），无需修改核心渲染器；
   - **样式与主题纪律**：严格遵循 [`.rules/style.md`](../.rules/style.md) 与 [`docs/design.md`](./design.md)，全部 Markdown 元素样式使用独立非 scoped 的 BEM 样式表（`.director-markdown` 命名空间），引用 `--text-primary / --text-secondary / --surface-subtle / --border-subtle / --color-primary` 令牌全自动适配深浅双主题与 6 套强调色，**禁止使用 `:deep()`**。

### 4.6 通用「实时阶段进度 + 持久化执行轨迹」UI 体系

把「执行中让用户看清卡在哪一步」与「执行后让用户看清改了哪些项」拆为清晰衔接的两段式反馈：

#### A. 执行中：实时阶段进度条（`DirectorProgressSteps`）

沉淀至 `apps/renderer/src/components/business/director-progress-steps/`，替代现行单一静态文本状态丸：

- **驱动机制**：严格由真实执行钩子驱动（**严禁假进度定时器空转**），只展示本轮实际触发的阶段：

| 阶段标识（`stage`） | 典型触发时机                                          | 展示文案示例                                    |
| ------------------- | ----------------------------------------------------- | ----------------------------------------------- |
| `ingesting-assets`  | 用户附带本地图片/文件需受控校验、解码与 `2560px` 压缩 | `图片校验与压缩中（1/2）…`                      |
| `analyzing-vision`  | 本地 10ms 视觉观测提取主色与歌词区亮度（Stage 3）     | `正在分析参考图色彩与构图…`                     |
| `thinking`          | 推理模型输出 `reasoning_content`                      | `导演深度思考中…`                               |
| `streaming-prose`   | 模型开始输出自然语言计划说明                          | `导演回复生成中…`                               |
| `planning-actions`  | 流式过滤器进入 `director-actions` 协议围栏            | `导演场景规划中…`                               |
| `authoring-shader`  | 流式过滤器进入 `glsl` 着色器围栏                      | `自定义 WebGL2 着色器编写中…`                   |
| `validating`        | 宿主参数清洗、资产核验与 WebGL2 编译自检              | `正在校验参数与编译着色器…`                     |
| `reflecting`        | 校验拒绝或编译失败触发静默反思修正                    | `发现冲突/编译告警，导演自动修正中（第 1 轮）…` |
| `committing`        | 单笔 SQLite 事务写入项目与版本快照                    | `正在保存到本地项目…`                           |
| `searching-images`  | 独立异步检索开源 CC 意境配图                          | `正在检索开源 CC 意境配图…`                     |

- **视觉与交互克制**：默认单行高亮当前活跃阶段（搭配 `BaseSparkLoading` / `BaseLoading` + 已完成步骤小进度点），点击可展开查看本轮已走过的步骤列表与单步耗时；整个回合结束后该实时进度条自动收拢交棒给持久化 `DirectorActionTrace`，避免界面视觉噪音堆叠。

#### B. 执行后：持久化执行轨迹（`DirectorActionTrace`）

沉淀至 `apps/renderer/src/components/business/director-action-trace/`，严格遵循 [`docs/design.md`](./design.md)：

- **位置**：嵌入 AI 回复气泡内，位于 `DirectorMessageMarkdown` 正文下方、候选图卡与版本卡上方。
- **视觉克制原则**：
  - 默认紧凑胶囊条（`--surface-subtle` 底面 + `1px solid var(--border-subtle)` + `--radius-sm` + `--text-xs`），超过 3 条动作默认折叠为 `已执行 N 项操作 · 展开详情`；
  - 状态图标语义对齐主题令牌：`running` 使用 `BaseLoading`、`applied` 使用 `--color-primary`（`Check`）、`skipped` 使用 `--color-warning`（`Info`）、`rejected / failed` 使用 `--color-danger`（`CircleAlert`）；
  - 深浅双主题与 6 套强调色全自动适配，禁止 `:deep()` 与大面积模糊阴影。

### 4.7 数据库持久化迁移与单事务原子提交（SQLite `user_version = 4`）

在 [`apps/main/src/core/database-service.ts`](../apps/main/src/core/database-service.ts) 中执行幂等迁移（升级前已自动备份至 `userData/backups/`）：

1. **增量扩展表结构**：Stage 1 直接给现有 `music_director_messages` 新增 `action_trace_json TEXT NOT NULL DEFAULT '[]'`（历史记录零风险兼容，读取为空数组）；待第 2 个工坊正式建表时再评估统一通用消息表或按工坊分表。
2. **单笔 SQLite 原子事务接口**：
   - 新增主进程 IPC（`IPC_CHANNELS.MUSIC_DIRECTOR_COMMIT_TURN`，即 `music:director:commit-turn`）：在同一笔 `BEGIN IMMEDIATE ... COMMIT` 事务内完成 `music_projects` 更新（当存在合法差异时）+ `music_director_messages` 插入（含 `sceneSnapshot` 与 `action_trace_json`），任一步失败整笔回滚并返回失败，彻底消除现行“先存项目再存消息”的半成功风险。
   - 新增配套接口 `IPC_CHANNELS.MUSIC_DIRECTOR_UPDATE_MESSAGE_TRACE`（`music:director:update-message-trace`）：供事务外异步动作（如 `search_images`）完成后安全回写该消息的 `action_trace_json` 与可选补充结论文案；历史消息加载时若发现因异常退出残留的 `running` 轨迹项，自动归一化展示为中断/失败状态。

---

## 5. 1 号标准样板：音乐视效领域能力、硬约束与版本语义

音乐视效将作为通用 Agent 底座的首个完整样板落地，把当前 1,535 行的 `use-studio-director.ts` 按职责清晰拆解。

### 5.1 音乐视效完整工具注册表（7 个原子工具）

所有工具均复用与右侧手动面板一致的纯校验与状态归约原语，绝不直接调用会触发 UI 副作用或零散写库的面板按钮事件。

| 工具名              | 覆盖能力与关键参数                                                                                                                                                                                                                                                                                                                    | 前置条件                                                                                                   | 是否触发版本卡                           |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- | ---------------------------------------- |
| `update_scene`      | `shaderId`（8 套内置 / `image-backdrop` / `custom`）、`backgroundImage` 全参数、`palette`、`intensity`、`speed`、`foregroundMode`、`lyricStyle`、`lyricScale`（`0.7~1.5`）、`lyricOffsetSec`（`-5~5s`）、`channelWatermark`、`aspectRatio`（`16:9 / 9:16 / 1:1`）、`postFx`（预设或 `bloom / grain / chromaticOnBeat / cameraPunch`） | 若切至 `image-backdrop`，`assetId` 必须存在于当前项目受控资产；若切至 `custom`，须通过 WebGL2 编译自检     | 是（存在真实差异且单事务提交成功时）     |
| `update_audio_fx`   | `preset`（`off / 8d-orbit / slowed-reverb / lofi-tape / bass-boost`）、`intensity`（`0~1`）、`playbackRate`（**`0.78~0.94`，仅 `slowed-reverb` 生效，默认 `0.86`**，对齐 [`music-visual.ts`](../packages/shared/src/types/modules/music-visual.ts#L517)）                                                                             | 必须 `hasRealAudio === true`；否则自动标为 `skipped` 并提示先导入音频                                      | 是（随轻量作品快照单事务持久化）         |
| `trim_audio`        | `mode`（`full / loudest-15s / loudest-30s / loudest-60s / custom`）、可选 `startSec / endSec`、`enableFade`（首尾 2s 淡入淡出）                                                                                                                                                                                                       | 必须 `hasRealAudio === true` 且波形峰值已分析就绪；否则 `skipped`                                          | 是（随轻量作品快照单事务持久化）         |
| `manage_cover`      | `enabled`、`style`（`floating-card / vinyl-sleeve / badge`）、`anchor`（四角/居中）、`scale`（`0.65~1.35`）、`applyPalette`（是否套用封面配色）                                                                                                                                                                                       | 开启封面时若尚无封面且存在音频则复用现有智能封面解析链路                                                   | 是（存在真实差异时）                     |
| `plan_storyboard`   | `action`（`generate` / `disable`）、可选 `transitionStyle`                                                                                                                                                                                                                                                                            | `generate` 需 `hasRealAudio === true`；复用现有整曲情绪分镜编排管线，异步独立完成后核对项目/音源与基准状态 | 是（独立异步完成后新建独立版本卡/确认）  |
| `search_images`     | `query`（3~6 个抽象英文摄影氛围词）                                                                                                                                                                                                                                                                                                   | 必须明确请求搜图且未被用户显式拒网；经英文氛围词白名单清洗；在事务外独立执行，可与同轮其他状态变更工具共存 | 否（展示带真实署名的可点击 CC 候选图卡） |
| `ask_clarification` | `question`、可选 `options[]`（如多张已导入图片列表）                                                                                                                                                                                                                                                                                  | 仅在用户意图存在实质歧义且无法安全默认时调用                                                               | 否                                       |

### 5.2 音乐视效 6 条领域硬约束（宿主强拦截，绝不单靠 Prompt 约束）

1. **指定本地原图严禁程序化替代**：当本轮附加了单张图片或明确指代某张已导入图片作背景时，宿主锁定 `requiredBackgroundAssetId`；若模型返回内置程序着色器、自定义 GLSL 或其他 `assetId`，宿主拦截为 `rejected` 并触发反思修正 1 轮，修正仍冲突则保留原画面且不建版本卡。
2. **多图歧义严格按展示顺序澄清**：本轮附带多张图或项目存在多张图且指代不明时，先发起澄清并锁定候选展示顺序，用户回复“第一张 / 第二张”按锁定顺序精确命中。
3. **无音轨诚实守门**：`hasRealAudio === false` 时，所有音频类动作（`update_audio_fx`、`trim_audio`、`plan_storyboard(generate)`）一律由宿主拦截为 `skipped`，且回复与轨迹严禁宣称已开启声场或裁剪。
4. **外部搜图隐私与许可隔离**：仅在明确请求搜图且用户未拒绝联网（“不要联网 / 仅用本地”）时允许调用 `search_images`；发起 Openverse / Wikimedia Commons 请求前，查询词强制经预定义英文氛围词白名单清洗，严禁外发用户中文原句、本地文件路径、歌名或歌词原文，并严格保留真实图源与 CC 署名信息。
5. **自定义 GLSL 零黑屏自愈**：自定义片段着色器必须经 `stageEngine.compileCustomShader()` 验证，失败自动触发最多 2 次 `code-compile` 反思修复；超限后安全保留原背景并仅应用合法参数，绝不黑屏。
6. **同图连续增量修改默认保图**：当前背景为 `image-backdrop` 时，后续对构图、暗场、滤镜、画幅、音效、歌词的增量指令默认延续同一 `assetId`，除非用户显式要求改用内置着色器或换图。

### 5.3 历史版本恢复与长耗时分镜语义（已拍板）

对照现行 [`handleRestoreVersion`](../apps/renderer/src/views/music-visual/components/studio-view/composables/use-studio-director.ts#L1380) 明确新版版本语义：

1. **所见即所得与资产保护**：版本卡恢复该版实际保存的作品状态；若目标版本引用了已丢失的本地背景图片资产，明确提示缺失并拒绝部分覆盖，保持当前画面不变。
2. **声场与裁剪快照的音源匹配（Stage 2）**：接入声场和裁剪后，轻量作品快照记录 `audioSourceKey`（当前音轨标识）及对应的 `audioFx / trim` 参数（绝不存储音频二进制）。恢复历史版本时若当前未加载音频或音轨与快照 `audioSourceKey` 不一致，**仅恢复视觉场景并明确提示「当前音轨与该版本不一致，已跳过旧裁剪区间」**，避免把旧裁剪错套到新歌。历史仅有 `sceneSnapshot` 的旧记录继续按原字段无损读取。
3. **分镜恢复策略（暂停而不删数据）**：当当前项目已开启整曲分镜、而用户点击恢复到一个尚未启用分镜的旧版本（如 `V1`）时，自动将 `storyboard.enabled` 置为 `false`（**完整保留 `storyboard.segments` 数据不删除**）并给予温和提示「已恢复至 V1，原有分镜已暂停，可随时在分镜面板重新开启」——兼顾点击恢复所见即所得，又绝不误删用户的分镜成果。
4. **长耗时分镜独立编排（`plan_storyboard`）**：当用户同轮要求“先改配色/画幅，再生成整曲分镜”时，即时动作先通过单事务提交并签发基准版本卡；`plan_storyboard` 独立异步执行，完成时核对当前项目、音源与基准状态——若未漂移则以**独立提交生成一张新的分镜版本卡**（若基准已被用户大幅修改则留待用户点击确认应用），确保前期版本记录始终干净可追溯。

### 5.4 零成本本地视觉感知引擎（`engine/vision/image-observation.ts`，Stage 3）

为让 DeepSeek / 通义千问 / 本地 Ollama 等纯文本模型也能“看见”用户上传的图片和当前画幅构图，在 `apps/renderer/src/engine/vision/image-observation.ts`（纯 TS，严禁引入 Vue / Electron）新增毫秒级确定性图像分析器：

- **输入与缓存时机**：渲染端解码图片进入非响应式 LRU 位图缓存时按需计算并挂接内存缓存（降采样至 `96×96` 离屏 2D 画布，单图耗时 `<= 15ms`），**零磁盘清单迁移、对历史已导入图片天然生效**。
- **按实际裁切与画幅采样**：
  - Stage 3 首批重点验证 **主色（`dominantColors`、冷暖倾向）与亮度分布**；
  - 歌词区亮度（`lyricZoneLuma` 与 `recommendedMinDim`）**必须结合当前项目 `aspectRatio`（`16:9 / 9:16 / 1:1`）及 `cover / contain` 实际裁切框计算**，确保横图切 9:16 竖屏后仍精确评估最终落在歌词区下方的像素亮度；
  - 边缘显著性重心（`salientFocus`）作为构图焦点**参考建议值**提供给导演，最终以预览构图与歌词可读性作为验收准绳。
- **上下文注入**：在 `buildMusicDirectorUserPrompt` 中自动附带一行精炼观测：
  > `视觉观测（9:16 实际裁切）：偏暖暗调，主色 #1f2a33/#c89f68，建议构图焦点约 (0.51, 0.33)，歌词区亮度 0.68（建议 dim >= 0.38）`
- **多模态可选扩展预留**：在 `ModelProfile` 中预留可选 `supportsVision?: boolean`，仅当用户显式开启支持视觉的模型时才附带低分缩略图，不破坏纯文本模型兼容性。

### 5.5 `use-studio-director.ts` 拆瘦与通用组件落位结构

```text
apps/renderer/src/
├── utils/modules/
│   └── agent-turn-runner.ts              # 【通用底座】阶段进度、并发保护、反思自愈、单事务提交编排器
├── components/business/
│   ├── prompt-composer/                  # 【通用底座】已完成统一（多附件/路径确认/BYOK 续发）
│   ├── director-message-markdown/        # 【通用底座】markdown-it-ts + morphdom 流式防闪烁安全渲染器
│   ├── director-progress-steps/          # 【通用底座】实时阶段进度展示组件（图片压缩/场景规划/编译/落盘等）
│   └── director-action-trace/            # 【通用底座】持久化行动轨迹胶囊组件
├── engine/vision/
│   └── image-observation.ts              # 【纯 TS 内核】10ms 按画幅裁切的主色/亮度/建议重心观测器
└── views/music-visual/components/studio-view/composables/
    ├── director-intent.ts                # 【音乐领域】图片指代消歧、拒网意图与氛围词白名单
    ├── music-director-tools.ts           # 【音乐领域】纯校验/状态归约原语 + 7 个原子工具执行实现
    └── use-studio-director.ts            # 【音乐装配】轻量响应式状态桥接（目标 <= 500 行）
```

---

## 6. 横向可扩展性验证：未来工坊如何接入这套底座

Stage 1 在音乐视效验证稳固后，待第 2 个工坊（「卡点宣发」）正式接入时，依据真实跨工坊差异抽象并锁定插件注册接口，无需重写流式 Markdown、实时进度、资产存储、单事务提交、反思自愈或轨迹 UI：

| 维度                 | 1 号样板：音乐视效                                                                                       | 2 号工坊：卡点宣发（规划中）                                                                               | 3 号工坊：数据动效（规划中）                                                      |
| -------------------- | -------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| **输入确认条扩展**   | 粘贴本地图片路径 → 「导入这张图」                                                                        | 粘贴 GitHub 链接 / 选本地源码目录 → 「解析项目简介与截图」                                                 | 粘贴/拖入 CSV/TSV → 「预览列结构并导入」                                          |
| **领域上下文观测**   | 音轨 BPM/裁剪、歌词摘录、按画幅裁切的 10ms 视觉观测                                                      | BGM 鼓点/BPM、项目 README/技术栈/Star 摘要、已附产品截图                                                   | 数据列名、时间跨度、极值与空值分布                                                |
| **领域原子工具**     | `update_scene` / `update_audio_fx` / `trim_audio` / `manage_cover` / `plan_storyboard` / `search_images` | `generate_shots` / `edit_shot` / `reorder_shots` / `set_beat_style` / `attach_screenshot` / `update_theme` | `configure_chart` / `map_columns` / `set_pacing` / `add_callout` / `update_theme` |
| **领域硬约束与自愈** | 原图防替换、无音轨拒 8D、GLSL 编译自愈                                                                   | 镜头总时长吸附鼓点、文案超长溢出拦截、截图尺寸裁切校验                                                     | 数值列类型校验、缺省值插值策略校验、时间轴单调性校验                              |

---

## 7. 分阶段实施路线与验收标准

### 7.1 三阶段路线图

| 阶段                                 | 核心交付                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | 依赖与风险控制                                                                                      |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| **Stage 1 · 底座、流式呈现与单事务** | 1. 引入 `markdown-it-ts` + `morphdom`，落地通用 `DirectorMessageMarkdown` 与实时进度组件 `DirectorProgressSteps`；<br>2. `packages/shared` 新增 `director.ts` 契约，兼容解析 `director-actions` / `scene-json` / `image-search`；<br>3. 落地 `AgentTurnRunner`、`DirectorActionTrace`、流式计划措辞 + 宿主事实结论与并发手动编辑保护；<br>4. SQLite `user_version = 4`（`action_trace_json`）与单事务 `music:director:commit-turn` / `update-message-trace`；<br>5. 拆瘦 `use-studio-director.ts`，在音乐视效现有核心能力（场景修改、显式搜图、版本恢复）闭环验收。 | 保持既有 100+ 项单测零回归；不在本阶段过早抽象跨工坊插件注册壳；严格验证 60fps 舞台不掉帧与零 XSS   |
| **Stage 2 · 全工作台工具与轻量快照** | 1. 接通音乐视效全部 7 个原子工具（画幅、`postFx`、歌词字号/偏移/水印、声场与 `0.78~0.94` 慢放、高潮裁剪、智能封面、独立异步整曲分镜、同轮共存的开源 CC 搜图），与手动面板共享纯校验/状态归约原语；<br>2. 轻量版本快照增存 `audioSourceKey + audioFx + trim`，落实分镜「暂停不删数据」与音源不匹配明确提示；<br>3. 更新 `director-prompt.ts` 工具目录自动生成。                                                                                                                                                                                                      | 严格区分 `applied / skipped / rejected / failed`；无音轨时音频动作安全降级跳过                      |
| **Stage 3 · 视觉观测与反思自愈**     | 1. 落地纯 TS `engine/vision/image-observation.ts`（先主色 + 按实际画幅裁切的歌词区亮度，边缘重心作建议，内存 LRU 按需计算）；<br>2. 落地宿主校验拒绝后的 1 轮静默反思自愈（`action-validation`），复用并统一既有 GLSL 2 轮修复链路；<br>3. 补齐复合 Agent 回归单测与 Windows 打包冒烟。                                                                                                                                                                                                                                                                             | 单图视觉分析严格控制在 `<= 15ms`；反思自愈受严格上限与 `AbortController` 管控，杜绝死循环与无限扣费 |

### 7.2 首阶段（Stage 1）核心端到端 4 分支验收场景

从**使用已导入背景图的横屏（16:9）项目**开始，发送复合指令：「保留这张原图，改成 9:16，再帮我找几张雨夜图」：

- **分支 1 · 正常执行**：流式阶段先呈现计划措辞的 Markdown 排版与「导演场景规划中 → 保存到本地项目 → 检索开源配图」实时阶段进度条；沿用原 `assetId`，画幅切至 `9:16`，单事务生成一张可恢复的版本卡；同一轮下方展示带真实 CC 署名的候选图卡，点击候选图后才替换应用。
- **分支 2 · 搜图失败**：画幅切至 `9:16` 与版本卡仍然有效保留，轨迹分别显示 `update_scene: applied` 与 `search_images: failed`，宿主结论如实提示搜图超时。
- **分支 3 · 保存失败**：单事务回滚，舞台保留原图与原 16:9 画幅，不新增版本卡，轨迹明确给出保存失败原因。
- **分支 4 · 重开与恢复**：重启或重开项目后完整还原已保存的 `9:16` 画幅与本轮 `actionTrace`；后续切到其他画幅后，点击该版本卡「恢复此版本」精确回到原图与 `9:16`。

### 7.3 全阶段回归测试用例矩阵

Stage 1 的[制作页回归](../apps/renderer/tests/unit/director-compound-turn.test.ts)覆盖以上四个分支和并发编辑，[持久化测试](../apps/main/tests/unit/director-turn-store.test.mjs)独立验证 SQLite 事务回滚与历史数据迁移。Windows 免安装包的[定向冒烟](../apps/main/tests/smoke/director-turn.mjs)使用本地测试模型，验证真实图片导入、图库连接失败后保留 9:16，以及重开项目后恢复同一原图。生成免安装目录后可执行 `node apps/main/tests/smoke/packaged-app.mjs --director-turn` 复测。

Stage 2、3 的定向冒烟使用真实 WAV、合成参考图和本地模拟模型。首次模型回包故意选择冲突着色器，宿主只发起一次动作反思。修正后保存原图竖屏，识别出歌词区域的亮区与图片上半部的显著纹理，最终取样耗时 5 ms。随后验证声场、裁剪与画面设置共用一张版本卡，分镜单独生成版本。恢复旧版会暂停并保留分镜段落，换歌后会保留新音轨的裁剪与声场。

全仓格式、Lint、类型检查与 140 项单测全部通过。Windows 生产免安装版通过完整冒烟，覆盖 GLSL 编译修复、同音源恢复声场和裁剪、继续暂停的分镜，以及 FFmpeg 导出 4.2 秒多段切景 MP4。

| 用例编号 | 场景输入                                                                                                   | 预期可观察结果                                                                                                                                                     |
| -------- | ---------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **T-A1** | 有音轨时发送复合指令：“改成 9:16 竖屏，加水印 T&M电台，开 Slowed + Reverb 0.88x，加胶片颗粒，歌词调小一点” | 单轮返回 1 组完整 `ActionTrace`（全 `applied`）与 **1 张干净版本卡**，画幅/水印/声场/后期/歌词全部真实生效且重开项目保持一致                                       |
| **T-A2** | 发送复合指令：“保留原图，帮我搜几张深夜雨街图，顺便先把画幅改 9:16、歌词改单行”                            | 同轮先单事务提交 9:16 与单行歌词并立即更新舞台（签发版本卡），随后异步在同条消息下方展示 4 张可点击开源 CC 候选图卡；搜图失败也不回滚已生效改动                    |
| **T-A3** | 无音轨时发送：“开 8D 环绕、裁副歌 30 秒，背景换成熔金黑曜”                                                 | `update_scene` 标为 `applied` 生效并生成版本卡；`update_audio_fx` 与 `trim_audio` 明确标为 `skipped`（原因：尚未导入本地音频），正文与结论绝不宣称已开 8D          |
| **T-A4** | 导入一张底部高亮、顶部有人像特征的合成 PNG，切 9:16 并发送“用这张图做背景，保证人像完整且歌词清晰”         | 本地视觉观测按 9:16 实际裁切框识别歌词区高亮度与偏上建议重心，模型给出偏上 `focalY` 与较高 `dim`，画面构图合理、歌词清晰                                           |
| **T-A5** | Mock 模型首轮对指定图片误返回 `ink-landscape` 冲突补丁                                                     | 宿主拦截触发 1 轮静默反思（进度条展示自动修正），Mock 次轮修正为 `image-backdrop + assetId` 后成功落盘；若次轮仍冲突，则保留原画面且**不生成脏版本卡**             |
| **T-A6** | 重开项目 / 换歌后恢复历史版本 / 开启分镜后恢复 V1                                                          | SQLite 完整还原 `actionTrace`；换歌后恢复旧版跳过不匹配裁剪并明确提示；开启分镜后恢复无分镜旧版自动暂停分镜而不删除分镜数据，且绝不破坏磁盘图片资产                |
| **T-A7** | 流式输出含加粗/列表/代码块/恶意 `<script>` 与 `javascript:` 链接；同时在生成期间用户手动修改画幅           | `DirectorMessageMarkdown` 无半截闪烁、`morphdom` 增量更新、恶意标签与危险协议全部安全转义拦截、代码复制触发 `useToast`；并发手动修改的画幅字段被保留并在轨迹中说明 |

### 7.4 重构收尾：旧逻辑清理与 `.rules/*` 规范硬门禁

本次属于导演核心链路大重构，完成后**必须同步做好减法与规范收敛**，严禁新旧两套代码并存堆积技术债：

1. **彻底清理废弃旧逻辑（仅保留明确约定的向下兼容点）**：
   - 拆除被 `AgentTurnRunner`、单笔 SQLite 事务 `commit-turn` 与结构化 `director-actions` 替代的旧链路（包括原 `use-studio-director.ts` 中冗余的旧两步提交分支、已被动作校验取代的零散正则/补丁拼接逻辑、旧纯文本回复 `<p>` 与单一静态状态丸样式等）；
   - 同步清理拆分后不再被引用的私有辅助函数、过时类型、废弃样式选择器与无用导出；
   - **唯一保留的兼容边界**：仅保留本文档明确指定的两处兼容——① 解析器对旧模型 `scene-json` / `image-search` 围栏的归一化映射；② SQLite 对历史 `action_trace_json = '[]'` 与旧 `sceneSnapshot` 记录的无损读取。其余未使用的旧逻辑一律删干净。
2. **严格遵守仓库 [`.rules/`](../.rules/) 全量规范与 [`AGENTS.md`](../AGENTS.md) 红线**：
   - **架构边界**：四包单向依赖、`apps/renderer/src/engine/**` 纯 TS（禁 `vue / pinia / vue-router / electron`）、`apps/main/src/agent/worker.ts` 与 `handlers/**` 纯 Node（禁 `electron`）、`safeStorage` 凭据绝不回传渲染端；
   - **Vue 3 & 自动导入**：遵守 `.rules/vue3.md` 的 SFC 区块顺序（`<template>` → `<script setup>` → `<style>`），严禁手动值导入已由 `unplugin-auto-import` / `unplugin-vue-components` 自动引入的 `vue` / `pinia` / `vue-router` API 与 `Base*` 组件（仅类型导入允许 `import type`）；
   - **TypeScript & 注释**：TS `6.0.3` strict、零 `any`、跨进程类型集中维护在 `packages/shared/src/types/modules/` 并 barrel 导出、主进程私有类型收口在 `apps/main/src/types/`；按 `.rules/comment-style.md` 补全中文多行 JSDoc；
   - **样式与 UI 体系**：按 `.rules/style.md` 与 [`docs/design.md`](./design.md) 使用 BEM 命名、CSS 主题变量、`/* */` 块注释，**严禁 `:deep()`**、严禁 60fps 画布上方大面积多层 `backdrop-filter: blur()`；
   - **生命周期与防泄漏**：`rAF`、`setTimeout`、事件监听与 `AbortController` 在 `onBeforeUnmount` 完整释放；
   - **交付前必过质量门禁**：全仓执行 `pnpm format:check`、`pnpm lint`、`pnpm typecheck`、`pnpm test` 与四包构建验证全部通过。

---

## 8. 联合评审定稿决议清单（Decision Log）

以下 11 项关键架构决策已由团队联合评审全部拍板，作为 Stage 1–3 开发的唯一依据：

| #   | 议题                     | 已定稿决议                                                                                                                                               |
| --- | ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | **首阶段抽象边界**       | 先留出通用动作请求/结果与轨迹契约，在音乐视效内闭环跑通并验收；精确的跨工坊插件注册接口留待 2 号工坊接入时按真实差异定型                                 |
| 2   | **模型协议与流式措辞**   | 默认文本流 + `director-actions` 围栏（兼容旧 `scene-json` / `image-search`）；流式正文用计划/进行中措辞，最终事实结论与 `applied` 由宿主生成             |
| 3   | **流式渲染与阶段进度**   | 引入 `markdown-it-ts` + `morphdom` 落地通用 `DirectorMessageMarkdown`（`html: false` + 32ms 非响应式打字机）；新增真实阶段驱动的 `DirectorProgressSteps` |
| 4   | **原子提交与搜图解耦**   | 本地合法改动以单笔 SQLite 事务（`music:director:commit-turn`）写入项目更新 + 版本快照 + 轨迹后再切舞台；`search_images` 事务外异步执行并回写轨迹         |
| 5   | **并发手动编辑冲突**     | 轮次启动记录基准快照，提交前字段级比对：无关字段保留用户手动编辑合并；同一字段冲突时优先保留用户手动修改并在轨迹明示原因                                 |
| 6   | **面板与导演共用原语**   | 剥离预览更新与持久化逻辑，手动面板与导演共用纯校验/状态归约原语；`playbackRate` 对齐现有契约 `0.78~0.94`（仅 `slowed-reverb` 生效）                      |
| 7   | **版本快照与恢复语义**   | Stage 2 升级为轻量快照（场景 + 声场/裁剪 + 音源标识，不存音频二进制）；音源不匹配时跳过裁剪并提示；恢复无分镜旧版暂停现有分镜而不删除段落数据            |
| 8   | **长耗时分镜编排**       | 即时动作先提交基准版本卡，`plan_storyboard` 独立异步执行，完成后校验项目/音源/基准，以独立提交生成新版本卡或留待确认应用                                 |
| 9   | **反思自愈与表结构演进** | 反思自愈由 Renderer 宿主诊断驱动、UtilityProcess 纯无状态推理执行；Stage 1 直接给 `music_director_messages` 新增 `action_trace_json`                     |
| 10  | **本地视觉观测策略**     | 渲染端位图进入内存 LRU 时按需计算，零磁盘迁移；先验证主色与按实际画幅裁切的歌词区亮度，边缘显著性仅作为焦点参考建议                                      |
| 11  | **旧逻辑清理与规范门禁** | 重构完成后彻底删除被替代的旧逻辑、冗余正则与无用代码/样式（仅留明示协议与历史数据兼容）；全量遵守 `.rules/*` 并通过 format/lint/typecheck/test/build     |
