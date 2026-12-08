# PrismReel 深浅主题方案

PrismReel 的工作台目前支持 `dark` 和 `light`，默认使用深色。主题覆盖整个工作台、Dashboard 背景及 Electron 原生窗口。视频预览和导出的颜色由场景色板决定，切换工作台主题时，已经创建的场景继续使用自己的色板。

| 模式    | 强调色 `--color-primary` | 窗口与页面底色 `--body-bg-color` | 工作区底色 `--page-bg-color` |
| ------- | ------------------------ | -------------------------------- | ---------------------------- |
| `dark`  | `#42b883`                | `#111`                           | `#1a1a1a`                    |
| `light` | `#17843a`                | `#f5f5f5`                        | `#fff`                       |

## 代码入口

| 职责                               | 位置                                                                                                                                                                                   |
| ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 定义主题值、默认模式和原生窗口底色 | [共享类型](../packages/shared/src/types/modules/theme.ts) · [共享常量](../packages/shared/src/constants/modules/theme.ts)                                                              |
| 在首帧写入 `html[data-theme]`      | [Renderer HTML](../apps/renderer/index.html)                                                                                                                                           |
| 维护 CSS 语义变量及 `color-scheme` | [theme.scss](../apps/renderer/src/assets/styles/modules/theme.scss)                                                                                                                    |
| 初始化 Pinia，并统一切换主题       | [Renderer 入口](../apps/renderer/src/index.ts) · [use-theme.ts](../apps/renderer/src/composables/use-theme.ts) · [主题 Store](../apps/renderer/src/stores/modules/theme.ts)            |
| 创建原生窗口、恢复与持久化偏好     | [window-manager.ts](../apps/main/src/core/window-manager.ts) · [theme-service.ts](../apps/main/src/core/theme-service.ts) · [store-service.ts](../apps/main/src/core/store-service.ts) |
| 跨进程切换主题                     | [Preload](../packages/preload/src/index.ts) · [主题 IPC](../apps/main/src/ipc/modules/theme.ts)                                                                                        |

## Electron 与 Web 的行为

1. **Electron 冷启动**。主进程从 `userData/config.json` 的 `themeMode` 读取上次偏好，缺失或非法时回落到 `dark`。创建窗口前先设置 `nativeTheme.themeSource`，并向 `BrowserWindow` 提供与本模式一致的原生底色。
2. **Renderer 首帧**。HTML 默认带 `data-theme="dark"`。当 Preload 就绪且 Chromium 报告当前为浅色时，内联脚本在 Vue 挂载前设为 `light`。随后 `setupTheme()` 从 DOM 读取已生效的模式初始化 Pinia。主窗口在 `ready-to-show` 后显示。
3. **由标题栏切换**。组件调用 `useTheme().toggleTheme()`。桌面版先通过 `window.electronAPI.theme.setMode()` 请求主进程校验并保存偏好，同步 `nativeTheme` 和原生底色。调用成功后更新根节点和 Pinia。请求失败时保留原模式，由标题栏显示重试反馈。
4. **浏览器预览**。Web 没有 `electronAPI`。刷新默认回到深色，手动切换只更新当前页面的根节点和 Pinia。当前的 Web 调试页以会话内预览为主。

## 组件如何接入

- 常规组件直接消费 `theme.scss` 的语义变量，例如 `--text-color`、`--page-bg-color`、`--page-border-color`、`--page-inset-shadow-color`。焦点轮廓使用 `--focus-ring-color`。同一个组件在两种模式下复用 DOM 和 BEM 样式。
- 需要在 TS 中感知模式时，通过 `useTheme()` 读取响应式 `mode`。切换入口也由这个 composable 提供，以便桌面端同时完成保存和原生窗口更新。
- 只调整工作区颜色时，更新 `theme.scss` 的组件语义变量。调整整个窗口底色时，同时更新共享包中的 `THEME_BACKGROUND_COLORS` 和两套 `--body-bg-color`。现有单测会比较它们。
- 扩展主题模式时，沿着表中的入口检查共享类型、主进程校验、原生主题映射、首帧取值、切换入口及每套 CSS 令牌。Electron 的 `nativeTheme.themeSource` 使用自己的枚举，新增界面主题需要明确映射到它支持的模式。

## Dashboard 波浪背景

[DashboardBackground](../apps/renderer/src/views/dashboard/components/dashboard-background/index.vue) 只在 Dashboard 挂载。它把 `--dashboard-wave-horizon`、`--dashboard-wave-body` 和 `--dashboard-wave-crest` 解析为实际色值，交给附件中提供的 [GradientWaves WebGL 组件](../apps/renderer/src/views/dashboard/components/dashboard-background/gradient-waves.vue)。浅色主题同时启用 Shader 的浅色混合模式。切换时更新颜色与混合参数，保留画布和播放进度。

背景在内容下方绘制，标题栏、侧栏、工作区边框和内阴影由各自的布局样式控制。鼠标移动会影响视角和光向，背景只响应移动，页面内容可照常点击。Dashboard 将画布像素比限制为 1。窗口隐藏时暂停，系统启用减少动态效果时保留静态波面，WebGL 无法初始化时由 `--dashboard-wave-fallback` 对应的 CSS 渐变承接。这些画面属于工作台装饰层，场景预览与导出由 `src/engine/` 单独负责。

首页的横屏、竖屏和方形选项分别即时更新取景框及参考尺寸，初始比例取自 `DEFAULT_SCENE_SPEC.aspectRatio`。当前选择保存在 [Dashboard 页面](../apps/renderer/src/views/dashboard/index.vue) 内，供首页构图预览。

GradientWaves 源自 [Vue Bits](https://vue-bits.dev/backgrounds/gradient-waves)，组件及其修改沿用上游许可。相关声明随 Web 和 Electron 构建一起分发。[组件许可证](../apps/renderer/public/vue-bits.LICENSE.md)

## 验收

1. 用干净配置启动 Electron，确认首屏为深色，窗口底色与工作区区分清楚。
2. 切换至浅色，确认标题栏图标、正文、工作区及波浪同步刷新。关闭和重启后仍采用浅色。
3. 在 Web 打开 Dashboard，确认可以切换两套配色，刷新恢复默认深色。
4. 在 Dashboard 移动指针，确认波面光向有响应。点击空白区域时观察波浪继续自然滚动。启用系统减少动态效果后检查静态画面，并确认标题栏按钮仍可操作。
5. 运行 `pnpm typecheck`、`pnpm test`。Windows 下运行 `pnpm package --dir` 和 `node apps/main/tests/smoke/packaged-app.mjs`，验证打包后的首帧、切换和窗口控制。
