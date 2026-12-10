import { defineStore } from 'pinia';
import { computed, ref } from 'vue';
import { DEFAULT_THEME_ACCENT, DEFAULT_THEME_MODE, resolveThemePrimaryColor } from '@prism-reel/shared';
import type { ThemeAccent, ThemeChangeSnapshot, ThemeMode } from '@prism-reel/shared';

/**
 * 保存渲染端当前生效的界面主题、品牌强调色与切换态，供跨页面组件与 Canvas/WebGL 统一订阅。
 */
export const useThemeStore = defineStore('theme', () => {
  const mode = ref<ThemeMode>(DEFAULT_THEME_MODE);
  const accent = ref<ThemeAccent>(DEFAULT_THEME_ACCENT);
  const isPending = ref(false);

  /**
   * 当前深浅模式与强调色预设共同解析出的品牌主色 HEX。
   */
  const primaryColor = computed<string>(() => resolveThemePrimaryColor(mode.value, accent.value));

  /**
   * 当前外观快照（供统一主题变更事件下发）。
   */
  const snapshot = computed<ThemeChangeSnapshot>(() => ({
    mode: mode.value,
    accent: accent.value,
    primaryColor: primaryColor.value,
  }));

  /**
   * 同步已经应用到工作台的主题，供渲染端刷新低频外观状态。
   *
   * @param value 当前生效的深色或浅色主题。
   */
  const setMode = (value: ThemeMode): void => {
    mode.value = value;
  };

  /**
   * 同步已经应用到工作台的品牌强调色。
   *
   * @param value 当前生效的品牌强调色标识。
   */
  const setAccent = (value: ThemeAccent): void => {
    accent.value = value;
  };

  /**
   * 更新主题切换锁定态，在主进程持久化与扩散动画期间防止多个入口并发触发。
   *
   * @param pending 是否正处于主题提交或过渡动画阶段。
   */
  const setPending = (pending: boolean): void => {
    isPending.value = pending;
  };

  return { mode, accent, primaryColor, snapshot, isPending, setMode, setAccent, setPending };
});
