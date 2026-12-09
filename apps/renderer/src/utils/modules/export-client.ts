import { EXPORT_MAX_RENDERED_WAV_BYTES, IPC_CHANNELS, PORT_BRIDGE_TAG } from '@prism-reel/shared';
import type {
  AudioTrimRange,
  ExportAudioOptions,
  ExportMainMessage,
  ExportPixelFormat,
  ExportQualityPreset,
  ExportRendererMessage,
  ExportResolutionPreset,
  ExportStartOptions,
  ExportVideoEncoderInfo,
  MusicAudioFxPreset,
  MusicVisualScene,
  PortBridgeWindowMessage,
} from '@prism-reel/shared';

import {
  computeAudioFxDspParameters,
  evaluateStoryboardAtTime,
  loadImageFromDataUrl,
  OffscreenMusicCompositor,
  renderOfflineMusicAudioWav,
  resolveAudioFxState,
  resolveExportDimensions,
  resolveExportedClipDurationSec,
  sampleAnalyzedAudioFrame,
  sampleSyntheticAudioFrame,
} from '@/engine';
import type { AnalyzedAudioTrack, EngineAudioFrame, ForegroundOverlayContext } from '@/engine';

/**
 * 进度回调最小节流间隔（毫秒，约 12.5fps，遵守严禁高频刷新 Vue 响应式铁律）
 */
const PROGRESS_THROTTLE_MS = 80;

/**
 * 等待主进程下发导出 MessagePort 与 FFmpeg 就绪信号的超时时间（毫秒）
 */
const EXPORT_HANDSHAKE_TIMEOUT_MS = 12_000;

/**
 * 导出阶段枚举联合类型
 */
export type ExportRunPhase = 'preparing-audio' | 'encoding' | 'finalizing' | 'done';

/**
 * 实时导出进度快照（节流回传给 Vue UI 进度条与预估耗时）
 */
export interface ExportProgressSnapshot {
  phase: ExportRunPhase;
  renderedFrames: number;
  encodedFrames: number;
  totalFrames: number;
  percent: number;
  elapsedSec: number;
  etaSec: number | null;
  fpsAchieved: number;
  encoder?: ExportVideoEncoderInfo;
  pixelFormat?: ExportPixelFormat;
  audioNotice?: string;
}

/**
 * 单次 MP4 导出完成结果
 */
export interface ExportRunResult {
  outputPath: string;
  durationMs: number;
  fileSizeBytes: number;
  totalFrames: number;
  width: number;
  height: number;
  fps: number;
  encoder?: ExportVideoEncoderInfo;
  pixelFormat?: ExportPixelFormat;
  audioNotice?: string;
}

/**
 * 渲染端导出音轨封装预判结果（在分配 OfflineAudioContext 大缓冲前提前规避超限静音风险）
 */
export type ExportAudioPlan =
  | { strategy: 'rendered-wav'; estimatedWavBytes: number; notice: '' }
  | { strategy: 'source-file'; estimatedWavBytes: number; notice: string }
  | { strategy: 'none'; estimatedWavBytes: 0; notice: '' }
  | { strategy: 'error'; estimatedWavBytes: number; reason: string };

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
 * 发起音乐视效 MP4 离线导出的完整入参
 */
export interface RunMusicVisualExportOptions {
  /**
   * 场景快照（纯普通对象，不含 Vue 响应式代理）
   */
  scene: MusicVisualScene;

  /**
   * 前景文案、频道印记、8D 开关与单语歌词快照
   */
  overlay: ForegroundOverlayContext;

  /**
   * 目标分辨率档位（720p / 1080p）
   */
  resolution: ExportResolutionPreset;

  /**
   * 导出帧率（30 / 60）
   */
  fps: 30 | 60;

  /**
   * 编码画质档位
   */
  quality: ExportQualityPreset;

  /**
   * 是否优先使用本机探测到的 GPU 硬件编码器（默认 true）
   */
  preferHardwareEncoder?: boolean;

  /**
   * 裁剪与淡入淡出区间
   */
  trim: AudioTrimRange;

