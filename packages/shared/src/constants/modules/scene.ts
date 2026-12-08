import type { SceneSpec, ThemePalette } from '../../types/modules/scene';

/**
 * 舞台默认极光配色色板
 */
export const DEFAULT_SCENE_PALETTE: ThemePalette = {
  c1: '#7c5cff',
  c2: '#00d4ff',
  c3: '#ff4d94',
  bg: '#070711',
  accent: '#a78bfa',
};

/**
 * 新建工程或初始化舞台时的默认场景配置
 */
export const DEFAULT_SCENE_SPEC: SceneSpec = {
  id: 'default-scene',
  title: 'PrismReel Studio',
  subtitle: 'Rsbuild + Vue 3 + Electron · Skeleton Ready',
  aspectRatio: '16:9',
  fps: 60,
  durationSec: 10,
  shaderId: 'aurora',
  palette: DEFAULT_SCENE_PALETTE,
};
