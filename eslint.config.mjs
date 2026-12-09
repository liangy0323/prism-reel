/**
 * ESLint Flat Config — PrismReel
 */
import js from '@eslint/js';
import ts from 'typescript-eslint';
import pluginVue from 'eslint-plugin-vue';
import eslintConfigPrettier from 'eslint-config-prettier';
import globals from 'globals';

const vueAutoImports = [
  'EffectScope',
  'computed',
  'createApp',
  'customRef',
  'defineAsyncComponent',
  'defineComponent',
  'effectScope',
  'getCurrentInstance',
  'getCurrentScope',
  'h',
  'inject',
  'isProxy',
  'isReactive',
  'isReadonly',
  'isRef',
  'markRaw',
  'nextTick',
  'onActivated',
  'onBeforeMount',
  'onBeforeUnmount',
  'onBeforeUpdate',
  'onDeactivated',
  'onErrorCaptured',
  'onMounted',
  'onRenderTracked',
  'onRenderTriggered',
  'onScopeDispose',
  'onServerPrefetch',
  'onUnmounted',
  'onUpdated',
  'onWatcherCleanup',
  'provide',
  'reactive',
  'readonly',
  'ref',
  'render',
  'resolveComponent',
  'shallowReactive',
  'shallowReadonly',
  'shallowRef',
  'toRaw',
  'toRef',
  'toRefs',
  'toValue',
  'triggerRef',
  'unref',
  'useAttrs',
  'useCssModule',
  'useCssVars',
  'useId',
  'useModel',
  'useSlots',
  'useTemplateRef',
  'watch',
  'watchEffect',
  'watchPostEffect',
  'watchSyncEffect',
];

const vueRouterAutoImports = ['onBeforeRouteLeave', 'onBeforeRouteUpdate', 'useLink', 'useRoute', 'useRouter'];

const piniaAutoImports = [
  'acceptHMRUpdate',
  'createPinia',
  'defineStore',
  'getActivePinia',
  'mapActions',
  'mapGetters',
  'mapState',
  'mapStores',
  'mapWritableState',
  'setActivePinia',
  'setMapStoreSuffix',
  'storeToRefs',
];

const rendererAutoImportGlobals = Object.fromEntries(
  [...vueAutoImports, ...vueRouterAutoImports, ...piniaAutoImports].map((name) => [name, 'readonly'])
);

export default ts.config(
  {
    ignores: [
      '**/dist/**',
      '**/release/**',
      '**/.rstest/**',
      '**/node_modules/**',
      '**/pnpm-lock.yaml',
      '**/auto-imports.d.ts',
      '**/components.d.ts',
      'scripts/**',
    ],
  },

  js.configs.recommended,
  ...ts.configs.recommended,
  ...pluginVue.configs['flat/recommended'],
  eslintConfigPrettier,

  {
    languageOptions: {
      globals: {
        ...globals.browser,
        ...globals.node,
      },
    },
    rules: {
      'no-undef': 'off',
      'no-console': 'off',
      '@typescript-eslint/no-explicit-any': 'warn',
      '@typescript-eslint/no-unused-vars': [
        'warn',
        {
          argsIgnorePattern: '^_',
          varsIgnorePattern: '^_',
        },
      ],
      '@typescript-eslint/no-empty-function': 'off',
      '@typescript-eslint/ban-ts-comment': [
        'warn',
        {
          'ts-expect-error': 'allow-with-description',
          'ts-ignore': true,
          'ts-nocheck': true,
          'ts-check': false,
        },
      ],
    },
  },

  {
    files: ['**/*.vue'],
    languageOptions: {
      parserOptions: {
        parser: ts.parser,
        extraFileExtensions: ['.vue'],
      },
      globals: rendererAutoImportGlobals,
    },
    rules: {
      'vue/multi-word-component-names': 'off',
      'vue/require-default-prop': 'off',
      'vue/no-v-html': 'off',
      'vue/max-attributes-per-line': 'off',
      'vue/attributes-order': 'off',
    },
  },

  {
    files: ['apps/renderer/src/**/*.ts'],
    ignores: ['apps/renderer/src/engine/**'],
    languageOptions: {
      globals: rendererAutoImportGlobals,
    },
  },

  /**
   * 架构边界守卫 #1：渲染引擎层禁止依赖 Vue / Pinia / Router 及 Electron 主进程
   */
  {
    files: ['apps/renderer/src/engine/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            { name: 'vue', message: '渲染内核 engine/ 必须与 Vue 解耦，禁止引入 vue。' },
            { name: 'pinia', message: '渲染内核 engine/ 必须与 Pinia 解耦，禁止引入 pinia。' },
            { name: 'vue-router', message: '渲染内核 engine/ 必须与 vue-router 解耦。' },
            { name: 'electron', message: '渲染内核禁止直接依赖 electron。' },
          ],
          patterns: [
            {
              group: ['@prism-reel/main*'],
              message: '严禁跨应用直接 import 源码，请通过 @prism-reel/shared 契约通信。',
            },
          ],
        },
      ],
    },
  },

  /**
   * 架构边界守卫 #2：apps/renderer 禁止直接依赖 main 或 electron
   */
  {
    files: ['apps/renderer/**/*.{ts,vue}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [{ name: 'electron', message: 'Renderer 禁止直接引入 electron，请走 window.electronAPI。' }],
          patterns: [
            {
              group: ['@prism-reel/main*'],
              message: '严禁跨应用直接 import 源码，请通过 @prism-reel/shared 契约通信。',
            },
          ],
        },
      ],
    },
  },

  /**
   * 架构边界守卫 #3：apps/main 禁止直接依赖 renderer 源码
   */
  {
    files: ['apps/main/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['@prism-reel/renderer*'],
              message: 'Main 进程严禁直接 import renderer 源码，运行时按产物路径加载。',
            },
          ],
        },
      ],
    },
  },

  /**
   * 架构边界守卫 #4：Agent UtilityProcess 工作入口保持纯 Node 运行时，禁止引入 electron
   */
  {
    files: [
      'apps/main/src/agent/worker.ts',
      'apps/main/src/agent/modules/director-prompt.ts',
      'apps/main/src/agent/modules/llm-stream.ts',
      'apps/main/src/agent/mastra/**/*.ts',
    ],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [{ name: 'electron', message: 'Agent UtilityProcess 保持纯 Node 运行时，禁止引入 electron。' }],
          patterns: [
            {
              group: ['@prism-reel/renderer*'],
              message: '严禁跨应用直接 import 源码，请通过 @prism-reel/shared 契约通信。',
            },
          ],
        },
      ],
    },
  }
);
