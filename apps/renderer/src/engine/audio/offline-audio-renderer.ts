import type { AudioTrimRange } from '@prism-reel/shared';

import { resolveEffectiveClipBounds } from './synthetic-audio';
import { buildProceduralHallImpulse } from './web-audio-player';

/**
 * 离线导出立体声 WAV 默认采样率（与 FFmpeg AAC 44.1kHz 输出匹配）
 */
const OFFLINE_EXPORT_SAMPLE_RATE = 44_100;

/**
 * 离线渲染 8D 音频轨时的配置参数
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
   * 是否启用一键 8D 环绕声场与空间混响
   */
  enable8D: boolean;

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
  view.setUint16(20, 1, true); // PCM 格式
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
 * 使用 `OfflineAudioContext` 离线渲染与预览 100% 相位一致的裁剪、首尾淡入淡出及 8D 环绕混响立体声 WAV
 *
 * 与 `WebAudioMusicPlayer` 共用同一套厅堂脉冲响应算法与 `sin(2π·f·t) * 0.86` 声像曲线，
 * 确保导出 MP4 中的左右耳机环绕与 WebGL2 画面光向精准锁相。
 *
 * @param options 离线音频渲染配置
 */
export const renderOfflineMusicAudioWav = async (options: OfflineAudioRenderOptions): Promise<Uint8Array> => {
  const sampleRate = options.sampleRate ?? OFFLINE_EXPORT_SAMPLE_RATE;
  const bounds = resolveEffectiveClipBounds(options.sourceBuffer.duration, options.trim);
  const clipDurationSec = Math.max(0.5, bounds.trimEndSec - bounds.trimStartSec);
  const totalSamples = Math.max(1, Math.ceil(clipDurationSec * sampleRate));

  const offlineCtx = new OfflineAudioContext(2, totalSamples, sampleRate);
  const source = offlineCtx.createBufferSource();
  source.buffer = options.sourceBuffer;

  const fadeGain = offlineCtx.createGain();
  const maxFade = clipDurationSec * 0.35;
  const fadeIn = Math.min(maxFade, Math.max(0, options.trim.fadeInSec));
  const fadeOut = Math.min(maxFade, Math.max(0, options.trim.fadeOutSec));

  if (fadeIn > 0.05) {
    fadeGain.gain.setValueAtTime(0.001, 0);
    fadeGain.gain.linearRampToValueAtTime(1, fadeIn);
  } else {
    fadeGain.gain.setValueAtTime(1, 0);
  }

  if (fadeOut > 0.05 && clipDurationSec > fadeOut) {
    const fadeOutStart = Math.max(fadeIn, clipDurationSec - fadeOut);
    fadeGain.gain.setValueAtTime(1, fadeOutStart);
    fadeGain.gain.linearRampToValueAtTime(0.001, clipDurationSec);
  }

  const reverbMix = Math.min(1, Math.max(0, options.reverbMix ?? 0.28));
  const wet = options.enable8D ? reverbMix * 0.42 : 0;
  const dry = options.enable8D ? 1 - wet * 0.35 : 1;

  const dryGain = offlineCtx.createGain();
  dryGain.gain.value = dry;
  const wetGain = offlineCtx.createGain();
  wetGain.gain.value = wet;

  const panner = offlineCtx.createStereoPanner();
  if (options.enable8D) {
    const panSpeedHz = options.panSpeedHz && options.panSpeedHz > 0 ? options.panSpeedHz : 0.16;
    const stepSec = 1 / 30;
    const initialPan = Math.sin(bounds.trimStartSec * Math.PI * 2 * panSpeedHz) * 0.86;
    panner.pan.setValueAtTime(initialPan, 0);
    for (let t = stepSec; t <= clipDurationSec; t += stepSec) {
      const trackTime = bounds.trimStartSec + t;
      const panVal = Math.sin(trackTime * Math.PI * 2 * panSpeedHz) * 0.86;
      panner.pan.linearRampToValueAtTime(panVal, Math.min(clipDurationSec, t));
    }
  } else {
    panner.pan.setValueAtTime(0, 0);
  }

  source.connect(fadeGain);
  fadeGain.connect(dryGain);
  dryGain.connect(panner);

  if (options.enable8D && wet > 0.001) {
    const convolver = offlineCtx.createConvolver();
    convolver.buffer = buildProceduralHallImpulse(offlineCtx);
    fadeGain.connect(convolver);
    convolver.connect(wetGain);
    wetGain.connect(panner);
  }

  panner.connect(offlineCtx.destination);
  source.start(0, bounds.trimStartSec, clipDurationSec);

  const rendered = await offlineCtx.startRendering();
  return encodeAudioBufferToWav(rendered);
};
