import { BrowserWindow, nativeTheme } from 'electron';
import { DEFAULT_THEME_MODE, THEME_BACKGROUND_COLORS } from '@prism-reel/shared';
import type { ThemeMode } from '@prism-reel/shared';

import { storeService } from './store-service';

/**
 * 桌面主题在本地偏好文件中的键名，供窗口创建和切换时使用。
 */
const THEME_STORE_KEY = 'themeMode';

/**
 * 读取上次保存的桌面主题。未设置或遇到无效值时使用默认深色主题。
 */
export const getThemeMode = (): ThemeMode => {
  const mode = storeService.get(THEME_STORE_KEY);
  return mode === 'light' || mode === 'dark' ? mode : DEFAULT_THEME_MODE;
};

/**
 * 先保存偏好，再更新 Chromium 的主题和已经打开的窗口底色。
 *
 * @param mode 来自渲染端的主题值，只有深色与浅色可写入。写入失败时保留当前外观。
 */
export const setThemeMode = (mode: unknown): void => {
  if (mode !== 'dark' && mode !== 'light') {
    throw new Error('不支持的界面主题。');
  }

  storeService.set(THEME_STORE_KEY, mode);
  nativeTheme.themeSource = mode;
  for (const window of BrowserWindow.getAllWindows()) {
    window.setBackgroundColor(THEME_BACKGROUND_COLORS[mode]);
  }
};
