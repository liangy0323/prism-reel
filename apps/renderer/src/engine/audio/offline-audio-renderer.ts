import type { AudioTrimRange, MusicAudioFxPreset } from '@prism-reel/shared';

import {
  AudioFxProcessorChain,
  computeAudioFxDspParameters,
  resolveAudioFxState,
  resolveExportedClipDurationSec,
} from './audio-fx-graph';
import { resolveEffectiveClipBounds } from './synthetic-audio';

/**
 * 离线导出立体声 WAV 默认采样率（与 FFmpeg AAC 44.1kHz 输出匹配）
 */
const OFFLINE_EXPORT_SAMPLE_RATE = 44_100;

/**
 * 离线渲染多声场音轨时的配置参数
 */
export interface OfflineAudioRenderOptions {
  /**
   * 已解码的原始音频缓冲
   */
  sourceBuffer: AudioBuffer;

  /**
   * 裁剪与首尾淡入淡出配置
   */
  trim: AudioTrimRange;

  /**
   * 是否启用一键 8D 环绕声场（旧版兼容字段，当 fxPreset 未指定时用于回退推导）
   */
  enable8D?: boolean;

  /**
   * 当前生效的多维空间/氛围声场预设
   */
  fxPreset?: MusicAudioFxPreset;

  /**
   * 声场效果强度（0~1）
   */
  fxIntensity?: number;

  /**
   * 播放倍速（仅 slowed-reverb 模式下小于 1）
   */
  playbackRate?: number;

  /**
   * 8D 左右环绕旋转频率（Hz）
   */
  panSpeedHz?: number;

  /**
   * 空间混响干湿比（0~1）
   */
  reverbMix?: number;

  /**
   * 目标输出采样率（默认 44100）
   */
  sampleRate?: number;
}

/**
 * 将双声道浮点 PCM 样本（[-1, 1]）编码为标准 16-bit Little-Endian 立体声 RIFF WAV 字节流
 *
 * 纯数学编码函数，零浏览器环境依赖，可供离线导出与单元测试直接调用。
 *
 * @param left 左声道浮点 PCM 数组
 * @param right 右声道浮点 PCM 数组
 * @param sampleRate 采样率（Hz）
 */
