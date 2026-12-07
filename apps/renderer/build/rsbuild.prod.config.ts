import { defineConfig, mergeRsbuildConfig, type RsbuildConfig } from '@rsbuild/core';

import { getBaseConfig, type RendererEnvMode } from './rsbuild.base.config';

export default defineConfig(({ envMode }) => {
  const mode: RendererEnvMode = envMode === 'test' ? 'test' : 'production';

  const prodConfig: RsbuildConfig = {
    splitChunks: {
      preset: 'none',
      chunks: 'all',
    },
    tools: {
      cssExtract: {
        loaderOptions: {
          publicPath: '../',
        },
        pluginOptions: {
          ignoreOrder: true,
        },
      },
    },
    output: {
      polyfill: 'off',
    },
  };

  return mergeRsbuildConfig(getBaseConfig(mode), prodConfig);
});
