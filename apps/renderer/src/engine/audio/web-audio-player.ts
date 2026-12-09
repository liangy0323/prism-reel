import type { AudioTrimRange } from '@prism-reel/shared';

import type { EngineAudioFrame } from '../types';
import { analyzeAudioBufferInWorker } from './audio-analyzer-client';
import {
  AUDIO_ANALYSIS_FPS,
  AUDIO_SPECTRUM_BANDS,
  DEFAULT_WAVEFORM_BAR_COUNT,
  sampleAnalyzedAudioFrame,
} from './pcm-analyzer';
import type { AnalyzedAudioTrack } from './pcm-analyzer';
import { resolveEffectiveClipBounds } from './synthetic-audio';

/**
 * 生成确定性立体声厅堂脉冲响应（IR），供实时预览与 OfflineAudioContext 离线导出共享一致的 8D 混响空间
 */
export const buildProceduralHallImpulse = (ctx: BaseAudioContext, durationSec = 1.35): AudioBuffer => {
  const sampleRate = ctx.sampleRate;
  const length = Math.max(1, Math.floor(sampleRate * durationSec));
  const impulse = ctx.createBuffer(2, length, sampleRate);

  let seedL = 1337;
  let seedR = 7331;
  const nextRand = (channel: 0 | 1): number => {
    if (channel === 0) {
      seedL = (seedL * 16807) % 2147483647;
      return (seedL / 2147483647) * 2 - 1;
    }
    seedR = (seedR * 16807) % 2147483647;
    return (seedR / 2147483647) * 2 - 1;
  };

  const left = impulse.getChannelData(0);
  const right = impulse.getChannelData(1);
  for (let i = 0; i < length; i += 1) {
    const t = i / length;
    const decay = Math.pow(1 - t, 2.75);
    const earlyGate = i < sampleRate * 0.014 ? i / (sampleRate * 0.014) : 1;
    left[i] = nextRand(0) * decay * earlyGate * 0.55;
    right[i] = nextRand(1) * decay * earlyGate * 0.55;
  }

  return impulse;
};

/**
 * 当极少数非标编码音频触发 `decodeAudioData` 失败并降级为 HTMLAudioElement 播放时，
 * 构造一份平滑兜底波形与基础特征轨道，保证裁剪弹层与静止态画布仍可正常交互。
 */
const buildFallbackAnalyzedTrack = (durationSec: number): AnalyzedAudioTrack => {
  const safeDuration = Math.max(1, Number.isFinite(durationSec) ? durationSec : 180);
  const waveformPeaks = new Float32Array(DEFAULT_WAVEFORM_BAR_COUNT);
  for (let i = 0; i < DEFAULT_WAVEFORM_BAR_COUNT; i += 1) {
    const u = i / (DEFAULT_WAVEFORM_BAR_COUNT - 1);
    const intro = Math.min(1, u * 10);
    const outro = Math.min(1, (1 - u) * 10);
    const chorus = Math.exp(-Math.pow((u - 0.58) / 0.22, 2)) * 0.52;
    const texture = 0.22 + Math.abs(Math.sin(i * 1.13) * Math.cos(i * 0.47)) * 0.26;
    waveformPeaks[i] = Math.min(1, Math.max(0.08, (texture + chorus) * intro * outro));
  }

  const frameCount = Math.max(1, Math.ceil(safeDuration * AUDIO_ANALYSIS_FPS));
  const bassTrack = new Float32Array(frameCount).fill(0.28);
  const midTrack = new Float32Array(frameCount).fill(0.24);
  const highTrack = new Float32Array(frameCount).fill(0.2);
  const beatTrack = new Float32Array(frameCount).fill(0.18);
  const spectrumTrack = new Uint8Array(frameCount * AUDIO_SPECTRUM_BANDS).fill(64);

  return {
    durationSec: safeDuration,
    bpm: 120,
    waveformPeaks,
    framesPerSec: AUDIO_ANALYSIS_FPS,
    frameCount,
    bassTrack,
    midTrack,
    highTrack,
    beatTrack,
    spectrumTrack,
  };
};

