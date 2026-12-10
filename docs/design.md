# PrismReel UI 设计体系与视觉规范

> 本文档是 PrismReel 桌面端 UI 体系、多主题色彩、光学玻璃卡片、边框分隔线、字体字号、布局间距与基础原语的唯一规范真相源。新增场景（如「卡点宣发」「数据动效」）与公共组件一律以此为准。

---

## 1. 设计理念与硬性原则

1. **安静容器，作品优先（二八法则）**
   - 约 80% 的界面面积保持纯净、低噪的底色与卡片秩序，不与实时 60fps 动效画布抢夺视线；约 20% 的色彩预算留给品牌强调色、核心按钮与关键实时数据。
2. **主题与创作画布隔离**
   - 深浅主题仅作用于工作台壳层、侧栏、卡片与表单控件；视频舞台（`--cinema-stage-bg` / `--studio-stage-frame-bg`）与用户场景色板保持独立，切换工作台主题绝不影响已创作视频的画面配色。
3. **克制 GPU 合成层与零响应式动画**
   - 工作区不铺环境渐变、不空转 `backdrop-filter: blur()`、不使用 SVG 噪点叠加层。
   - 卡片边界随动微光由纯原生 `pointermove` + `requestAnimationFrame` 驱动，严禁进入 Vue 响应式；进入 60fps 沉浸制作页或系统开启 `prefers-reduced-motion: reduce` 时自动停用。
4. **纯 SCSS + CSS Variables + BEM**
   - 所有视觉令牌集中维护在 [theme.scss](../apps/renderer/src/assets/styles/modules/theme.scss)，组件内禁止硬编码散落色值，禁止使用 `:deep()` 样式穿透（详规见 [.rules/style.md](../.rules/style.md)）。

---

## 2. 多主题体系与 Electron 首帧同步

PrismReel 支持 `dark`（默认）与 `light` 两套主题，由根节点 `html[data-theme]` 与 `color-scheme` 统一下发，深浅模式共用完全一致的 DOM 与 BEM 结构。

### 2.1 核心色彩令牌与 6 套品牌强调色

工作台内置 **6 套深浅双校准品牌强调色**（定义于 [theme.ts (constants)](../packages/shared/src/constants/modules/theme.ts)，通过根节点 `html[data-accent]` 切换，默认 `emerald`）：

| 预设标识  | 名称           | 深色 `--color-primary` | 浅色 `--color-primary` |
| --------- | -------------- | ---------------------- | ---------------------- |
| `emerald` | 翡翠绿（默认） | `#42b883`              | `#17843a`              |
| `cobalt`  | 钴海蓝         | `#4f9cf9`              | `#1d63c6`              |
| `violet`  | 星云紫         | `#9b87f5`              | `#6344d4`              |
| `amber`   | 琥珀金         | `#e5a93c`              | `#b4690e`              |
| `rose`    | 珊瑚红         | `#f06a7e`              | `#c7344f`              |
| `cyan`    | 极光青         | `#2dd4bf`              | `#0e7c74`              |

所有柔和底、选中边框、侧栏激活态与卡片悬停折光高光均基于 `--color-primary` 通过 `color-mix(in srgb, ...)` 动态派生；所有 Canvas / WebGL / 图表等非 DOM 消费者通过 `useTheme().onThemeChange(({ mode, accent, primaryColor }) => ...)` 统一订阅变更事件（随组件作用域自动解绑），禁止分散调用 `getComputedStyle`。

