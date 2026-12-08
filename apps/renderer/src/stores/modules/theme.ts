import { defineStore } from 'pinia';
import { ref } from 'vue';

import { DEFAULT_THEME_MODE } from '@prism-reel/shared';
import type { ThemeMode } from '@prism-reel/shared';

/**
 * 保存渲染端当前生效的界面主题，供跨页面的标题栏与组件读取。
 */
export const useThemeStore = defineStore('theme', () => {
  const mode = ref<ThemeMode>(DEFAULT_THEME_MODE);

  /**
   * 同步已经应用到工作台的主题，供渲染端刷新低频外观状态。
   *
   * @param value 当前生效的深色或浅色主题。
   */
  const setMode = (value: ThemeMode): void => {
    mode.value = value;
  };

  return { mode, setMode };
});