/**
 * 纯 TS Web Audio 实时播放器 + 8D 环绕空间声场图谱
 *
 * 复用一次解码得到的 `AudioBuffer` 同时完成：
 * 1. Web Worker 离线 PCM/FFT/节拍/波形分析；
 * 2. 裁剪区间精确循环（`[trimStartSec, trimEndSec]`）与首尾平滑淡入淡出（`fadeInSec / fadeOutSec`）；
 * 3. 一键 8D 环绕（`StereoPannerNode` 平滑左右环绕 + `ConvolverNode` 立体声空间混响）；
 * 4. 当特殊音频容器触发 `decodeAudioData` 失败时，自动降级为 `HTMLAudioElement` 接入同一套 8D 声场图谱，绝不静默失声。
 */
export class WebAudioMusicPlayer {
  private audioCtx: AudioContext | null = null;
  private audioBuffer: AudioBuffer | null = null;
  private analyzedTrack: AnalyzedAudioTrack | null = null;

  private sourceNode: AudioBufferSourceNode | null = null;
  private fallbackMediaEl: HTMLAudioElement | null = null;
  private fallbackMediaSource: MediaElementAudioSourceNode | null = null;
  private fallbackBlobUrl: string | null = null;

  private fadeGain: GainNode | null = null;
  private dryGain: GainNode | null = null;
  private wetGain: GainNode | null = null;
  private masterGain: GainNode | null = null;
  private convolver: ConvolverNode | null = null;
  private panner: StereoPannerNode | null = null;
  private analyser: AnalyserNode | null = null;
  private liveFreqBins: Uint8Array<ArrayBuffer> | null = null;

  private trim: AudioTrimRange = { startSec: 0, endSec: 0, fadeInSec: 2, fadeOutSec: 2 };
  private enable8D = true;
  private panSpeedHz = 0.16;
  private reverbMix = 0.28;
  private volume = 1;
  private isMutedState = false;

  private isPlayingState = false;
  private pausedOffsetSec = 0;
  private startedContextAt = 0;
  private startedOffsetSec = 0;
  private loadGeneration = 0;
  private isDisposed = false;

  /**
   * 返回当前是否已成功加载真实音频（支持 PCM 解码态或 HTMLAudioElement 降级态）
   */
  public get hasLoadedTrack(): boolean {
    return this.analyzedTrack !== null && (this.audioBuffer !== null || this.fallbackMediaEl !== null);
  }

  /**
   * 返回当前是否正在播放真实音频
   */
  public get isPlaying(): boolean {
    return this.isPlayingState;
  }

  /**
   * 返回当前是否处于静音态
   */
  public get isMuted(): boolean {
    return this.isMutedState;
  }

  /**
   * 返回最近一次离线分析得到的完整音轨特征对象
   */
  public get track(): AnalyzedAudioTrack | null {
    return this.analyzedTrack;
  }

  /**
   * 返回已解码的原始 AudioBuffer（供离线导出渲染与预览 100% 一致的 8D 与裁剪淡入淡出音轨）
   */
  public get decodedBuffer(): AudioBuffer | null {
    return this.audioBuffer;
  }

