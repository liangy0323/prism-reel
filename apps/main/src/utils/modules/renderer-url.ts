import { pathToFileURL } from 'node:url';

import { DEV_RENDERER_URL, isDev } from './env';
import { getProdRendererIndexPath } from './paths';

/**
 * 识别当前运行模式的工作台地址，供导航与 IPC 共用。
 *
 * @param value Chromium 提供的目标或发送页面地址。
 * @returns 开发期允许约定的本机来源，打包版仅允许附带路由哈希的渲染入口文件。
 */
export const isTrustedRendererUrl = (value: string): boolean => {
  if (!URL.canParse(value)) return false;

  const url = new URL(value);
  if (isDev()) {
    return (
      url.protocol === 'http:' && url.origin === new URL(DEV_RENDERER_URL).origin && !url.username && !url.password
    );
  }

  url.hash = '';
  return url.href === pathToFileURL(getProdRendererIndexPath()).href;
};
