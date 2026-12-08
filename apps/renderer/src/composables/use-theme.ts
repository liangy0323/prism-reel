import { storeToRefs } from 'pinia';

import { useThemeStore } from '@/stores';
import { DEFAULT_THEME_MODE } from '@prism-reel/shared';
import type { ThemeMode } from '@prism-reel/shared';

/**
 * 在 Vue 挂载前，将 HTML 首帧已经应用的主题同步到界面状态。
 *
 * @param themeStore 当前应用的主题 Store。
 */
export const setupTheme = (themeStore: ReturnType<typeof useThemeStore>): void => {
  const mode = document.documentElement.dataset.theme;
  themeStore.setMode(mode === 'light' || mode === 'dark' ? mode : DEFAULT_THEME_MODE);
};

/**
 * 统一工作台的主题切换入口。桌面端等待主进程保存偏好并应用窗口主题，随后更新页面变量。
 */
export const useTheme = () => {
  const themeStore = useThemeStore();
  const { mode, isPending } = storeToRefs(themeStore);

  /**
   * 切换到另一种主题。通过全局 isPending 锁防止标题栏或快捷键并发触发；主进程失败时保留原外观。
   */
  const toggleTheme = async (): Promise<void> => {
    if (isPending.value) return;
    themeStore.setPending(true);
    try {
      const value: ThemeMode = mode.value === 'dark' ? 'light' : 'dark';
      await window.electronAPI?.theme.setMode(value);
      document.documentElement.dataset.theme = value;
      themeStore.setMode(value);
    } finally {
      themeStore.setPending(false);
    }
  };

  return { mode, isPending, toggleTheme };
};