  /**
   * 解码音频字节流并在独立 Web Worker 中提取真实波形、FFT 与鼓点时间轴；
   * 若 `decodeAudioData` 无法解码特殊封装格式，自动降级为 `HTMLAudioElement` 接入 8D 图谱兜底出声。
   *
   * @param rawBytes 原始音频文件二进制字节
   * @param mimeType 可选 MIME 类型（用于降级构造 Blob 播放源）
   */
  public async loadAudioBytes(rawBytes: ArrayBuffer, mimeType = ''): Promise<AnalyzedAudioTrack> {
    const generation = ++this.loadGeneration;
    this.stopSourceNode();
    this.releaseFallbackMedia();
    this.isPlayingState = false;

    const ctx = this.ensureAudioGraph();

    try {
      const decoded = await ctx.decodeAudioData(rawBytes.slice(0));
      const analyzed = await analyzeAudioBufferInWorker(decoded);

      if (generation !== this.loadGeneration || this.isDisposed) {
        return analyzed;
      }

      this.audioBuffer = decoded;
      this.analyzedTrack = analyzed;
      const bounds = resolveEffectiveClipBounds(analyzed.durationSec, this.trim);
      this.pausedOffsetSec = bounds.trimStartSec;
      return analyzed;
    } catch {
      // 主解码器拒绝特殊 MP3/M4A 封装时，降级至 Chromium 原生媒体解码器接入同一 8D 音频图谱。
      if (generation !== this.loadGeneration || this.isDisposed) {
        throw new Error('音频加载已被新任务取代。');
      }
      const fallbackTrack = await this.loadViaMediaElementFallback(rawBytes, mimeType, generation);
      return fallbackTrack;
    }
  }

  /**
   * 清空当前已载入的真实音频与分析缓存
   */
  public clearTrack(): void {
    this.loadGeneration += 1;
    this.stopSourceNode();
    this.releaseFallbackMedia();
    this.isPlayingState = false;
    this.audioBuffer = null;
    this.analyzedTrack = null;
    this.pausedOffsetSec = 0;
  }

  /**
   * 设置静音开关（平滑过渡，零爆音）
   *
   * @param muted 是否静音
   */
  public setMuted(muted: boolean): void {
    this.isMutedState = muted;
    this.applyMasterGain();
  }

  /**
   * 设置预览主音量（0~1）
   *
   * @param nextVolume 线性音量值（0~1）
   */
  public setVolume(nextVolume: number): void {
    this.volume = Math.min(1, Math.max(0, Number.isFinite(nextVolume) ? nextVolume : 1));
    this.applyMasterGain();
  }

  /**
   * 更新裁剪区间与首尾淡入淡出配置；若正在播放则无缝重对齐循环边界
   *
   * @param nextTrim 最新音频裁剪配置
   */
  public setTrimRange(nextTrim: AudioTrimRange): void {
    this.trim = { ...nextTrim };
    if (!this.analyzedTrack) {
      return;
    }

    const bounds = resolveEffectiveClipBounds(this.analyzedTrack.durationSec, this.trim);
    const current = this.getCurrentTime();
    const clamped = current < bounds.trimStartSec || current >= bounds.trimEndSec ? bounds.trimStartSec : current;

    if (this.isPlayingState) {
      if (this.fallbackMediaEl) {
        this.fallbackMediaEl.currentTime = clamped;
      } else {
        this.startBufferFrom(clamped);
      }
    } else {
      this.pausedOffsetSec = clamped;
      if (this.fallbackMediaEl) {
        this.fallbackMediaEl.currentTime = clamped;
      }
    }
  }

  /**
   * 实时更新 8D 环绕开关、旋转频率与空间混响干湿比（无缝平滑过渡，零爆音）
   *
   * @param enable8D 是否启用 8D 环绕
   * @param panSpeedHz 环绕旋转频率（Hz）
   * @param reverbMix 空间混响干湿比（0~1）
   */
  public setSpatial8D(enable8D: boolean, panSpeedHz = 0.16, reverbMix = 0.28): void {
    this.enable8D = enable8D;
    this.panSpeedHz = panSpeedHz > 0 ? panSpeedHz : 0.16;
    this.reverbMix = Math.min(1, Math.max(0, reverbMix));

    const ctx = this.audioCtx;
    if (!ctx || !this.dryGain || !this.wetGain || !this.panner) {
      return;
    }
    const now = ctx.currentTime;
    const wet = this.enable8D ? this.reverbMix * 0.42 : 0;
    const dry = this.enable8D ? 1 - wet * 0.35 : 1;
    this.dryGain.gain.cancelScheduledValues(now);
    this.wetGain.gain.cancelScheduledValues(now);
    this.dryGain.gain.setTargetAtTime(dry, now, 0.03);
    this.wetGain.gain.setTargetAtTime(wet, now, 0.03);
    if (!this.enable8D) {
      this.panner.pan.cancelScheduledValues(now);
      this.panner.pan.setTargetAtTime(0, now, 0.03);
    }
  }

