import { existsSync } from 'node:fs';
import { BrowserWindow, ipcMain, shell } from 'electron';
import { IPC_CHANNELS } from '@prism-reel/shared';

import { getWindowState } from '@/core/window-manager';

/**
 * 注册当前渲染窗口的控制操作，并将网页地址或已存在的本地路径交给系统打开。
 */
export const registerWindowHandlers = (): void => {
  ipcMain.handle(IPC_CHANNELS.WINDOW_GET_STATE, (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    return win ? getWindowState(win) : null;
  });

  ipcMain.handle(IPC_CHANNELS.WINDOW_MINIMIZE, (event) => {
    BrowserWindow.fromWebContents(event.sender)?.minimize();
  });

  ipcMain.handle(IPC_CHANNELS.WINDOW_TOGGLE_ALWAYS_ON_TOP, (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (win) win.setAlwaysOnTop(!win.isAlwaysOnTop());
  });

  ipcMain.handle(IPC_CHANNELS.WINDOW_MAXIMIZE, (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (!win) return;
    if (win.isMaximized()) {
      win.unmaximize();
    } else {
      win.maximize();
    }
  });

  ipcMain.handle(IPC_CHANNELS.WINDOW_CLOSE, (event) => {
    BrowserWindow.fromWebContents(event.sender)?.close();
  });

  ipcMain.handle(IPC_CHANNELS.WINDOW_OPEN_EXTERNAL, async (_event, urlOrPath: string) => {
    if (!urlOrPath || typeof urlOrPath !== 'string') return;

    // 网页仅交给系统处理 HTTP 和 HTTPS 协议，本地路径需要先通过存在性检查。
    if (urlOrPath.startsWith('http://') || urlOrPath.startsWith('https://')) {
      await shell.openExternal(urlOrPath);
      return;
    }

    if (!existsSync(urlOrPath)) {
      throw new Error(`文件不存在: ${urlOrPath}`);
    }

    const errorMessage = await shell.openPath(urlOrPath);
    if (errorMessage) {
      throw new Error(`打开本地文件失败: ${errorMessage}`);
    }
  });
};
