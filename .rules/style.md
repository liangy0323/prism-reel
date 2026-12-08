# 样式规范

> 当前 UI 组件库暂未选定，样式体系先以 **纯 SCSS + CSS Variables + BEM** 起手，保持轻快克制，未来接入组件库时无缝衔接。

---

## 一、CSS 变量主题

所有颜色、背景、边框、圆角、阴影等 Design Token 统一通过 CSS 变量维护，不在组件内硬编码散落色值：

- 默认通过暗黑主题变量起手（页面底色 `#09090d`，与 Electron 窗口防白屏底色保持一致）。
- 通过 `data-theme` 预留多主题扩展能力，新增主题只覆写语义变量，不复制组件样式。
- CSS 变量使用通用语义命名，例如 `--color-bg-page`、`--color-bg-panel`、`--color-text-primary`、`--color-border`、`--color-accent`。

---

## 二、Vue 组件样式策略

| 条件 | 方式 |
| --- | --- |
| 样式 ≤ 50 行 | 内联 `<style lang="scss" scoped>` |
| 样式 > 50 行 | 独立样式文件 `<style lang="scss" src="./index.scss" scoped>` |
| 全局样式与变量 | 集中在 `src/styles/` 或 `src/assets/styles/` 统一入口聚合 |

---

## 三、禁止样式穿透（`:deep`）

禁止在组件 `<style scoped>` 中使用 `:deep()`、`::v-deep`、`/deep/`、`>>>`。如需覆盖子组件或未来第三方 UI 组件的内部 DOM，统一收敛到全局覆盖样式模块，并使用当前组件 BEM Block 作为最外层作用域限定。

---

## 四、SCSS BEM 规范

所有 SCSS 遵循 BEM（Block / Element / Modifier）：

- **Block**：`prefix-block`（如 `.studio-shell`、`.transport-bar`）
- **Element**：`block__element`（如 `.studio-shell__topbar`，禁止 `__a__b` 二级嵌套）
- **Modifier**：`block--modifier` 或 `block__element--modifier`（如 `.studio-shell__btn--active`）
- 交互伪类（`:hover`、`:focus-visible`）直接嵌套在对应 Element 内部。

---

## 五、GPU 合成层克制原则

- 严禁在 60fps WebGL / Canvas 舞台画布上方大面积叠加多层 `backdrop-filter: blur()` 或高频率昂贵阴影动画。
- 暗黑工作台面板优先使用高对比实色背景 + 细腻 `1px` 边框塑造高级专业影音工具质感。
