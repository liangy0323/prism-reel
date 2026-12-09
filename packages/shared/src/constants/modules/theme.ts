import type { ThemeMode } from '../../types/modules/theme';

/**
 * 未保存外观偏好时使用的界面主题。
 */
export const DEFAULT_THEME_MODE: ThemeMode = 'dark';

/**
 * Electron 深色窗口底色，与渲染端 theme.scss 的深色页面底色同步。
 */
export const APP_DARK_BG = '#171717' as const;

/**
 * Electron 窗口外壳使用的底色，与渲染端 theme.scss 的 --body-bg-color 保持一致。
 */
export const THEME_BACKGROUND_COLORS: Record<ThemeMode, string> = {
  dark: APP_DARK_BG,
  light: '#f5f5f5',
};