| 语义角色     | CSS 变量                   | 深色 `dark`                                                 | 浅色 `light`                                                | 用途说明                                       |
| ------------ | -------------------------- | ----------------------------------------------------------- | ----------------------------------------------------------- | ---------------------------------------------- |
| 品牌强调色   | `--color-primary`          | 默认 `#42b883`（随 `data-accent` 切换）                     | 默认 `#17843a`（随 `data-accent` 切换）                     | 主按钮、选中态、焦点轮廓、Hero 极光同步色相    |
| 强调色柔和底 | `--color-primary-soft`     | `color-mix(in srgb, var(--color-primary) 15%, transparent)` | `color-mix(in srgb, var(--color-primary) 10%, transparent)` | 选中胶囊、激活分段、状态底色                   |
| 强调色描边   | `--color-primary-border`   | `color-mix(in srgb, var(--color-primary) 40%, transparent)` | `color-mix(in srgb, var(--color-primary) 34%, transparent)` | 选中框边框、品牌提示描边                       |
| 强调色反字   | `--color-primary-contrast` | `#08150f`                                                   | `#ffffff`                                                   | 实心主按钮内的高对比文字与图标                 |
| 窗口与页面底 | `--body-bg-color`          | `#171717`                                                   | `#f5f5f5`                                                   | 页面底色、标题栏底色，与 Electron 窗口底色同步 |
| 玻璃卡片底面 | `--glass-card-bg`          | `#1e2022`                                                   | `#ffffff`                                                   | 一级模块卡片均匀纯色底面                       |
| 常规卡片底面 | `--card-bg-color`          | `#1c1c1c`                                                   | `#ffffff`                                                   | 嵌套子卡片、输入容器                           |
| 抬升浮层底面 | `--surface-elevated`       | `#232323`                                                   | `#ffffff`                                                   | Popover、抽屉、弹窗、悬浮 Dock                 |
| 凹槽次级底面 | `--surface-subtle`         | `#161616`                                                   | `#f5f5f5`                                                   | 输入框、分段底座、卡片内槽位                   |
| 交互悬停底面 | `--surface-hover`          | `#2a2a2a`                                                   | `#eeeeee`                                                   | 列表项、次级按钮、下拉项悬停态                 |
| 主文字       | `--text-color`             | `#f0f2f0`                                                   | `#181c19`                                                   | 标题、正文、核心数值                           |
| 次级文字     | `--text-secondary`         | `#b4bcb6`                                                   | `#4a544e`                                                   | 说明文案、表单标签、未选中导航                 |
| 弱化文字     | `--text-muted`             | `#7f8882`                                                   | `#6c7670`                                                   | 分组小标题、占位符、辅助提示、时间戳           |
| 卡片弱化文字 | `--glass-card-text-muted`  | `#9aa7a1`                                                   | `#5e6b66`                                                   | 工作台卡片内高可读弱化标注                     |
| 侧栏悬停底   | `--sidebar-hover-bg`       | `#1c1e1c`                                                   | `#ebebeb`                                                   | 侧边栏导航项悬停底色                           |
| 侧栏选中底   | `--sidebar-active-bg`      | `#18231d`                                                   | `#e8f1eb`                                                   | 侧边栏当前激活路由底色                         |
| 侧栏选中边   | `--sidebar-active-border`  | `#2a4034`                                                   | `#c1dbc9`                                                   | 侧边栏当前激活路由边框                         |

### 2.2 语义状态色与影院舞台色

| 语义角色  | 深色 `dark`                                     | 浅色 `light` | 配套变量                                                             |
| --------- | ----------------------------------------------- | ------------ | -------------------------------------------------------------------- |
| 危险/错误 | `#f87171`                                       | `#dc2626`    | `--color-danger` / `-soft` / `-border`                               |
| 成功/就绪 | `#6ee7a6`                                       | `#16703a`    | `--color-success` / `-soft` / `-border`                              |
| 警告/提醒 | `#f4c773`                                       | `#8a530b`    | `--color-warning` / `-soft` / `-border`                              |
| 信息/提示 | `#89b7fb`                                       | `#245fac`    | `--color-info` / `-soft` / `-border`                                 |
| 影院舞台  | `#0a0b0e` / `#080a0b`（固定暗底，不随主题切换） | 同左         | `--cinema-stage-bg`、`--studio-stage-frame-bg`、`--cinema-overlay-*` |

### 2.3 Electron 零白屏与主题切换链路

1. **冷启动首帧一致**：主进程启动时读取 `userData/config.json` 中的 `themeMode`（缺省回落 `dark`），先设置 `nativeTheme.themeSource`，再使用共享常量 `THEME_BACKGROUND_COLORS`（深色 `#171717` / 浅色 `#f5f5f5`，与 `--body-bg-color` 由 [theme.test.ts](../apps/renderer/tests/unit/theme.test.ts) 强制校验一致）创建 `BrowserWindow`，等待 `ready-to-show` 后显示。
2. **Renderer 首帧防闪白**：`index.html` 默认携带 `data-theme="dark"`，首帧脚本 [theme-init.js](../apps/renderer/public/theme-init.js) 在 Vue 挂载前同步系统已选主题，随后 `setupTheme()` 从 DOM 读取当前模式初始化 Pinia。
3. **统一入口与切换动效**：标题栏不放置主题切换按钮，深浅模式统一在 **「设置 → 主题 → 颜色模式」** 切换。桌面端先经 IPC 持久化并同步原生窗口底色；支持 View Transitions API 且未开启减弱动效时，从点击坐标执行 `500ms` 圆形 `clip-path` 扩散过渡，否则直接切换；全程受 `isPending` 锁防并发。
4. **Web 调试预览**：无 `electronAPI` 时刷新默认回到深色，手动切换仅在当前会话生效。

