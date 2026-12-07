import { BrowserWindow } from 'electron';
import { APP_DARK_BG } from '@prism-reel/shared';

import {
  MAIN_DEFAULT_HEIGHT,
  MAIN_DEFAULT_WIDTH,
  MAIN_MIN_HEIGHT,
  MAIN_MIN_WIDTH,
} from '@/config';
import { isDev } from '@/utils/env';
import { DEV_RENDERER_URL, getPreloadPath, getProdRendererIndexPath } from '@/utils/paths';

let mainWindow: BrowserWindow | null = null;

export const getMainWindow = (): BrowserWindow | null => mainWindow;

export const createMainWindow = (): BrowserWindow => {
  const win = new BrowserWindow({
    width: MAIN_DEFAULT_WIDTH,
    height: MAIN_DEFAULT_HEIGHT,
    minWidth: MAIN_MIN_WIDTH,
    minHeight: MAIN_MIN_HEIGHT,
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