  /**
   * 实际导出起始时间点（秒）
   */
  trimStartSec: number;

  /**
   * 实际导出结束时间点（秒）
   */
  trimEndSec: number;

  /**
   * 目标输出文件路径；不传时由主进程自动落到用户视频目录
   */
  outputPath?: string;

  /**
   * 建议文件名
   */
  suggestedFileName?: string;

  /**
   * 音频总时长（秒）
   */
  audioDurationSec: number;

  /**
   * 多维空间与氛围声场配置（兼容旧版 enable8D 字段）
   */
  enable8D: boolean;
  fxPreset?: MusicAudioFxPreset;
  fxIntensity?: number;
  playbackRate?: number;
  panSpeedHz: number;
  reverbMix: number;

  /**
   * 可选离线分析轨道（优先提供确定性真实 FFT/鼓点特征）
   */
  analyzedTrack: AnalyzedAudioTrack | null;

  /**
   * 可选已解码 AudioBuffer（用于 OfflineAudioContext 生成与预览完全一致的 8D + 裁剪 WAV）
   */
  decodedAudioBuffer: AudioBuffer | null;

  /**
   * 降级播放态下的本地音频源绝对路径（供 FFmpeg 直读兜底）
   */
  localAudioPath?: string | null;

  /**
   * 节流后的导出进度回调
   */
  onProgress?: (progress: ExportProgressSnapshot) => void;
}

/**
 * 正在进行中的导出任务控制句柄
 */
export interface ExportTaskHandle {
  /**
   * 导出最终结果 Promise（取消时 reject `ExportCanceledError`）
   */
  readonly promise: Promise<ExportRunResult>;

  /**
   * 主动中止当前导出任务并释放离屏画布与 FFmpeg 子进程
   */
  cancel: () => Promise<void>;
}

/**
 * 用户主动取消导出时抛出的可识别异常类型
 */
export class ExportCanceledError extends Error {
  public constructor(message = '已取消本次视频导出。') {
    super(message);
    this.name = 'ExportCanceledError';
  }
}

/**
 * 创建基于 MessageChannel 的零节流宏任务让出器：
 * 相比 setTimeout(0) 不会被 Chromium 在窗口失焦/最小化时节流到 1fps，同时保持取消按钮与进度条实时响应。
 */
const createMacrotaskYielder = (): { yieldNow: () => Promise<void>; dispose: () => void } => {
  const channel = new MessageChannel();
  let pendingResolve: (() => void) | null = null;

  channel.port1.onmessage = () => {
    const resolve = pendingResolve;
    pendingResolve = null;
    resolve?.();
  };

  return {
    yieldNow: () =>
      new Promise<void>((resolve) => {
        pendingResolve = resolve;
        channel.port2.postMessage(null);
      }),
    dispose: () => {
      pendingResolve = null;
      channel.port1.onmessage = null;
      channel.port1.close();
      channel.port2.close();
    },
  };
};

/**
 * 按渲染器原始像素零拷贝 + Credit Window 背压协议执行一次完整的音乐视效 MP4 离线导出
 *
 * @param options 导出配置、离线音频上下文与进度回调
 */