### 2.4 主题与样式代码入口

| 职责                                   | 文件位置                                                                                                                                                                                                                                                                                                    |
| -------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 共享主题常量与原生窗口底色             | [theme.ts (types)](../packages/shared/src/types/modules/theme.ts) · [theme.ts (constants)](../packages/shared/src/constants/modules/theme.ts)                                                                                                                                                               |
| 渲染端首帧写入 `html[data-theme]`      | [index.html](../apps/renderer/index.html) · [theme-init.js](../apps/renderer/public/theme-init.js)                                                                                                                                                                                                          |
| 全局重置、设计令牌、通用卡片与过渡样式 | [base.scss](../apps/renderer/src/assets/styles/modules/base.scss) · [theme.scss](../apps/renderer/src/assets/styles/modules/theme.scss) · [global.scss](../apps/renderer/src/assets/styles/modules/global.scss) · [theme-transition.scss](../apps/renderer/src/assets/styles/modules/theme-transition.scss) |
| Pinia 主题状态与切换封装               | [use-theme.ts](../apps/renderer/src/composables/use-theme.ts) · [theme store](../apps/renderer/src/stores/modules/theme.ts) · [theme.test.ts](../apps/renderer/tests/unit/theme.test.ts)                                                                                                                    |
| 边界随动微光与跨进程主题同步           | [use-glass-spotlight.ts](../apps/renderer/src/composables/use-glass-spotlight.ts) · [window-manager.ts](../apps/main/src/core/window-manager.ts) · [theme-service.ts](../apps/main/src/core/theme-service.ts)                                                                                               |

---

## 3. 通用光学玻璃卡片体系（`.glass-card`）

`.glass-card` 定义于 [global.scss](../apps/renderer/src/assets/styles/modules/global.scss)，是全站所有一级模块面板（侧栏、工作台卡片、音乐视效起始页双卡、二级制作页三卡）的统一容器类；宽高、内边距与排布完全由使用方控制。

### 3.1 均匀底面原则

- 卡片内部底面**必须采用完全均匀纯色**（深色 `#1e2022` / 浅色 `#fff`），严禁使用对角渐变底面或左上角径向泛光，避免大面积卡片产生“左上发亮、右下发暗”的视觉偏重感。
- 禁止在同一视觉层级套娃嵌套 `.glass-card`（例如二级制作页拆为三张独立卡，起始页拆为上下两张独立卡，外层不再套 `.glass-card`）。卡片内部的子区块改用 `--surface-subtle` + `1px solid var(--card-border-color)` 表达凹槽层次。

### 3.2 深浅模式光学结构对比

| 层次              | 深色模式 `dark`                                                                                                      | 浅色模式 `light`                                                                        |
| ----------------- | -------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| 卡片底面          | `--glass-card-bg: #1e2022`                                                                                           | `--glass-card-bg: #fff`                                                                 |
| 顶部 `1px` 高光丝 | 居中渐隐（`50%` 处 `rgb(255 255 255 / 20%)`，两端 `transparent`）                                                    | 居中柔和白光（`50%` 处 `rgb(255 255 255 / 92%)`）                                       |
| `1px` 折光描边    | `::before` `mask-composite: exclude`，上下对称 `180°`（顶 `15%` → 中 `7%` → 底 `5%`）                                | `::before` `mask-composite: exclude`，均匀中性细边（`rgb(15 23 20 / 7% → 10%)`）        |
| 投影与接触边      | 外侧 `1px` 接触暗边 + 托举阴影（`0 2px 4px` + `0 16px 36px -18px`）                                                  | 极轻短距微投影（`0 1px 2px` + `0 2px 6px -2px`，`4%` 透明度，绝不跨 `12px` 间隙拖灰影） |
| 悬停抬升态        | 可点击卡片切至 `--glass-card-stroke-hover` / `--glass-card-spec-hover` / `--glass-card-shadow-hover`（品牌翠绿折光） | 同左，切至低饱和品牌绿描边 + `0 8px 18px -6px rgb(15 23 20 / 8%)` 轻盈抬升              |

### 3.3 边界随动微光与极光同步

