import { pluginSass } from '@rsbuild/plugin-sass';
import { pluginVue } from '@rsbuild/plugin-vue';
import { resolve } from 'path';
import AutoImport from 'unplugin-auto-import/rspack';
import Components from 'unplugin-vue-components/rspack';

import type { RsbuildConfig } from '@rsbuild/core';

export type RendererEnvMode = 'development' | 'test' | 'production';

export const getBaseConfig = (mode: RendererEnvMode): RsbuildConfig => {
  const isDev = mode === 'development';
  // Electron 打包后通过 file:// 加载本地资源，生产态必须使用相对路径 './'
  const assetPrefix = isDev ? '/' : './';
  // 标题栏直接使用品牌原稿，页签使用 public 中的多尺寸图标。
  const brandDirectory = resolve(process.cwd(), '../../assets/brand');

  return {
    source: {
      entry: {
        index: resolve(process.cwd(), './src/index.ts'),
      },
      define: {
        'import.meta.env.APP_ENV': JSON.stringify(mode),
      },
    },
    output: {
      assetPrefix,
      distPath: {
        root: resolve(process.cwd(), './dist'),
        css: 'css',
        cssAsync: 'css',
        js: 'js',
        jsAsync: 'js',
        font: 'font',
        image: 'images',
      },
      filenameHash: !isDev,
      filename: {
        css: isDev ? '[name].css' : '[name]-[contenthash:8].css',
        js: isDev ? '[name].js' : '[name]-[contenthash:8].js',
        image: '[hash][ext][query]',
        font: '[name][ext]',
      },
    },
    resolve: {
      extensions: ['.vue', '.ts', '.js', '.mjs'],
      alias: {
        '@': resolve(process.cwd(), './src'),
        '@brand': brandDirectory,
      },
    },
    plugins: [pluginVue(), pluginSass()],
    tools: {
      rspack: {
        plugins: [
          AutoImport({
            imports: ['vue', 'pinia'],
            dts: resolve(process.cwd(), './auto-imports.d.ts'),
          }),
          Components({
            dirs: [resolve(process.cwd(), './src/components/base')],
            dts: resolve(process.cwd(), './components.d.ts'),
          }),
        ],
      },
    },
    html: {
      template: resolve(process.cwd(), './index.html'),
      title: 'PrismReel Studio',
      favicon: resolve(process.cwd(), './public/favicon.ico'),
    },
  };
};