export const runMusicVisualExport = (options: RunMusicVisualExportOptions): ExportTaskHandle => {
  let canceled = false;
  let activePort: MessagePort | null = null;
  let wakeCreditWaiter: (() => void) | null = null;
  let rejectCompletion: ((err: Error) => void) | null = null;

  const cancel = async (): Promise<void> => {
    if (canceled) {
      return;
    }
    canceled = true;
    wakeCreditWaiter?.();
    wakeCreditWaiter = null;

    if (activePort) {
      try {
        activePort.postMessage({ type: 'cancel' } satisfies ExportRendererMessage);
      } catch {
        // 忽略已关闭端口异常。
      }
    }

    rejectCompletion?.(new ExportCanceledError());
    rejectCompletion = null;

    try {
      await window.electronAPI?.export.cancel();
    } catch {
      // 忽略取消 IPC 尾包异常。
    }
  };

  const execute = async (): Promise<ExportRunResult> => {
    const exportApi = window.electronAPI?.export;
    if (!exportApi) {
      throw new Error('当前环境缺少桌面导出桥接接口，请在 PrismReel 桌面端中执行导出。');
    }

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
    const totalFrames = Math.max(1, Math.round(outputDurationSec * options.fps));

    let lastProgressAt = 0;
    const startedAt = performance.now();
    let activeEncoderInfo: ExportVideoEncoderInfo | undefined;
    let activePixelFormat: ExportPixelFormat | undefined;
    let audioNotice = '';

    const emitProgress = (
      phase: ExportRunPhase,
      renderedFrames: number,
      encodedFrames: number,
      force = false
    ): void => {
      if (!options.onProgress) {
        return;
      }
      const now = performance.now();
      if (!force && now - lastProgressAt < PROGRESS_THROTTLE_MS) {
        return;
      }
      lastProgressAt = now;

      const elapsedSec = Math.max(0.05, (now - startedAt) / 1000);
      const fpsAchieved = encodedFrames > 0 ? encodedFrames / elapsedSec : 0;
      const remainingFrames = Math.max(0, totalFrames - encodedFrames);
      const etaSec = phase === 'encoding' && fpsAchieved > 0.5 ? remainingFrames / fpsAchieved : null;
      const ratio =
        phase === 'done'
          ? 1
          : phase === 'finalizing'
            ? 0.99
            : phase === 'preparing-audio'
              ? 0.02
              : Math.min(0.98, 0.03 + (encodedFrames / totalFrames) * 0.95);

      options.onProgress({
        phase,
        renderedFrames,
        encodedFrames,
        totalFrames,
        percent: Math.round(ratio * 1000) / 10,
        elapsedSec,
        etaSec,
        fpsAchieved: Math.round(fpsAchieved * 10) / 10,
        ...(activeEncoderInfo ? { encoder: activeEncoderInfo } : {}),
        ...(activePixelFormat ? { pixelFormat: activePixelFormat } : {}),
        ...(audioNotice ? { audioNotice } : {}),
      });
    };

    // 阶段 1：预判音轨封装策略（提前规避 >160 MiB 超长音频被静默丢弃成静音视频）
    const audioPlan = resolveExportAudioPlan({
      outputDurationSec,
      hasDecodedAudio: Boolean(options.decodedAudioBuffer),
      localAudioPath: options.localAudioPath,
    });
    if (audioPlan.strategy === 'error') {
      throw new Error(audioPlan.reason);
    }

    audioNotice = audioPlan.notice;
    let audioOptions: ExportAudioOptions = { mode: 'none' };
    if (audioPlan.strategy === 'rendered-wav' && options.decodedAudioBuffer) {
      emitProgress('preparing-audio', 0, 0, true);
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
      if (canceled) {
        throw new ExportCanceledError();
      }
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
      emitProgress('preparing-audio', 0, 0, true);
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

    // 阶段 2：先监听 EXPORT_PORT 再调用 export.start，杜绝端口竞态丢失
    let resolvePort: ((port: MessagePort) => void) | null = null;
    const portPromise = new Promise<MessagePort>((resolve, reject) => {
      resolvePort = resolve;
      const timer = setTimeout(() => {
        window.removeEventListener('message', handlePortTransfer);
        reject(new Error('等待本地 FFmpeg 导出通道握手超时。'));
      }, EXPORT_HANDSHAKE_TIMEOUT_MS);

      const wrappedResolve = (port: MessagePort): void => {
        clearTimeout(timer);
        window.removeEventListener('message', handlePortTransfer);
        resolve(port);
      };
      resolvePort = wrappedResolve;
    });

    const handlePortTransfer = (event: MessageEvent<PortBridgeWindowMessage>): void => {
      if (event.source !== window) {
        return;
      }
      if (event.data?.tag !== PORT_BRIDGE_TAG || event.data?.channel !== IPC_CHANNELS.EXPORT_PORT) {
        return;
      }
      const [transferredPort] = event.ports;
      if (!transferredPort) {
        return;
      }
      resolvePort?.(transferredPort);
      resolvePort = null;
    };

    window.addEventListener('message', handlePortTransfer);

    const compositor = new OffscreenMusicCompositor();
    const yielder = createMacrotaskYielder();
    try {
      if (!compositor.isReady) {
        throw new Error('浏览器 WebGL2 或 2D 离屏画布初始化失败，无法执行高清帧渲染。');
      }

      const pixelFormat = compositor.resolvePixelFormat(dims);
      activePixelFormat = pixelFormat;

      // 手动组装纯普通对象，确保 wavBytes(Uint8Array) 以二进制结构化克隆直达主进程（禁止经 JSON.stringify）。
      const startPayload: ExportStartOptions = {
        width: dims.width,
        height: dims.height,
        fps: options.fps,
        durationSec: outputDurationSec,
        quality: options.quality,
        pixelFormat,
        preferHardwareEncoder: options.preferHardwareEncoder !== false,
        outputPath: options.outputPath,
        suggestedFileName: options.suggestedFileName,
        audio: audioOptions,
      };

      const startResult = await exportApi.start(startPayload);
      if (!startResult.ok) {
        window.removeEventListener('message', handlePortTransfer);
        throw new Error(startResult.reason || '无法启动本地 FFmpeg 导出任务。');
      }
      activeEncoderInfo = startResult.encoder;

      const port = await portPromise;
      activePort = port;

      if (canceled) {
        port.postMessage({ type: 'cancel' } satisfies ExportRendererMessage);
        throw new ExportCanceledError();
      }

      let credits = 0;
      let renderedFrames = 0;
      let encodedFrames = 0;
      let fatalError: Error | null = null;

      let resolveReady: ((initialCredits: number) => void) | null = null;
      let rejectReady: ((err: Error) => void) | null = null;
      const readyPromise = new Promise<number>((resolve, reject) => {
        resolveReady = resolve;
        rejectReady = reject;
      });

      let resolveCompletion: ((result: ExportRunResult) => void) | null = null;
      const completionPromise = new Promise<ExportRunResult>((resolve, reject) => {
        resolveCompletion = resolve;
        rejectCompletion = reject;
      });

      port.addEventListener('message', (event: MessageEvent<ExportMainMessage>) => {
        const msg = event.data;
        if (!msg || typeof msg !== 'object') {
          return;
        }

        if (msg.type === 'ready') {
          credits = Math.max(1, msg.initialCredits || 3);
          resolveReady?.(credits);
          resolveReady = null;
          rejectReady = null;
          return;
        }

        if (msg.type === 'ack') {
          credits += 1;
          encodedFrames = msg.encodedFrames;
          emitProgress('encoding', renderedFrames, encodedFrames, false);
          if (wakeCreditWaiter) {
            const wake = wakeCreditWaiter;
            wakeCreditWaiter = null;
            wake();
          }
          return;
        }

        if (msg.type === 'finalizing') {
          emitProgress('finalizing', totalFrames, encodedFrames, true);
          return;
        }

        if (msg.type === 'done') {
          emitProgress('done', totalFrames, totalFrames, true);
          resolveCompletion?.({
            outputPath: msg.outputPath,
            durationMs: msg.durationMs,
            fileSizeBytes: msg.fileSizeBytes,
            totalFrames,
            width: dims.width,
            height: dims.height,
            fps: options.fps,
            ...(activeEncoderInfo ? { encoder: activeEncoderInfo } : {}),
            ...(activePixelFormat ? { pixelFormat: activePixelFormat } : {}),
            ...(audioNotice ? { audioNotice } : {}),
          });
          resolveCompletion = null;
          rejectCompletion = null;
          return;
        }

        if (msg.type === 'error') {
          fatalError = new Error(msg.message || 'FFmpeg 导出过程中发生错误。');
          rejectReady?.(fatalError);
          rejectReady = null;
          resolveReady = null;
          if (wakeCreditWaiter) {
            const wake = wakeCreditWaiter;
            wakeCreditWaiter = null;
            wake();
          }
          rejectCompletion?.(fatalError);
          rejectCompletion = null;
          resolveCompletion = null;
        }
      });

      port.start();
      await readyPromise;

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

      const resolvedCoverImage = options.scene.cover?.enabled
        ? (options.overlay.coverImage ??
          (options.scene.cover.dataUrl ? await loadImageFromDataUrl(options.scene.cover.dataUrl) : null))
        : null;
      const exportOverlay: ForegroundOverlayContext = {
        ...options.overlay,
        coverImage: resolvedCoverImage,
      };

      emitProgress('encoding', 0, 0, true);

      const postFrameWithBackpressure = async (frameSeq: number, buffer: ArrayBuffer): Promise<void> => {
        if (canceled) {
          throw new ExportCanceledError();
        }
        if (fatalError) {
          throw fatalError;
        }

        while (credits <= 0 && !canceled && !fatalError) {
          await new Promise<void>((resolve) => {
            wakeCreditWaiter = resolve;
          });
        }

        if (canceled) {
          throw new ExportCanceledError();
        }
        if (fatalError) {
          throw fatalError;
        }

        credits -= 1;
        renderedFrames = frameSeq + 1;
        // 注意（Electron MessagePortMain 限制 / Issue #34905）：
        // Renderer -> Main 的 MessagePortMain 仅支持在 transfer 列表中传递 MessagePort，放入 ArrayBuffer 会导致消息被静默丢弃；
        // 此处直接以二进制 ArrayBuffer 经 Mojo 原生结构化克隆传递（零 Base64/JSON + 6 帧 Credit Window 背压稳控内存）。
        port.postMessage({
          type: 'frame',
          seq: frameSeq,
          buffer,
        } satisfies ExportRendererMessage);
      };

      // 按画质档位自适应背景体积着色器 Pass 1 渲染倍率（Pass 2 电影颗粒与前景文字/封面/歌词始终保持 100% 原生分辨率）
      const bgScale = options.quality === 'master' ? 1 : options.quality === 'standard' ? 0.62 : 0.72;

      // 阶段 3：严格遵循 Credit Window 背压逐帧渲染并按 playbackRate 映射回原曲时间戳（优先 GPU YUV420p 直出）
      for (let seq = 0; seq < totalFrames; seq += 1) {
        const wallTimeSec = seq / options.fps;
        const songTimeSec = Math.min(options.trimEndSec, options.trimStartSec + wallTimeSec * fxState.playbackRate);
        const audioFrame = sampleFrame(songTimeSec);
        const storyboardFrame = evaluateStoryboardAtTime(options.scene, songTimeSec);
        const frameBuffer =
          pixelFormat === 'yuv420p'
            ? compositor.renderYuvFrame(
                songTimeSec,
                audioFrame,
                storyboardFrame.activeScene,
                exportOverlay,
                dims,
                storyboardFrame.transition,
                bgScale
              )
            : compositor.renderRgbaFrame(
                songTimeSec,
                audioFrame,
                storyboardFrame.activeScene,
                exportOverlay,
                dims,
                storyboardFrame.transition
              );

        await postFrameWithBackpressure(seq, frameBuffer);
        if (seq % 2 === 1) {
          await yielder.yieldNow();
        }
      }

      if (canceled) {
        throw new ExportCanceledError();
      }
      if (fatalError) {
        throw fatalError;
      }

      port.postMessage({ type: 'finish' } satisfies ExportRendererMessage);
      return await completionPromise;
    } finally {
      window.removeEventListener('message', handlePortTransfer);
      wakeCreditWaiter = null;
      rejectCompletion = null;
      yielder.dispose();
      compositor.dispose();
      if (activePort) {
        try {
          activePort.close();
        } catch {
          // 忽略重复关闭。
        }
        activePort = null;
      }
    }
  };

  return {
    promise: execute(),
    cancel,
  };
};