export const encodePcmChannelsToWav = (
  left: Float32Array,
  right: Float32Array,
  sampleRate = OFFLINE_EXPORT_SAMPLE_RATE
): Uint8Array => {
  const numChannels = 2;
  const bitsPerSample = 16;
  const blockAlign = (numChannels * bitsPerSample) / 8;
  const frameCount = Math.min(left.length, right.length);
  const dataSize = frameCount * blockAlign;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  const writeAscii = (offset: number, text: string): void => {
    for (let i = 0; i < text.length; i += 1) {
      view.setUint8(offset + i, text.charCodeAt(i));
    }
  };

  writeAscii(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeAscii(8, 'WAVE');
  writeAscii(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitsPerSample, true);
  writeAscii(36, 'data');
  view.setUint32(40, dataSize, true);

  let byteOffset = 44;
  for (let i = 0; i < frameCount; i += 1) {
    const lSample = Math.max(-1, Math.min(1, left[i] ?? 0));
    const rSample = Math.max(-1, Math.min(1, right[i] ?? 0));
    view.setInt16(byteOffset, lSample < 0 ? Math.round(lSample * 32768) : Math.round(lSample * 32767), true);
    view.setInt16(byteOffset + 2, rSample < 0 ? Math.round(rSample * 32768) : Math.round(rSample * 32767), true);
    byteOffset += 4;
  }

  return new Uint8Array(buffer);
};

/**
 * 将 `AudioBuffer` 转为标准立体声 16-bit PCM WAV 字节流（单声道自动镜像至双声道）
 */
export const encodeAudioBufferToWav = (audioBuffer: AudioBuffer): Uint8Array => {
  const left = audioBuffer.getChannelData(0);
  const right = audioBuffer.numberOfChannels > 1 ? audioBuffer.getChannelData(1) : left;
  return encodePcmChannelsToWav(left, right, audioBuffer.sampleRate);
};

/**
 * 使用 `OfflineAudioContext` 与实时同构 `AudioFxProcessorChain` 离线渲染多声场立体声 WAV
 *
 * 完整支持 7 态声场（含 Slowed + Reverb 降速时长重映射、Live 场馆、黑胶 Lo-Fi、隔壁房间闷响与超重低音），
 * 确保导出 MP4 与实时预览 100% 听感一致、歌词与鼓点零漂移。
 *
 * @param options 离线音频渲染配置
 */
export const renderOfflineMusicAudioWav = async (options: OfflineAudioRenderOptions): Promise<Uint8Array> => {
  const sampleRate = options.sampleRate ?? OFFLINE_EXPORT_SAMPLE_RATE;
  const fxState = resolveAudioFxState({
    preset: options.fxPreset,
    enable8D: options.enable8D,
    intensity: options.fxIntensity,
    playbackRate: options.playbackRate,
    panSpeedHz: options.panSpeedHz,
    reverbMix: options.reverbMix,
  });

  const bounds = resolveEffectiveClipBounds(options.sourceBuffer.duration, options.trim);
  const outputDurationSec = resolveExportedClipDurationSec(
    bounds.trimStartSec,
    bounds.trimEndSec,
    fxState.preset,
    fxState.playbackRate
  );
  const totalSamples = Math.max(1, Math.ceil(outputDurationSec * sampleRate));

  const offlineCtx = new OfflineAudioContext(2, totalSamples, sampleRate);
  const source = offlineCtx.createBufferSource();
  source.buffer = options.sourceBuffer;
  source.playbackRate.setValueAtTime(fxState.playbackRate, 0);

  const fadeGain = offlineCtx.createGain();
  const maxFade = outputDurationSec * 0.35;
  const fadeIn = Math.min(maxFade, Math.max(0, options.trim.fadeInSec));
  const fadeOut = Math.min(maxFade, Math.max(0, options.trim.fadeOutSec));

  if (fadeIn > 0.05) {
    fadeGain.gain.setValueAtTime(0.001, 0);
    fadeGain.gain.linearRampToValueAtTime(1, fadeIn);
  } else {
    fadeGain.gain.setValueAtTime(1, 0);
  }

  if (fadeOut > 0.05 && outputDurationSec > fadeOut) {
    const fadeOutStart = Math.max(fadeIn, outputDurationSec - fadeOut);
    fadeGain.gain.setValueAtTime(1, fadeOutStart);
    fadeGain.gain.linearRampToValueAtTime(0.001, outputDurationSec);
  }

  const fxChain = new AudioFxProcessorChain(offlineCtx);
  const dspParams = computeAudioFxDspParameters(fxState);
  fxChain.applyState(fxState, false);

  if (dspParams.spatialPanDepth > 0.001) {
    const stepSec = 1 / 30;
    const initialPan = Math.sin(bounds.trimStartSec * Math.PI * 2 * fxState.panSpeedHz) * dspParams.spatialPanDepth;
    fxChain.pannerNode.pan.setValueAtTime(initialPan, 0);
    for (let t = stepSec; t <= outputDurationSec; t += stepSec) {
      const songTime = bounds.trimStartSec + t * fxState.playbackRate;
      const panVal = Math.sin(songTime * Math.PI * 2 * fxState.panSpeedHz) * dspParams.spatialPanDepth;
      fxChain.pannerNode.pan.linearRampToValueAtTime(panVal, Math.min(outputDurationSec, t));
    }
  }

  if (dspParams.vinylNoiseGain > 0.001) {
    fxChain.ensureVinylNoiseRunning(0);
  }

  source.connect(fadeGain);
  fadeGain.connect(fxChain.inputNode);
  fxChain.outputNode.connect(offlineCtx.destination);

  // 注意：W3C Web Audio 规范中 AudioBufferSourceNode.start 的 duration 按上下文墙钟秒数计，
  // 传 outputDurationSec（= sourceSpanSec / playbackRate）可确保 Slowed 模式完整播完裁剪区间，绝不提前截断。
  source.start(0, bounds.trimStartSec, outputDurationSec);

  const rendered = await offlineCtx.startRendering();
  fxChain.dispose();
  return encodeAudioBufferToWav(rendered);
};
