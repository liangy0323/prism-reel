import { EXPORT_MAX_RENDERED_WAV_BYTES } from '@prism-reel/shared';
import type { ExportAudioOptions } from '@prism-reel/shared';
import {
  computeAudioFxDspParameters,
  evaluateStoryboardAtTime,
  loadImageFromBytes,
  loadImageFromDataUrl,
  loadThreeModule,
  sceneUsesThree,
  OffscreenMusicCompositor,
  renderOfflineMusicAudioWav,
  resolveAudioFxState,
  resolveExportDimensions,
  resolveExportedClipDurationSec,
  sampleAnalyzedAudioFrame,
  sampleSyntheticAudioFrame,
} from '@/engine';
import type {
  EngineAudioFrame,
  ExportAudioPlan,
  ExportTaskHandle,
  ForegroundOverlayContext,
  RunMusicVisualExportOptions,
} from '@/types';
import { runMp4Export } from './mp4-export';

export { ExportCanceledError } from './mp4-export';

/**
 * 估算离线预渲染 16-bit 立体声 WAV 字节体积（用于提前拦截超过 160 MiB 的超长曲目）
 *
 * @param durationSec 导出目标音频时长（秒）
 * @param sampleRate 采样率（默认 44100 Hz）
 * @param channels 声道数（默认立体声 2）
 */
export const estimateRenderedWavBytes = (durationSec: number, sampleRate = 44_100, channels = 2): number => {
  const safeDuration = Math.max(0.1, Number.isFinite(durationSec) ? durationSec : 0.1);
  return 44 + Math.ceil(safeDuration * sampleRate) * channels * 2;
};

/**
 * 根据目标导出时长、已解码缓冲与本地原始路径，在正式编码前确定音轨混流策略，杜绝超长音轨被静默导成静音视频
 */
export const resolveExportAudioPlan = (input: {
  outputDurationSec: number;
  hasDecodedAudio: boolean;
  localAudioPath?: string | null;
  maxWavBytes?: number;
}): ExportAudioPlan => {
  const limitBytes = input.maxWavBytes ?? EXPORT_MAX_RENDERED_WAV_BYTES;
  const hasLocalSource = Boolean(input.localAudioPath?.trim());

  if (!input.hasDecodedAudio && !hasLocalSource) {
    return { strategy: 'none', estimatedWavBytes: 0, notice: '' };
  }

  const estimatedWavBytes = estimateRenderedWavBytes(input.outputDurationSec);

  if (input.hasDecodedAudio && estimatedWavBytes <= limitBytes) {
    return { strategy: 'rendered-wav', estimatedWavBytes, notice: '' };
  }

  if (hasLocalSource) {
    const notice = input.hasDecodedAudio
      ? '导出片段超过 15 分钟，已自动切换为本地原音频直读混流模式（通过 FFmpeg 滤镜还原所选音效，避免超大 WAV 内存溢出）。'
      : '';
    return { strategy: 'source-file', estimatedWavBytes, notice };
  }

  return {
    strategy: 'error',
    estimatedWavBytes,
    reason:
      '当前音频片段超过 15 分钟且缺少本地原始音频路径，无法安全封装音频。请缩短裁剪区间或重新从本地磁盘导入该音频后再导出。',
  };
};

/**
 * 为音乐视效构造离屏帧生产器与音轨准备步骤，编码和取消交由通用 MP4 传输层。
 *
 * @param options 音乐场景、音频裁剪、画质和导出进度回调。
 * @returns 异步导出结果与取消操作。任务结束时释放离屏资源。
 */