  /**
   * 启动或恢复真实音频循环播放，并在返回前确认 `AudioContext` 处于 running 态
   *
   * @param fromSec 可选指定起播时刻（秒）
   */
  public async play(fromSec?: number): Promise<boolean> {
    if (!this.hasLoadedTrack || !this.analyzedTrack || this.isDisposed) {
      return false;
    }

    const ctx = this.ensureAudioGraph();
    if (ctx.state !== 'running') {
      try {
        await ctx.resume();
      } catch {
        return false;
      }
    }

    const bounds = resolveEffectiveClipBounds(this.analyzedTrack.durationSec, this.trim);
    const requested = fromSec !== undefined ? fromSec : this.pausedOffsetSec;
    const startSec =
      requested < bounds.trimStartSec || requested >= bounds.trimEndSec - 0.05 ? bounds.trimStartSec : requested;

    // 起播前复位淡入淡出增益，防止上次在边缘暂停导致增益停留在极小值。
    if (this.fadeGain) {
      const now = ctx.currentTime;
      const fromStart = Math.max(0, startSec - bounds.trimStartSec);
      const initialFade = this.trim.fadeInSec > 0.05 && fromStart < 0.05 ? 0.15 : 1;
      this.fadeGain.gain.cancelScheduledValues(now);
      this.fadeGain.gain.setValueAtTime(initialFade, now);
    }
    this.applyMasterGain();

    if (this.fallbackMediaEl) {
      this.fallbackMediaEl.currentTime = startSec;
      try {
        await this.fallbackMediaEl.play();
        this.isPlayingState = true;
        return true;
      } catch {
        this.isPlayingState = false;
        return false;
      }
    }

    this.startBufferFrom(startSec);
    this.isPlayingState = true;
    return true;
  }

  /**
   * 暂停真实音频播放并记录精确停顿时刻
   */
  public pause(): void {
    if (!this.isPlayingState) {
      return;
    }
    this.pausedOffsetSec = this.getCurrentTime();
    if (this.fallbackMediaEl) {
      this.fallbackMediaEl.pause();
    } else {
      this.stopSourceNode();
    }
    this.isPlayingState = false;
  }

  /**
   * 精确跳转到裁剪区间内的任意时刻
   *
   * @param targetSec 目标时刻（秒）
   */
  public seek(targetSec: number): number {
    if (!this.analyzedTrack) {
      this.pausedOffsetSec = Math.max(0, targetSec);
      return this.pausedOffsetSec;
    }

    const bounds = resolveEffectiveClipBounds(this.analyzedTrack.durationSec, this.trim);
    const clamped = Math.min(bounds.trimEndSec, Math.max(bounds.trimStartSec, targetSec));
    if (this.fallbackMediaEl) {
      this.fallbackMediaEl.currentTime = clamped;
      this.pausedOffsetSec = clamped;
    } else if (this.isPlayingState) {
      this.startBufferFrom(clamped);
    } else {
      this.pausedOffsetSec = clamped;
    }
    return clamped;
  }

  /**
   * 获取当前播放头精确时刻（秒），自动按裁剪区间循环折叠
   */
  public getCurrentTime(): number {
    if (!this.analyzedTrack) {
      return this.pausedOffsetSec;
    }
    const bounds = resolveEffectiveClipBounds(this.analyzedTrack.durationSec, this.trim);
    if (!this.isPlayingState || !this.audioCtx) {
      return Math.min(bounds.trimEndSec, Math.max(bounds.trimStartSec, this.pausedOffsetSec));
    }

    if (this.fallbackMediaEl) {
      const current = this.fallbackMediaEl.currentTime;
      if (current < bounds.trimStartSec - 0.05 || current >= bounds.trimEndSec) {
        this.fallbackMediaEl.currentTime = bounds.trimStartSec;
        return bounds.trimStartSec;
      }
      return current;
    }

    const clipLen = Math.max(0.1, bounds.trimEndSec - bounds.trimStartSec);
    const elapsed = Math.max(0, this.audioCtx.currentTime - this.startedContextAt);
    const relative = (this.startedOffsetSec - bounds.trimStartSec + elapsed) % clipLen;
    return bounds.trimStartSec + relative;
  }

