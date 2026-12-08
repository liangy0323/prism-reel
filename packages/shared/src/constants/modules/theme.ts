import type { ThemeMode } from '../../types/modules/theme';

/**
 * 应用默认暗黑窗口背景色（用于 Electron 冷启动防白屏）
 */
export const APP_DARK_BG = '#09090d' as const;

/**
 * 窗口主题模式对应的默认背景色映射（供主进程与渲染进程共用）
 */
export const THEME_BACKGROUND_COLORS: Record<ThemeMode, string> = {
  dark: APP_DARK_BG,
  light: '#ffffff',
};
