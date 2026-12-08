import { app } from 'electron';
import { IPC_CHANNELS } from '@prism-reel/shared';
import type { AppRuntimeInfo } from '@prism-reel/shared';

import { handleRendererRequest } from '../renderer';

/**
 * 注册运行时信息查询，向渲染端返回应用名称、版本、Electron 版本与平台。
 */
export const registerAppHandlers = (): void => {
  handleRendererRequest(IPC_CHANNELS.APP_GET_INFO, (): AppRuntimeInfo => {
    return {
      name: app.getName(),
      version: app.getVersion(),
      electronVersion: process.versions.electron,
      platform: process.platform,
    };
  });
};