  /**
   * 更新实时 8D 方位与裁剪首尾平滑淡入淡出，并返回当前帧音画联动特征
   *
   * @param timeSec 当前渲染时刻（秒）
   * @param animated 是否处于播放动态态
   */
  public sampleFrame(timeSec: number, animated: boolean): EngineAudioFrame | null {
    const track = this.analyzedTrack;
    if (!track) {
      return null;
    }

    const analyzedFrame = sampleAnalyzedAudioFrame(track, timeSec, {
      enable8D: this.enable8D,
      panSpeedHz: this.panSpeedHz,
      trim: this.trim,
      animated,
    });

    const ctx = this.audioCtx;
    if (this.isPlayingState && ctx && this.panner && this.fadeGain) {
      const now = ctx.currentTime;
      this.panner.pan.setTargetAtTime(this.enable8D ? analyzedFrame.pan : 0, now, 0.04);

      // 计算裁剪首尾平滑淡入淡出增益包络
      const clipLen = Math.max(0.5, analyzedFrame.trimEndSec - analyzedFrame.trimStartSec);
      const maxFade = clipLen * 0.35;
      const fadeIn = Math.min(maxFade, Math.max(0, this.trim.fadeInSec));
      const fadeOut = Math.min(maxFade, Math.max(0, this.trim.fadeOutSec));
      const fromStart = Math.max(0, timeSec - analyzedFrame.trimStartSec);
      const toEnd = Math.max(0, analyzedFrame.trimEndSec - timeSec);

      let gain = 1;
      if (fadeIn > 0.05 && fromStart < fadeIn) {
        gain = Math.min(gain, Math.max(0.12, fromStart / fadeIn));
      }
      if (fadeOut > 0.05 && toEnd < fadeOut) {
        gain = Math.min(gain, Math.max(0.08, toEnd / fadeOut));
      }
      this.fadeGain.gain.setTargetAtTime(gain, now, 0.03);
    }

    // 播放中叠加实时 AnalyserNode 响应，让现场低频瞬态更跟手，同时兼顾降级态真实频谱驱动
    if (this.isPlayingState && this.analyser && this.liveFreqBins) {
      this.analyser.getByteFrequencyData(this.liveFreqBins);
      const liveBass = (this.liveFreqBins[1]! + this.liveFreqBins[2]! + this.liveFreqBins[3]!) / (3 * 255);
      const liveMid =
        (this.liveFreqBins[8]! + this.liveFreqBins[12]! + this.liveFreqBins[16]! + this.liveFreqBins[22]!) / (4 * 255);
      const liveHigh =
        (this.liveFreqBins[48]! + this.liveFreqBins[72]! + this.liveFreqBins[96]! + this.liveFreqBins[128]!) /
        (4 * 255);

      const isFallbackMode = this.fallbackMediaEl !== null;
      const liveWeight = isFallbackMode ? 0.92 : 0.55;
      const baseWeight = 1 - liveWeight;

      const blendedSpectrum: number[] = new Array(AUDIO_SPECTRUM_BANDS);
      for (let i = 0; i < AUDIO_SPECTRUM_BANDS; i += 1) {
        const binIndex = Math.min(this.liveFreqBins.length - 1, Math.round(1 + Math.pow(i / 31, 1.55) * 140));
        const liveVal = this.liveFreqBins[binIndex]! / 255;
        blendedSpectrum[i] = Math.max(0.05, analyzedFrame.spectrum[i]! * baseWeight + liveVal * liveWeight);
      }

      return {
        ...analyzedFrame,
        bass: analyzedFrame.bass * baseWeight + liveBass * liveWeight,
        mid: analyzedFrame.mid * baseWeight + liveMid * liveWeight,
        high: analyzedFrame.high * baseWeight + liveHigh * liveWeight,
        beat: isFallbackMode ? Math.min(1, liveBass * 1.15) : analyzedFrame.beat,
        spectrum: blendedSpectrum,
      };
    }

    return analyzedFrame;
  }

