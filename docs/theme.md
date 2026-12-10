# PrismReel 深浅主题方案

PrismReel 的工作台目前支持 `dark` 和 `light`，默认使用深色。主题覆盖整个工作台、Dashboard 背景及 Electron 原生窗口。视频预览和导出的颜色由场景色板决定，切换工作台主题时，已经创建的场景继续使用自己的色板。

| 模式    | 强调色 `--color-primary` | 页面底色 `--body-bg-color` | 卡片背景 `--card-bg-color` | 卡片边框 `--card-border-color` |
| ------- | ------------------------ | -------------------------- | -------------------------- | ------------------------------ |
| `dark`  | `#42b883`                | `#171717`                  | `#1c1c1c`                  | `#2c2c2c`                      |
| `light` | `#17843a`                | `#f5f5f5`                  | `#fff`                     | `#e2e2e2`                      |

Electron 原生窗口底色取自共享常量 `THEME_BACKGROUND_COLORS`，深色为 `#171717`，浅色为 `#f5f5f5`，与 Renderer 的 `--body-bg-color` 严格保持一致（由主题单测守卫）。

## 代码入口

| 职责                                         | 位置                                                                                                                                                                                   |
| -------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 定义主题值、默认模式和原生窗口底色           | [共享类型](../packages/shared/src/types/modules/theme.ts) · [共享常量](../packages/shared/src/constants/modules/theme.ts)                                                              |
| 在首帧写入 `html[data-theme]`                | [Renderer HTML](../apps/renderer/index.html) · [首帧脚本](../apps/renderer/public/theme-init.js)                                                                                       |
| 维护 CSS 语义变量、过渡样式及 `color-scheme` | [theme.scss](../apps/renderer/src/assets/styles/modules/theme.scss) · [theme-transition.scss](../apps/renderer/src/assets/styles/modules/theme-transition.scss)                        |
| 初始化 Pinia，并统一切换主题                 | [Renderer 入口](../apps/renderer/src/index.ts) · [use-theme.ts](../apps/renderer/src/composables/use-theme.ts) · [主题 Store](../apps/renderer/src/stores/modules/theme.ts)            |
| 创建原生窗口、恢复与持久化偏好               | [window-manager.ts](../apps/main/src/core/window-manager.ts) · [theme-service.ts](../apps/main/src/core/theme-service.ts) · [store-service.ts](../apps/main/src/core/store-service.ts) |
| 跨进程切换主题                               | [Preload](../packages/preload/src/index.ts) · [主题 IPC](../apps/main/src/ipc/modules/theme.ts)                                                                                        |

## Electron 与 Web 的行为

1. **Electron 冷启动**。主进程从 `userData/config.json` 的 `themeMode` 读取上次偏好，缺失或非法时回落到 `dark`。创建窗口前先设置 `nativeTheme.themeSource`，并向 `BrowserWindow` 提供该模式的原生底色。
2. **Renderer 首帧**。HTML 默认带 `data-theme="dark"`。当 Preload 就绪且 Chromium 报告当前为浅色时，首帧同步脚本（`public/theme-init.js`）在 Vue 挂载前设为 `light`。随后 `setupTheme()` 从 DOM 读取已生效的模式初始化 Pinia。主窗口在 `ready-to-show` 后显示。
3. **由标题栏切换**。组件调用 `useTheme().toggleTheme(event)`。桌面版先通过 `window.electronAPI.theme.setMode()` 请求主进程校验并保存偏好，同步 `nativeTheme` 和原生底色；调用成功后，若环境支持 View Transitions API 且未开启 `prefers-reduced-motion: reduce`，则从触发坐标（键盘触发取按钮中心）以 `500ms` 圆形 `clip-path` 扩散展开新主题，否则直接切换根节点和 Pinia。全过程由全局 `isPending` 锁防并发；主进程写入失败时保留原模式，由标题栏显示重试反馈。
4. **浏览器预览**。Web 没有 `electronAPI`。刷新默认回到深色，手动切换只更新当前页面的根节点和 Pinia。当前的 Web 调试页以会话内预览为主。

## 组件如何接入

- 常规组件直接消费 `theme.scss` 的语义变量，例如 `--text-color`、`--card-bg-color`、`--card-border-color`。焦点轮廓使用 `--focus-ring-color`。同一个组件在两种模式下复用 DOM 和 BEM 样式。
- 需要在 TS 中感知模式时，通过 `useTheme()` 读取响应式 `mode`。切换入口也由这个 composable 提供，以便桌面端同时完成保存和原生窗口更新。
- 只调整工作区颜色时，更新 `theme.scss` 的组件语义变量。调整整个窗口底色时，同时更新共享包中的 `THEME_BACKGROUND_COLORS` 和两套 `--body-bg-color`。现有单测会比较它们。
- 扩展主题模式时，沿着表中的入口检查共享类型、主进程校验、原生主题映射、首帧取值、切换入口及每套 CSS 令牌。Electron 的 `nativeTheme.themeSource` 使用自己的枚举，新增界面主题需要明确映射到它支持的模式。

## 工作区与 Dashboard 卡片

- `.workspace-page` 提供相对定位和 `100%` 宽高。`.glass-card` 提供随主题变化的半透明底色、左上角柔光、分层边缘光（顶部主光、左侧次光、底部厚度）、外投影、灰阶噪点和 `8px` 圆角。侧栏使用 `.glass-card`，音乐视效页同时使用两个类。[全局样式](../apps/renderer/src/assets/styles/modules/global.scss)
- Dashboard 的 5 张独立卡片统一使用 `.glass-card`。顶层是通栏 WebGL 极光 Banner，中层是三列创作工坊卡片，底层是四列「本机工作站」设备横条。窄容器下切换为单列或两列。[Dashboard 样式](../apps/renderer/src/views/dashboard/index.scss)
- 工作区不再铺环境光，窗口底色保持纯净。`.glass-card` 默认使用 `--glass-card-filter`（深色 `blur(24px) saturate(160%)`，浅色 `blur(24px) saturate(180%)`），可点击卡片悬停时切换到 `--glass-card-rim-hover` 与 `--glass-card-shadow-hover`。音乐视效主容器通过 `--glass-card-backdrop: none` 关闭滤镜并隐藏噪点层，避免影响 60fps 舞台。

## 验收

1. 用干净配置启动 Electron，确认首屏为深色，窗口底色与工作台卡片层次区分清楚。
2. 在「设置 → 主题」切换至浅色，确认原生窗口底色、标题栏图标、侧栏、工作区卡片和 Dashboard 卡片同步刷新。关闭和重启后仍采用浅色。
3. 在 Web 打开 Dashboard，通过设置切换深浅主题，刷新恢复默认深色。
4. 运行 `pnpm typecheck`、`pnpm test`。Windows 下运行 `pnpm package --dir` 和 `node apps/main/tests/smoke/packaged-app.mjs`，验证打包后的首帧、切换和窗口控制。
