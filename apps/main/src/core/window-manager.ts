import { BrowserWindow } from 'electron';
import { APP_DARK_BG } from '@prism-reel/shared';

import { MAIN_DEFAULT_HEIGHT, MAIN_DEFAULT_WIDTH, MAIN_MIN_HEIGHT, MAIN_MIN_WIDTH } from '@/constants';
import { DEV_RENDERER_URL, getPreloadPath, getProdRendererIndexPath, isDev } from '@/utils';

/**
 * 持有当前主窗口的引用，窗口关闭时清空，以便应用重新激活时创建新窗口。
 */
let mainWindow: BrowserWindow | null = null;

/**
 * 返回当前主窗口。应用尚未创建窗口或窗口已关闭时返回 null。
 */
export const getMainWindow = (): BrowserWindow | null => mainWindow;

/**
 * 创建并登记主窗口，页面准备好后再显示以避免启动白屏。
 *
 * @returns 浏览器窗口实例。调用时窗口已创建，页面仍可能在加载。
 */
export const createMainWindow = (): BrowserWindow => {
  const win = new BrowserWindow({
    width: MAIN_DEFAULT_WIDTH,
    height: MAIN_DEFAULT_HEIGHT,
    minWidth: MAIN_MIN_WIDTH,
    minHeight: MAIN_MIN_HEIGHT,
    titleBarStyle: 'hidden',
    center: true,
    backgroundColor: APP_DARK_BG,
    show: false,
    webPreferences: {
      preload: getPreloadPath(),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  if (isDev()) {
    void win.loadURL(DEV_RENDERER_URL);
  } else {
    void win.loadFile(getProdRendererIndexPath());
  }

  win.once('ready-to-show', () => {
    win.show();
  });

  if (isDev()) {
    win.webContents.openDevTools({ mode: 'detach' });
  }

  win.on('closed', () => {
    if (mainWindow === win) {
      mainWindow = null;
    }
  });

  mainWindow = win;
  return win;
};