  /**
   * 销毁全部 Web Audio 节点并关闭音频上下文，彻底释放硬件与内存资源
   */
  public dispose(): void {
    if (this.isDisposed) {
      return;
    }
    this.isDisposed = true;
    this.loadGeneration += 1;
    this.stopSourceNode();
    this.releaseFallbackMedia();
    this.isPlayingState = false;
    this.audioBuffer = null;
    this.analyzedTrack = null;

    if (this.audioCtx) {
      void this.audioCtx.close().catch(() => {
        // 已关闭的 AudioContext 忽略重复关闭异常。
      });
      this.audioCtx = null;
    }
    this.fadeGain = null;
    this.dryGain = null;
    this.wetGain = null;
    this.masterGain = null;
    this.convolver = null;
    this.panner = null;
    this.analyser = null;
    this.liveFreqBins = null;
  }

  /**
   * 当 `decodeAudioData` 不支持某些特殊封装时，降级通过 HTMLAudioElement 接入同一 8D 声场管线
   */
  private async loadViaMediaElementFallback(
    rawBytes: ArrayBuffer,
    mimeType: string,
    generation: number
  ): Promise<AnalyzedAudioTrack> {
    const ctx = this.ensureAudioGraph();
    const blob = new Blob([rawBytes], { type: mimeType || 'audio/mpeg' });
    const blobUrl = URL.createObjectURL(blob);
    const mediaEl = document.createElement('audio');
    mediaEl.preload = 'auto';
    mediaEl.loop = true;
    mediaEl.src = blobUrl;

    await new Promise<void>((resolve, reject) => {
      const cleanup = (): void => {
        mediaEl.removeEventListener('loadedmetadata', onLoaded);
        mediaEl.removeEventListener('error', onError);
      };
      const onLoaded = (): void => {
        cleanup();
        resolve();
      };
      const onError = (): void => {
        cleanup();
        URL.revokeObjectURL(blobUrl);
        reject(new Error('浏览器媒体引擎无法解码此音频文件。'));
      };
      mediaEl.addEventListener('loadedmetadata', onLoaded);
      mediaEl.addEventListener('error', onError);
      mediaEl.load();
    });

    if (generation !== this.loadGeneration || this.isDisposed) {
      URL.revokeObjectURL(blobUrl);
      throw new Error('音频加载已被新任务取代。');
    }

    const mediaSource = ctx.createMediaElementSource(mediaEl);
    if (this.analyser) {
      mediaSource.connect(this.analyser);
    }

    this.fallbackMediaEl = mediaEl;
    this.fallbackMediaSource = mediaSource;
    this.fallbackBlobUrl = blobUrl;
    this.audioBuffer = null;

    const fallbackTrack = buildFallbackAnalyzedTrack(mediaEl.duration);
    this.analyzedTrack = fallbackTrack;
    const bounds = resolveEffectiveClipBounds(fallbackTrack.durationSec, this.trim);
    this.pausedOffsetSec = bounds.trimStartSec;
    mediaEl.currentTime = bounds.trimStartSec;
    return fallbackTrack;
  }

  /**
   * 释放降级态 HTMLAudioElement 与 Blob URL
   */
  private releaseFallbackMedia(): void {
    if (this.fallbackMediaEl) {
      this.fallbackMediaEl.pause();
      this.fallbackMediaEl.removeAttribute('src');
      this.fallbackMediaEl.load();
      this.fallbackMediaEl = null;
    }
    if (this.fallbackMediaSource) {
      try {
        this.fallbackMediaSource.disconnect();
      } catch {
        // 忽略断开异常。
      }
      this.fallbackMediaSource = null;
    }
    if (this.fallbackBlobUrl) {
      URL.revokeObjectURL(this.fallbackBlobUrl);
      this.fallbackBlobUrl = null;
    }
  }

