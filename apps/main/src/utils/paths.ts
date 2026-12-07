import path from 'path';
import { app } from 'electron';

import { isDev } from './env';

const DEV_PORT = process.env.RENDERER_DEV_PORT || '3166';
export const DEV_RENDERER_URL = `http://localhost:${DEV_PORT}`;

export const getPreloadPath = (): string => {
  if (isDev()) {
    return path.join(__dirname, '../../../../packages/preload/dist/index.js');
  }
  return path.join(process.resourcesPath, 'preload/index.js');
};

export const getProdRendererIndexPath = (): string => {
  return path.join(process.resourcesPath, 'renderer/index.html');
};

export const getAgentEntryPath = (): string => {
  if (isDev()) {
    return path.join(__dirname, '../../../agent/dist/index.mjs');
  }
  return path.join(process.resourcesPath, 'agent/index.mjs');
};

export const getAppUserDataPath = (...segments: string[]): string => {
  return path.join(app.getPath('userData'), ...segments);
};
