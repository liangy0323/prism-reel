import { defineConfig } from 'tsdown';

export default defineConfig({
  entry: ['src/index.ts'],
  format: ['esm'],
  platform: 'node',
  target: 'node24',
  outDir: 'dist',
  clean: true,
  deps: {
    alwaysBundle: ['@prism-reel/shared', 'zod'],
    onlyBundle: false,
  },
});