  /**
   * 同步主音量与静音状态到 `masterGain`
   */
  private applyMasterGain(): void {
    const ctx = this.audioCtx;
    if (!ctx || !this.masterGain) {
      return;
    }
    const target = this.isMutedState ? 0 : this.volume;
    const now = ctx.currentTime;
    this.masterGain.gain.cancelScheduledValues(now);
    this.masterGain.gain.setTargetAtTime(target, now, 0.02);
  }

  /**
   * 懒初始化 Web Audio 8D 空间声场与实时分析图谱
   */
  private ensureAudioGraph(): AudioContext {
    if (this.audioCtx) {
      return this.audioCtx;
    }

    const ctx = new AudioContext();
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 512;
    analyser.smoothingTimeConstant = 0.76;

    const fadeGain = ctx.createGain();
    fadeGain.gain.value = 1;

    const wet = this.enable8D ? this.reverbMix * 0.42 : 0;
    const dry = this.enable8D ? 1 - wet * 0.35 : 1;

    const dryGain = ctx.createGain();
    dryGain.gain.value = dry;
    const wetGain = ctx.createGain();
    wetGain.gain.value = wet;

    const convolver = ctx.createConvolver();
    convolver.buffer = buildProceduralHallImpulse(ctx);

    const panner = ctx.createStereoPanner();
    panner.pan.value = 0;

    const masterGain = ctx.createGain();
    masterGain.gain.value = this.isMutedState ? 0 : this.volume;

    // 拓扑：source -> analyser -> fadeGain -> (dryGain + convolver -> wetGain) -> panner -> masterGain -> destination
    analyser.connect(fadeGain);
    fadeGain.connect(dryGain);
    fadeGain.connect(convolver);
    convolver.connect(wetGain);
    dryGain.connect(panner);
    wetGain.connect(panner);
    panner.connect(masterGain);
    masterGain.connect(ctx.destination);

    this.audioCtx = ctx;
    this.analyser = analyser;
    this.fadeGain = fadeGain;
    this.dryGain = dryGain;
    this.wetGain = wetGain;
    this.masterGain = masterGain;
    this.convolver = convolver;
    this.panner = panner;
    this.liveFreqBins = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));

    return ctx;
  }

  /**
   * 从指定偏移时刻启动新的 `AudioBufferSourceNode` 并精确锁定裁剪循环区间
   */
  private startBufferFrom(offsetSec: number): void {
    if (!this.audioBuffer || !this.analyzedTrack || !this.audioCtx || !this.analyser) {
      return;
    }
    this.stopSourceNode();

    const bounds = resolveEffectiveClipBounds(this.analyzedTrack.durationSec, this.trim);
    const source = this.audioCtx.createBufferSource();
    source.buffer = this.audioBuffer;
    source.loop = true;
    source.loopStart = bounds.trimStartSec;
    source.loopEnd = Math.min(this.audioBuffer.duration, bounds.trimEndSec);
    source.connect(this.analyser);

    const safeStart = Math.min(bounds.trimEndSec - 0.05, Math.max(bounds.trimStartSec, offsetSec));
    source.start(0, safeStart);

    this.sourceNode = source;
    this.startedContextAt = this.audioCtx.currentTime;
    this.startedOffsetSec = safeStart;
  }

  /**
   * 安全停止并断开当前活动音频源节点
   */
  private stopSourceNode(): void {
    if (!this.sourceNode) {
      return;
    }
    try {
      this.sourceNode.stop();
    } catch {
      // 已自然停止的节点忽略重复 stop。
    }
    try {
      this.sourceNode.disconnect();
    } catch {
      // 忽略断开异常。
    }
    this.sourceNode = null;
  }
}
