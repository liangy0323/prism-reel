import { defineStore } from 'pinia';
import { ref } from 'vue';

import { DEFAULT_THEME_MODE } from '@prism-reel/shared';
import type { ThemeMode } from '@prism-reel/shared';

/**
 * 保存渲染端当前生效的界面主题与切换态，供跨页面的标题栏与组件共享。
 */
export const useThemeStore = defineStore('theme', () => {
  const mode = ref<ThemeMode>(DEFAULT_THEME_MODE);
  const isPending = ref(false);

  /**
   * 同步已经应用到工作台的主题，供渲染端刷新低频外观状态。
   *
   * @param value 当前生效的深色或浅色主题。
   */
  const setMode = (value: ThemeMode): void => {
    mode.value = value;
  };

  /**
   * 更新主题切换锁定态，在主进程持久化与扩散动画期间防止多个入口并发触发。
   *
   * @param pending 是否正处于主题提交或过渡动画阶段。
   */
  const setPending = (pending: boolean): void => {
    isPending.value = pending;
  };

  return { mode, isPending, setMode, setPending };
});