- **边界随动微光**：在主布局通过 `useGlassSpotlight` 监听 `pointermove`，按 `rAF` 批处理更新相邻 `.glass-card` 的 `--glass-mx` / `--glass-my`，仅在 `::before` 的 `1px` 描边蒙版内叠加极克制的 `220px` 径向光点（`--glass-card-spot`）。进入沉浸制作页或开启减弱动效时自动停止并清除坐标。
- **Hero Banner 极光同步**：工作台主视觉的 WebGL 极光光晕直接订阅 `useTheme().onThemeChange()`，在切换深浅模式或品牌强调色时实时同步更新极光色相，保持光晕与品牌按钮同色系。

---

## 4. 边框、分隔线与圆角规范

### 4.1 边框与分隔线令牌分级

| 令牌                     | 深色 `dark`              | 浅色 `light`           | 使用场景                                                                           |
| ------------------------ | ------------------------ | ---------------------- | ---------------------------------------------------------------------------------- |
| `--border-color`         | `rgb(255 255 255 / 11%)` | `rgb(24 28 25 / 10%)`  | **默认通用分隔线**：标签栏底线、导演栏区块分隔线、工作站横条分隔线、侧栏底部分隔线 |
| `--border-subtle`        | `rgb(255 255 255 / 8%)`  | `rgb(24 28 25 / 7%)`   | 卡片内弱分隔线、次级分组线、微标签边线                                             |
| `--card-border-color`    | `#2c2c2c`                | `#e2e2e2`              | 按钮、输入框、分段控件、弹层卡片、嵌套子面板的标准 `1px` 描边                      |
| `--border-strong`        | `#3b3b3b`                | `#cfcfcf`              | 控件悬停态强化描边、强调分割                                                       |
| `--color-primary-border` | `rgb(66 184 131 / 38%)`  | `rgb(23 132 58 / 34%)` | 选中态边框、激活预设、活跃状态胶囊                                                 |
| `--focus-ring-color`     | `var(--color-primary)`   | `var(--color-primary)` | 键盘 `:focus-visible` `2px` 轮廓色                                                 |

> **选型约定**：直接绘制在 `.glass-card`（深色 `#1e2022` / 浅色 `#fff`）上的结构分隔线统一使用 `var(--border-color)`，避免使用过暗的实色灰导致深色主题下融进底色。

### 4.2 圆角与同心视觉阶梯

| 令牌          | 尺寸   | 适用对象                                                |
| ------------- | ------ | ------------------------------------------------------- |
| `--radius-sm` | `6px`  | 侧栏导航项、紧凑按钮、下拉选项、小徽标                  |
| `--radius-md` | `8px`  | `.glass-card` 通用模块卡片、标准按钮、输入框、分段控件  |
| `--radius-lg` | `12px` | 浮层 Popover、悬浮控制 Dock、灵感画廊预览图、模态框卡片 |
| `--radius-xl` | `16px` | `PromptComposer` 创作输入框、拖拽遮罩框                 |

> **同心法则**：外层 `.glass-card` 为 `8px` 圆角，当内部元素距离卡片边缘有 `8px` 内边距（如侧栏导航项）时，内层圆角使用 `6px`（`--radius-sm`），确保四角弧度视觉同心。

---

## 5. 字体栈与语义字号体系

### 5.1 字体栈与数字排版

- **无衬线正文**（`--font-sans`）：`Inter, 'PingFang SC', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, 'Noto Sans', sans-serif`
- **等宽技术数据**（`--font-mono`）：`'JetBrains Mono', 'Cascadia Mono', 'SFMono-Regular', Menlo, Consolas, monospace`（用于时间戳、分辨率规格、BPM、偏移量、色值 HEX、版本号）
- **衬线歌词展示**（`--font-serif`）：`'Noto Serif SC', 'Songti SC', 'SimSun', Georgia, serif`
- **等宽数字对齐**：所有动态跳动的时长、计数、百分比、分辨率统一附加 `font-variant-numeric: tabular-nums`，杜绝播放或拖拽时文字水平抖动。

### 5.2 五档语义字号梯度（基准 `1rem = 14px`）

[base.scss](../apps/renderer/src/assets/styles/modules/base.scss) 设定 `html { font-size: calc(14px * var(--font-scale, 1)); }`，即默认 **`1rem = 14px`**（而非 `16px`），并可随 `--font-scale` 全站等比缩放。**严禁按 `16px` 心智直接手写 `0.65rem–0.78rem`（会导致中文缩至 `9px–11px` 模糊断层）**，正文与控件一律消费以下五档语义变量：

