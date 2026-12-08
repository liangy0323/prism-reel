/// <reference types="@rsbuild/core/types" />

import type { IpcBridge } from '@prism-reel/shared';

declare global {
  interface Window {
    /**
     * Electron Preload 通过 contextBridge 注入的跨进程桥接对象
     *
     * 通过浏览器访问 Rsbuild 开发页面时为 undefined，调用方须做可选判断。
     */
    electronAPI?: IpcBridge;
  }
}

export {};
