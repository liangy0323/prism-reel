import { ipcMain } from 'electron';
import { IPC_CHANNELS } from '@prism-reel/shared';

import { setThemeMode } from '@/core/theme-service';

/**
 * 注册桌面主题切换请求，由主进程验证参数并同步持久化与窗口外观。
 */
export const registerThemeHandlers = (): void => {
  ipcMain.handle(IPC_CHANNELS.THEME_SET_MODE, (_event, mode: unknown) => setThemeMode(mode));
};
