import { app, ipcMain } from 'electron';
import { IPC_CHANNELS, type AppRuntimeInfo } from '@prism-reel/shared';

export const registerAppIpc = (): void => {
  ipcMain.handle(IPC_CHANNELS.APP_GET_INFO, (): AppRuntimeInfo => {
    return {
      name: app.getName(),
      version: app.getVersion(),
      electronVersion: process.versions.electron,
      platform: process.platform,
    };
  });
};
