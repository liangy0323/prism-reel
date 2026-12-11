import type { Custom3DSceneSpec, MusicVisualScene } from '@prism-reel/shared';

import type { CoverImageSource } from '@/types';

import { evaluateStoryboardAtTime } from '../storyboard/storyboard-engine';
import { getLoadedThreeModule } from '../three/three-loader';
import { WebGLShaderRenderer } from './shader-renderer';

/**
 * 离屏缩略图默认截帧时间（不同场景挑最佳视觉构图相位）
 */
const DEFAULT_SCENE_CAPTURE_TIME: Record<string, number> = {
  'prism-aurora': 7.4,
  'custom-3d': 1.2,
  'neon-stage': 7.4,
  'velvet-bokeh': 7.4,
  'molten-obsidian': 7.4,
  'golden-dusk': 7.4,
  'cosmic-nebula': 7.4,
  'ink-landscape': 7.4,
  'neon-rain-street': 7.4,
  'ocean-glow': 7.4,
  'rain-glass': 11.4,
  'vinyl-orbit': 6.2,
  'sonic-terrain': 7.8,
  'spectrum-matrix': 6.8,
};

const MAX_THUMBNAIL_CACHE_ENTRIES = 48;

let offscreenRenderer: WebGLShaderRenderer | null = null;
const thumbnailCache = new Map<string, string>();
const threeSignature = new WeakMap<Custom3DSceneSpec, string>();

/**
 * 获取或懒创建单例离屏 WebGL2 缩略图渲染器，避免每张卡片独立占用 WebGL 上下文
 */
const getOffscreenRenderer = (): WebGLShaderRenderer | null => {
  if (typeof document === 'undefined') {
    return null;
  }

  if (!offscreenRenderer) {
    const canvas = document.createElement('canvas');
    offscreenRenderer = new WebGLShaderRenderer(canvas, true);
  }

  return offscreenRenderer.isSupported ? offscreenRenderer : null;
};

/**
 * 为自定义源码和场景数据生成轻量哈希，避免不同模型命中同一缩略图。
 */
const hashShaderSource = (source: string): string => {
  let hash = 2166136261;
  for (let i = 0; i < source.length; i += 1) {
    hash ^= source.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `${source.length}-${(hash >>> 0).toString(36)}`;
};

/**
 * 构造场景缩略图缓存键，色板或着色器变更后自动失效重绘
 */
const buildCacheKey = (scene: MusicVisualScene, width: number, height: number, hasBgImage: boolean): string => {
  const { palette } = scene;
  const customSig =
    scene.shaderId === 'custom' && scene.customFragmentShader ? hashShaderSource(scene.customFragmentShader) : '0';
  const spec = scene.shaderId === 'custom-3d' ? scene.custom3dScene : undefined;
  let threeKey = spec ? threeSignature.get(spec) : undefined;
  if (spec && !threeKey) {
    threeKey = hashShaderSource(JSON.stringify(spec));
    threeSignature.set(spec, threeKey);
  }
  const cameraKey = scene.camera3dPatch ? hashShaderSource(JSON.stringify(scene.camera3dPatch)) : '0';
  const bgSig =
    scene.shaderId === 'image-backdrop' && scene.backgroundImage && hasBgImage
      ? `${scene.backgroundImage.assetId}:${scene.backgroundImage.fitMode}:${scene.backgroundImage.focalX.toFixed(2)}:${scene.backgroundImage.focalY.toFixed(2)}:${scene.backgroundImage.zoom.toFixed(2)}:${scene.backgroundImage.dim.toFixed(2)}:${scene.backgroundImage.blur.toFixed(2)}`
      : '0';
  const postFxSig = scene.postFx
    ? `${scene.postFx.preset}:${scene.postFx.bloom.toFixed(1)}:${scene.postFx.grain.toFixed(1)}`
    : 'cinema';
  return `${scene.shaderId}:${customSig}:${threeKey ?? '0'}:${cameraKey}:${bgSig}:${postFxSig}:${palette.bg}:${palette.c1}:${palette.c2}:${scene.intensity.toFixed(2)}:${width}x${height}`;
};

/**
 * 为指定音乐视效场景生成真实 WebGL2 离屏截帧 Data URL，并按场景特征做内存缓存
 *
 * @param scene 音乐视效场景配置
 * @param width 截帧像素宽度，默认 640px 保证高清屏锐利清晰
 * @param height 截帧像素高度，默认 360px（16:9 电影画廊比例）
 * @param backgroundImage 可选已解码的本地背景图片位图源（图片背景场景截帧时传入）
 */
export const renderSceneThumbnail = (
  scene: MusicVisualScene,
  width = 640,
  height = 360,
  backgroundImage?: CoverImageSource | null
): string => {
  const frameScene =
    scene.storyboard?.enabled && scene.storyboard.mode === 'song-custom-3d'
      ? evaluateStoryboardAtTime(scene, scene.storyboard.sections[0]?.startSec ?? 0).activeScene
      : scene;
  if (frameScene.shaderId === 'custom-3d' && !getLoadedThreeModule()) return '';
  const hasBgImage = Boolean(backgroundImage);
  const key = buildCacheKey(frameScene, width, height, hasBgImage);
  const cached = thumbnailCache.get(key);
  if (cached) {
    return cached;
  }

  const renderer = getOffscreenRenderer();
  if (!renderer) {
    return '';
  }

  const timeSec = DEFAULT_SCENE_CAPTURE_TIME[frameScene.shaderId] ?? 7.4;
  const dataUrl = renderer.captureThumbnail(frameScene, width, height, timeSec, backgroundImage ?? null);
  if (!dataUrl) {
    return '';
  }

  if (thumbnailCache.size >= MAX_THUMBNAIL_CACHE_ENTRIES) {
    const oldestKey = thumbnailCache.keys().next().value;
    if (oldestKey) {
      thumbnailCache.delete(oldestKey);
    }
  }
  thumbnailCache.set(key, dataUrl);
  return dataUrl;
};

/**
 * 释放离屏缩略图渲染器与缓存（供应用销毁或测试清理使用）
 */
export const disposeThumbnailRenderer = (): void => {
  offscreenRenderer?.dispose();
  offscreenRenderer = null;
  thumbnailCache.clear();
};