| 语义令牌      | `rem` 值   | 基准像素（`1×`） | 适用场景                                                                         |
| ------------- | ---------- | ---------------- | -------------------------------------------------------------------------------- |
| `--text-xs`   | `0.821rem` | `11.5px`         | 仅限极少量等宽规格/时间码、分组小标题、微型徽标与次级说明角标                    |
| `--text-sm`   | `0.857rem` | `12px`           | **中文辅助正文下限**：表单标签、说明文案、快捷预设、紧凑按钮、提示条             |
| `--text-md`   | `0.929rem` | `13px`           | **主要交互控件基准**：标准按钮、侧栏导航、底部 Dock 按钮、对话气泡、抽屉小节标题 |
| `--text-base` | `1rem`     | `14px`           | 卡片主标题、面板标题、项目名称输入、Tab 导航、弹窗／抽屉主标题                   |
| `--text-lg`   | `1.143rem` | `16px`           | 大号空态主标题、次级页面主标题                                                   |

### 5.3 控件高度光学对齐节奏

- **主工具栏与常规操作**：统一 **`34px`** 高度（如制作页顶栏「返回」按钮、项目名称输入框、画幅分段控件、「存为模板」「导出 MP4」、`PromptComposer` 提交按钮、默认 `BaseButton`）。
- **紧凑型辅助控件**：`30px`（`BaseButton size="sm"`、`BaseSelect size="sm"`、音频导入按钮），底部控制栏按钮 `32px`（单行 Dock 总高 `45px`，在 `1280×800` 及以上均保持单行不折行）。
- **微操作按钮**：`26px`（`BaseButton size="xs"`、微调重置按钮）。

---

## 6. 间距与全站布局网格规范

### 6.1 全站统一间距基准（`--layout-gap: 12px`）

全站所有主布局间隙统一由 `theme.scss` 中的 `--layout-gap: 12px` 驱动，禁止各页面私自使用 `16px` 或不对称外边距：

- **主工作区容器**（`.app-layout__main`）：`gap: var(--layout-gap); padding: 0 var(--layout-gap) var(--layout-gap);`（紧贴 `48px` 标题栏下沿，不额外叠加顶边距；左、右、下边距及侧栏与内容区间距统一 `12px`）。
- **模块卡片间距**：工作台各区之间、工作台三列工坊之间、音乐视效起始页上下两卡之间、二级制作页顶栏／导演栏／预览舞台之间，**全部统一 `12px`**。
- **全幅边缘对齐**：工作台与场景一级页外层不再套 `max-width: 1440px` 居中，保证任意宽屏下卡片左右边缘始终与侧栏和窗口保持 `12px` 对齐；仅对内部阅读／输入焦点块（如 `PromptComposer` `max-width: 760px`）单独控宽。

### 6.2 页面容器范式总览

| 区域 / 页面          | 容器组织方式                                                                                      | 关键规范                                                                                                                                                                        |
| -------------------- | ------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 顶部标题栏           | `48px` 无边框拖拽区，左侧品牌 Logo + 名称，右侧最小化／最大化／置顶／关闭                         | 四个窗口控制按钮属于壳层控件，统一加 `tabindex="-1"`、`@mousedown.prevent` 并在点击后 `blur()`，绝不残留绿色焦点外框                                                            |
| 左侧分组侧栏         | 固定 `188px` 独立 `.glass-card`，`8px` 内边距                                                     | 按「工作台」「场景」分组并带 `--text-xs` 弱化小标题；选中项图标点亮 `--color-primary`；规划中场景禁用态展示「规划中」角标，与工作台三卡文案和图标 1:1 对应                      |
| 工作台（Dashboard）  | 外层单 `BaseScrollbar`，纵向三段独立 `.glass-card`（`12px` 间距）                                 | 主视觉 Banner 标题与副标题宽屏单行展示不强行 `ch` 截断；中层三列工坊（`12px` 列距）；底层四列「本机工作站」横条                                                                 |
| 场景一级页（起始页） | 外层单 `BaseScrollbar` 整页自然滚动，上下两张独立 `.glass-card`（`12px` 间距）                    | 上卡「创作输入卡」（`padding: 46px 28px 42px`）+ 下卡「灵感与资产库卡」（`flex: 1` 与侧栏底部齐平）；`1440×900` 下一屏完整展示 4×2 灵感卡无滚动条；空态垂直居中，项目网格顶对齐 |
| 沉浸二级制作页       | 隐藏全局侧栏，拆为顶栏 + 左 AI 导演栏（`372px`）+ 右预览舞台三张独立 `.glass-card`（`12px` 间距） | 顶栏返回按钮精简为 **「返回」**（`title="返回项目大厅"`），交互控件统一 `34px` 齐高；导演栏收起时左右间距平滑归零                                                               |