export const runMusicVisualExport = (options: RunMusicVisualExportOptions): ExportTaskHandle => {
  const dims = resolveExportDimensions(options.scene.aspectRatio, options.resolution);
  const fxState = resolveAudioFxState({
    preset: options.fxPreset,
    enable8D: options.enable8D,
    intensity: options.fxIntensity,
    playbackRate: options.playbackRate,
    panSpeedHz: options.panSpeedHz,
    reverbMix: options.reverbMix,
  });
  const dspParams = computeAudioFxDspParameters(fxState);
  const sourceClipSpanSec = Math.max(0.5, options.trimEndSec - options.trimStartSec);
  const outputDurationSec = resolveExportedClipDurationSec(
    options.trimStartSec,
    options.trimEndSec,
    fxState.preset,
    fxState.playbackRate
  );

  const compositor = new OffscreenMusicCompositor();
  if (!compositor.isReady) {
    compositor.dispose();
    return {
      promise: Promise.reject(new Error('浏览器 WebGL2 或 2D 离屏画布初始化失败，无法执行高清帧渲染。')),
      cancel: async () => {},
    };
  }

  const pixelFormat = compositor.resolvePixelFormat(dims);
  const bgScale = options.quality === 'master' ? 1 : options.quality === 'standard' ? 0.62 : 0.72;
  const is8D = fxState.preset === '8d-orbit';
  const sampleFrame = (timeSec: number): EngineAudioFrame => {
    const rawFrame = options.analyzedTrack
      ? sampleAnalyzedAudioFrame(options.analyzedTrack, timeSec, {
          enable8D: is8D,
          panSpeedHz: fxState.panSpeedHz,
          trim: options.trim,
          animated: true,
        })
      : sampleSyntheticAudioFrame(timeSec, {
          enable8D: is8D,
          panSpeedHz: fxState.panSpeedHz,
          durationSec: options.audioDurationSec,
          trim: options.trim,
          animated: true,
        });
    if (dspParams.visualBassBoost <= 1.001) {
      return rawFrame;
    }
    return {
      ...rawFrame,
      bass: Math.min(1, rawFrame.bass * dspParams.visualBassBoost),
      beat: Math.min(1, rawFrame.beat * (1 + (dspParams.visualBassBoost - 1) * 0.75)),
    };
  };

  const backgroundImages = new Map<string, NonNullable<ForegroundOverlayContext['backgroundImage']>>();
  const getBackgroundImage = (scene: typeof options.scene): ForegroundOverlayContext['backgroundImage'] => {
    return scene.shaderId === 'image-backdrop' && scene.backgroundImage
      ? (backgroundImages.get(scene.backgroundImage.assetId) ?? null)
      : null;
  };

  /**
   * 每次导出只解码一次分镜需要的图片。帧处理阶段与实时预览同样按资产编号取图。
   */
  const prepareOverlay = async (): Promise<ForegroundOverlayContext> => {
    if (sceneUsesThree(options.scene)) await loadThreeModule();
    const resolvedCoverImage = options.scene.cover?.enabled
      ? (options.overlay.coverImage ??
        (options.scene.cover.dataUrl ? await loadImageFromDataUrl(options.scene.cover.dataUrl) : null))
      : null;
    const baseImage = options.scene.backgroundImage;
    const usedAssetIds = new Set<string>();
    if (options.scene.shaderId === 'image-backdrop' && baseImage) {
      usedAssetIds.add(baseImage.assetId);
      if (options.overlay.backgroundImage) backgroundImages.set(baseImage.assetId, options.overlay.backgroundImage);
    }
    if (options.scene.storyboard?.enabled && options.scene.storyboard.mode === 'image-cinema') {
      if (baseImage) usedAssetIds.add(baseImage.assetId);
      for (const image of options.scene.storyboard.imageAssets ?? []) usedAssetIds.add(image.assetId);
    }
    await Promise.all(
      [...usedAssetIds].map(async (assetId) => {
        if (backgroundImages.has(assetId)) return;
        const api = window.electronAPI?.musicVisual;
        if (!options.projectId || !api?.readImageAsset) {
          throw new Error('未能加载分镜引用的背景图片，请确认图片仍在当前项目中。');
        }
        const binary = await api.readImageAsset({ projectId: options.projectId, assetId });
        const bitmap = await loadImageFromBytes(binary.data, binary.mimeType);
        if (!bitmap) throw new Error('分镜背景图片解码失败，请重新导入该图片后再导出。');
        backgroundImages.set(assetId, bitmap);
      })
    );
    if (options.scene.shaderId === 'image-backdrop' && !getBackgroundImage(options.scene)) {
      throw new Error('未能加载当前场景绑定的背景图片素材，请重新打开项目或重新导入该图片后再导出。');
    }
    return { ...options.overlay, coverImage: resolvedCoverImage };
  };

  let preparedOverlay: Promise<ForegroundOverlayContext> | undefined;
  const task = runMp4Export({
    start: {
      width: dims.width,
      height: dims.height,
      fps: options.fps,
      durationSec: outputDurationSec,
      quality: options.quality,
      pixelFormat,
      preferHardwareEncoder: options.preferHardwareEncoder !== false,
      outputPath: options.outputPath,
      suggestedFileName: options.suggestedFileName,
    },
    onProgress: options.onProgress,
    prepareAudio:
      options.decodedAudioBuffer || options.localAudioPath?.trim()
        ? async (signal) => {
            const audioPlan = resolveExportAudioPlan({
              outputDurationSec,
              hasDecodedAudio: Boolean(options.decodedAudioBuffer),
              localAudioPath: options.localAudioPath,
            });
            if (audioPlan.strategy === 'error') {
              throw new Error(audioPlan.reason);
            }

            let audioOptions: ExportAudioOptions = { mode: 'none' };
            if (audioPlan.strategy === 'rendered-wav' && options.decodedAudioBuffer) {
              const wavBytes = await renderOfflineMusicAudioWav({
                sourceBuffer: options.decodedAudioBuffer,
                trim: options.trim,
                enable8D: fxState.preset === '8d-orbit',
                fxPreset: fxState.preset,
                fxIntensity: fxState.intensity,
                playbackRate: fxState.playbackRate,
                panSpeedHz: fxState.panSpeedHz,
                reverbMix: fxState.reverbMix,
              });
              signal.throwIfAborted();
              if (wavBytes.byteLength > EXPORT_MAX_RENDERED_WAV_BYTES) {
                if (options.localAudioPath?.trim()) {
                  audioOptions = {
                    mode: 'source-file',
                    sourcePath: options.localAudioPath.trim(),
                    trimStartSec: options.trimStartSec,
                    clipDurationSec: sourceClipSpanSec,
                    fadeInSec: options.trim.fadeInSec,
                    fadeOutSec: options.trim.fadeOutSec,
                    enable8D: fxState.preset === '8d-orbit',
                    fxPreset: fxState.preset,
                    fxIntensity: fxState.intensity,
                    playbackRate: fxState.playbackRate,
                    panSpeedHz: fxState.panSpeedHz,
                  };
                } else {
                  throw new Error('离线预渲染音频体积超出 160 MB 上限，请缩短裁剪区间或重新从本地磁盘导入后再导出。');
                }
              } else {
                audioOptions = {
                  mode: 'rendered-wav',
                  wavBytes,
                };
              }
            } else if (audioPlan.strategy === 'source-file' && options.localAudioPath?.trim()) {
              audioOptions = {
                mode: 'source-file',
                sourcePath: options.localAudioPath.trim(),
                trimStartSec: options.trimStartSec,
                clipDurationSec: sourceClipSpanSec,
                fadeInSec: options.trim.fadeInSec,
                fadeOutSec: options.trim.fadeOutSec,
                enable8D: fxState.preset === '8d-orbit',
                fxPreset: fxState.preset,
                fxIntensity: fxState.intensity,
                playbackRate: fxState.playbackRate,
                panSpeedHz: fxState.panSpeedHz,
              };
            }

            return { audio: audioOptions, notice: audioPlan.notice };
          }
        : undefined,
    produceFrame: async (_seq, wallTimeSec) => {
      const exportOverlay = await (preparedOverlay ??= prepareOverlay());
      const songTimeSec = Math.min(options.trimEndSec, options.trimStartSec + wallTimeSec * fxState.playbackRate);
      const audioFrame = sampleFrame(songTimeSec);
      const storyboardFrame = evaluateStoryboardAtTime(options.scene, songTimeSec);
      const overlay = { ...exportOverlay, backgroundImage: getBackgroundImage(storyboardFrame.activeScene) };
      const transition = storyboardFrame.transition
        ? {
            ...storyboardFrame.transition,
            fromBackgroundImage: getBackgroundImage(storyboardFrame.transition.fromScene),
          }
        : null;
      return pixelFormat === 'yuv420p'
        ? compositor.renderYuvFrame(
            songTimeSec,
            audioFrame,
            storyboardFrame.activeScene,
            overlay,
            dims,
            transition,
            bgScale
          )
        : compositor.renderRgbaFrame(songTimeSec, audioFrame, storyboardFrame.activeScene, overlay, dims, transition);
    },
  });
  return { cancel: task.cancel, promise: task.promise.finally(() => compositor.dispose()) };
};
