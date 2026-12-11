import { getAudioFxPresetMeta } from '../../../utils/format-helpers';
import { DEFAULT_AUDIO_TRIM_RANGE, DEFAULT_AUDIO_FX_INTENSITY, DEFAULT_SLOWED_PLAYBACK_RATE } from '@prism-reel/shared';
import type {
  AudioTrimRange,
  MusicAudioFxPreset,
  MusicCoverAnchor,
  MusicCoverStyle,
  MusicVisualAudioMeta,
  MusicVisualScene,
} from '@prism-reel/shared';
import {
  findLoudestClipWindow,
  resolveAnchorCoordinates,
  resolveCoverAsset,
  resolveEffectivePlaybackRate,
  resolveStoryboardConfig,
} from '@/engine';

/**
 * 归约预设、强度和慢放比例。手动面板和导演使用相同的默认强度与有效倍速。
 */
export const applyStudioAudioFx = (
  audio: MusicVisualAudioMeta,
  patch: { preset?: MusicAudioFxPreset; intensity?: number; playbackRate?: number }
): MusicVisualAudioMeta => {
  const previousPreset = audio.fxPreset ?? (audio.enable8D ? '8d-orbit' : 'off');
  const preset = patch.preset ?? previousPreset;
  let intensity = patch.intensity ?? audio.fxIntensity ?? DEFAULT_AUDIO_FX_INTENSITY;
  if (patch.intensity === undefined && preset !== previousPreset && preset !== 'off' && intensity <= 0.05) {
    intensity = getAudioFxPresetMeta(preset).defaultIntensity;
  }
  return {
    ...audio,
    enable8D: preset === '8d-orbit',
    fxPreset: preset,
    fxIntensity: Math.min(1, Math.max(0, intensity)),
    playbackRate: resolveEffectivePlaybackRate(
      preset,
      patch.playbackRate ?? (previousPreset === 'slowed-reverb' ? audio.playbackRate : DEFAULT_SLOWED_PLAYBACK_RATE)
    ),
  };
};

/**
 * 根据工作台波形定位最响的片段。首尾淡化与绘制、播放和导出使用同一种裁剪对象。
 */
export const buildStudioTrim = (
  peaks: ArrayLike<number>,
  durationSec: number,
  range: Pick<AudioTrimRange, 'startSec' | 'endSec'> | number | null,
  enableFade: boolean
): AudioTrimRange => ({
  ...(typeof range === 'number'
    ? findLoudestClipWindow(peaks, durationSec, range)
    : (range ?? { startSec: 0, endSec: 0 })),
  fadeInSec: enableFade ? DEFAULT_AUDIO_TRIM_RANGE.fadeInSec : 0,
  fadeOutSec: enableFade ? DEFAULT_AUDIO_TRIM_RANGE.fadeOutSec : 0,
});

/**
 * 更新封面外观并按照画幅和安全区放置。仅改变显式请求的属性。
 */
export const applyStudioCoverSettings = (
  scene: MusicVisualScene,
  patch: {
    enabled?: boolean;
    style?: MusicCoverStyle;
    anchor?: MusicCoverAnchor;
    scale?: number;
    applyPalette?: boolean;
  }
): MusicVisualScene => {
  const cover = resolveCoverAsset(scene.cover);
  const style = patch.style ?? cover.style;
  const anchor = patch.anchor ?? cover.placement.anchor;
  const placement = {
    ...cover.placement,
    ...(patch.anchor || (patch.style && patch.style !== cover.style)
      ? resolveAnchorCoordinates(anchor, scene.aspectRatio, scene.safeAreaPreset, style)
      : {}),
    ...(patch.anchor ? { anchor, reason: '已按选定的画幅锚点定位' } : {}),
    ...(patch.scale !== undefined ? { scale: Math.min(1.35, Math.max(0.65, patch.scale)) } : {}),
  };
  return {
    ...scene,
    ...(patch.applyPalette && cover.extractedPalette ? { palette: { ...cover.extractedPalette } } : {}),
    cover: {
      ...cover,
      enabled: patch.enabled ?? cover.enabled,
      style,
      placementMode: patch.anchor ? 'manual' : cover.placementMode,
      placement,
    },
  };
};

/**
 * 暂停整曲分镜并保留段落数据，供手动关闭和历史版本恢复共同使用。
 */
export const pauseStudioStoryboard = (scene: MusicVisualScene): MusicVisualScene => {
  if (!scene.storyboard?.enabled) return scene;
  return { ...scene, storyboard: { ...resolveStoryboardConfig(scene.storyboard), enabled: false } };
};