---

## 7. 动效、层级与基础组件原语

### 7.1 动效曲线与减弱动效

- **标准过渡**：`--transition-fast: 160ms ease`（按钮、边框、悬停色）、`--transition-base: 220ms ease`（面板展开、抽屉滑入）、`--ease-out-expo: cubic-bezier(0.16, 1, 0.3, 1)`（弹层进出）。
- **无障碍降级**：[base.scss](../apps/renderer/src/assets/styles/modules/base.scss) 在 `@media (prefers-reduced-motion: reduce)` 下全局将动画与过渡时长归零，主题切换与卡片随动微光同步尊重该系统偏好。

### 7.2 Z-Index 层级阶梯

| 令牌                | 层级   | 适用元素                                 |
| ------------------- | ------ | ---------------------------------------- |
| `--z-stage-overlay` | `5`    | 舞台左上／右上状态胶囊与加载提示         |
| `--z-popover`       | `12`   | 底部 Dock 上方弹出的裁剪／歌词／微调卡片 |
| `--z-banner`        | `40`   | 右下角更新提示横幅                       |
| `--z-overlay-stack` | `2000` | `--z-drawer` 与 `--z-dialog` 共用顶层栈  |

### 7.3 基础组件原语

所有公共原语位于 `apps/renderer/src/components/base/`，统一消费上述 `--text-*`、`--radius-*`、`--border-*` 与主题令牌：

- **交互与输入**：`BaseButton`（`primary` / `secondary` / `ghost` / `danger` / `icon`；`xs` / `sm` / 默认）、`BaseSegmented`（默认 / `md` / `tiles`）、`BaseSelect`、`BaseSlider`、`BaseSwitch`、`BaseInput`
- **容器与反馈**：`BaseDialog`、`BaseConfirm`（全局单一宿主 + 命令式 `confirmDialog()`，统一承接项目/模板/模型删除与清空对话等破坏性操作二次确认）、`BaseToast`（全局宿主，提供成功、信息、警告和失败提示）、`BaseDrawer`、`BasePopoverCard`、`BaseScrollbar`、`BaseEmpty`、`BaseLoading`、`BaseIcon`
- **业务复用**：`StudioShell`（工坊顶栏、导演栏和预览舞台的通用布局）、`ExportDialog`（工坊音轨摘要与通用 MP4 导出设置）、`PromptComposer`（工作台统一创作输入器）、`SettingsDialog`（多分区设置弹窗）
- **悬停提示**：`BaseTooltip` 为控件提供主题化提示，触发器绑定插槽提供的 `describedBy`，保持键盘焦点与读屏说明。
- **AI 生成反馈**：`BaseSparkLoading` 使用双星动画标识导演的流式生成，可按场景设置颜色、尺寸和循环时长，跟随系统的减少动画偏好。

---

## 8. 新页面接入与验收清单

新增场景页面或重构模块时，按以下清单逐项核对：

1. **容器与间距**：一级模块使用 `.glass-card`，禁止嵌套 `.glass-card`；卡片间距与外边距严格使用 `var(--layout-gap)`（`12px`）。
2. **颜色与分隔线**：严禁硬编码页面底色、文字色或边框色；卡片内主分隔线使用 `var(--border-color)`，控件边框使用 `var(--card-border-color)`。
3. **字号下限**：全部使用 `--text-xs` 至 `--text-lg`，中文正文与交互控件不低于 `--text-sm`（`12px`）。
4. **焦点与无障碍**：仅壳层装饰控件排除 Tab 焦点，常规按钮与表单完整保留 `:focus-visible`（`--focus-ring-color`）与 `aria-label` / `title`。
5. **双主题与多分辨率验收**：
   - 运行 `pnpm format:check`、`pnpm lint`、`pnpm typecheck`、`pnpm test`（含 `theme.test.ts` 原生窗口底色一致性单测）。
   - Windows 下运行 `pnpm package --dir` 与 `node apps/main/tests/smoke/packaged-app.mjs`，并在深色与浅色模式下实机核对首帧无白屏、卡片边框与阴影干净无拖影、主要工具栏在 `1280×800` 与 `1440×900` 下均无意外折行或溢出。
