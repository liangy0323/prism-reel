import type { ThemeAccent, ThemeAccentPreset, ThemeMode } from '../../types/modules/theme';

/**
 * 未保存外观偏好时使用的界面主题。
 */
export const DEFAULT_THEME_MODE: ThemeMode = 'dark';

/**
 * 未保存强调色偏好时使用的默认品牌强调色。
 */
export const DEFAULT_THEME_ACCENT: ThemeAccent = 'emerald';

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

/**
 * 6 套深浅双校准品牌强调色预设表，供外观设置、CSS 令牌校对及 Canvas/WebGL 统一订阅解析使用。
 */
export const THEME_ACCENT_PRESETS: readonly ThemeAccentPreset[] = [
  {
    id: 'emerald',
    name: '翡翠绿',
    dark: '#42b883',
    light: '#17843a',
    darkContrast: '#08150f',
    lightContrast: '#ffffff',
  },
  {
    id: 'cobalt',
    name: '钴海蓝',
    dark: '#4f9cf9',
    light: '#1d63c6',
    darkContrast: '#071426',
    lightContrast: '#ffffff',
  },
  {
    id: 'violet',
    name: '星云紫',
    dark: '#9b87f5',
    light: '#6344d4',
    darkContrast: '#120c29',
    lightContrast: '#ffffff',
  },
  {
    id: 'amber',
    name: '琥珀金',
    dark: '#e5a93c',
    light: '#b4690e',
    darkContrast: '#1f1404',
    lightContrast: '#ffffff',
  },
  {
    id: 'rose',
    name: '珊瑚红',
    dark: '#f06a7e',
    light: '#c7344f',
    darkContrast: '#24080e',
    lightContrast: '#ffffff',
  },
  {
    id: 'cyan',
    name: '极光青',
    dark: '#2dd4bf',
    light: '#0e7c74',
    darkContrast: '#041a18',
    lightContrast: '#ffffff',
  },
];

/**
 * 按标识索引的强调色查找表。
 */
export const THEME_ACCENT_MAP: Record<ThemeAccent, ThemeAccentPreset> = THEME_ACCENT_PRESETS.reduce(
  (acc, item) => {
    acc[item.id] = item;
    return acc;
  },
  {} as Record<ThemeAccent, ThemeAccentPreset>
);

/**
 * 校验未知输入是否为合法的内置强调色标识。
 */
export const isThemeAccent = (value: unknown): value is ThemeAccent =>
  typeof value === 'string' && Object.prototype.hasOwnProperty.call(THEME_ACCENT_MAP, value);

/**
 * 按当前深浅模式与强调色预设直接解析品牌主色 HEX，避免渲染端重复读取 DOM 样式。
 *
 * @param mode 当前界面深浅模式。
 * @param accent 当前界面强调色标识。
 */
export const resolveThemePrimaryColor = (mode: ThemeMode, accent: ThemeAccent): string => {
  const preset = THEME_ACCENT_MAP[accent] ?? THEME_ACCENT_MAP[DEFAULT_THEME_ACCENT];
  return mode === 'light' ? preset.light : preset.dark;
};
