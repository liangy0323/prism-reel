/// <reference types="@rsbuild/core/types" />

import type { PrismElectronAPI } from '@prism-reel/shared';

declare global {
  interface Window {
    electronAPI?: PrismElectronAPI;
  }
}

export {};
