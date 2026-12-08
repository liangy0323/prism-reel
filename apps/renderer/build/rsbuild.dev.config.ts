import { defineConfig, mergeRsbuildConfig, type RsbuildConfig } from '@rsbuild/core';

import { getBaseConfig } from './rsbuild.base.config';

export default defineConfig(() => {
  const port = Number(process.env.RENDERER_DEV_PORT ?? '3166');
  if (!Number.isInteger(port) || port < 1 || port > 65_535) {
    throw new Error('RENDERER_DEV_PORT must be an integer between 1 and 65535');
  }

  const devConfig: RsbuildConfig = {
    server: {
      port,
      strictPort: true,
      compress: false,
      open: false,
    },
    dev: {
      hmr: true,
      progressBar: true,
      lazyCompilation: false,
    },
  };

  return mergeRsbuildConfig(getBaseConfig('development'), devConfig);
});
