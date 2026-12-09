import { extname } from 'node:path';
import type {
  ExportAudioSourceMode,
  ExportPixelFormat,
  ExportQualityPreset,
  ExportVideoEncoderInfo,
  ExportVideoEncoderKind,
  MusicAudioFxPreset,
} from '@prism-reel/shared';

/**
 * 导出服务允许读取的本地音频后缀白名单（与音乐视效主进程音频服务一致）
 */
export const EXPORT_ALLOWED_AUDIO_EXTENSIONS = new Set(['.mp3', '.wav', '.flac', '.m4a', '.aac', '.ogg']);

/**
 * FFmpeg 导出命令行构建参数
 */
export interface BuildFfmpegExportArgsInput {
  /**
   * 视频输出宽度（偶数）
   */
  width: number;

  /**
   * 视频输出高度（偶数）
   */
  height: number;

  /**
   * 帧率
   */
  fps: number;

  /**
   * 视频编码画质档位
   */
  quality: ExportQualityPreset;

  /**
   * 输入原始视频帧像素格式（默认 rgba；GPU 直出管线使用 yuv420p 以节省 62.5% 带宽并跳过 CPU swscale）
   */
  pixelFormat?: ExportPixelFormat;

  /**
   * 目标 H.264 视频编码器（默认 libx264，支持 NVENC / AMD AMF / Intel QSV / MediaFoundation / VideoToolbox）
   */
  videoEncoder?: ExportVideoEncoderKind;

  /**
   * 输出 MP4 绝对路径
   */
  outputPath: string;

  /**
   * 音频混流模式
   */
  audioMode: ExportAudioSourceMode;

  /**
   * 音频输入文件绝对路径（本地音频或预渲染临时 WAV）
   */
  audioInputPath?: string;

  /**
   * 仅 audioMode 为 source-file 时生效的入点偏移（秒）
   */
  trimStartSec?: number;

  /**
   * 仅 audioMode 为 source-file 时生效的裁剪时长（秒）
   */
  clipDurationSec?: number;

  /**
   * 仅 audioMode 为 source-file 时生效的淡入时长（秒）
   */
  fadeInSec?: number;

  /**
   * 仅 audioMode 为 source-file 时生效的淡出时长（秒）
   */
  fadeOutSec?: number;

  /**
   * 仅 audioMode 为 source-file 时是否启用 FFmpeg 8D 环绕滤镜兜底
   */
  enable8D?: boolean;

  /**
   * 8D 环绕旋转频率（Hz）
   */
  panSpeedHz?: number;

  /**
   * 仅 audioMode 为 source-file 时生效的多声场预设
   */
  fxPreset?: MusicAudioFxPreset;

  /**
   * 声场强度（0~1）
   */
  fxIntensity?: number;

  /**
   * 播放倍速（仅 slowed-reverb 模式下小于 1）
   */
  playbackRate?: number;
}

/**
 * 打包态下将 `app.asar` 内的 `ffmpeg-static` 二进制路径改写为 `app.asar.unpacked` 可执行路径
 *
 * @param rawPath `ffmpeg-static` 返回的原始二进制路径
 * @param isPackaged 当前是否处于 Electron 打包运行态
 */
export const resolveUnpackedFfmpegPath = (rawPath: string | null | undefined, isPackaged: boolean): string | null => {
  if (!rawPath || typeof rawPath !== 'string') {
    return null;
  }
  const trimmed = rawPath.trim();
  if (!trimmed) {
    return null;
  }
  if (!isPackaged) {
    return trimmed;
  }
  return trimmed.replace(/app\.asar([\\/])/i, 'app.asar.unpacked$1');
};

/**
 * 清洗并规范化 MP4 导出建议文件名，剔除跨平台非法字符并确保以 `.mp4` 结尾
 *
 * @param rawName 原始建议文件名或曲目标题
 * @param fallback 清洗后为空时的兜底前缀
 */
export const sanitizeExportFileName = (rawName: string | undefined, fallback = 'PrismReel-MusicVisual'): string => {
  const base = (rawName ?? '')
    .replace(/\.mp4$/i, '')
    .replace(/[<>:"/\\|?*]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 72);

  const safeBase = base || fallback;
  return `${safeBase}.mp4`;
};

/**
 * 校验导出音频源文件路径后缀是否在受控白名单内
 *
 * @param filePath 本地音频路径
 */
export const isAllowedExportAudioExtension = (filePath: string): boolean => {
  const ext = extname(filePath).toLowerCase();
  return EXPORT_ALLOWED_AUDIO_EXTENSIONS.has(ext);
};

/**
 * 返回各 H.264 编码器的中文可读名称与硬件加速标识
 */
export const getVideoEncoderInfo = (encoder: ExportVideoEncoderKind): ExportVideoEncoderInfo => {
  switch (encoder) {
    case 'h264_nvenc':
      return { encoder, label: 'GPU 硬件加速 · NVIDIA NVENC', isHardware: true };
    case 'h264_amf':
      return { encoder, label: 'GPU 硬件加速 · AMD AMF', isHardware: true };
    case 'h264_qsv':
      return { encoder, label: 'GPU 硬件加速 · Intel QSV', isHardware: true };
    case 'h264_mf':
      return { encoder, label: 'GPU 硬件加速 · MediaFoundation', isHardware: true };
    case 'h264_videotoolbox':
      return { encoder, label: 'GPU 硬件加速 · Apple VideoToolbox', isHardware: true };
    default:
      return { encoder: 'libx264', label: 'CPU 软件编码 · x264', isHardware: false };
  }
};

/**
 * 各画质档位对应的目标码率、峰值码率、VBV 缓冲与 2 秒 GOP 参数（彻底杜绝恒定 QP 遇到胶片颗粒时体积飙升至 800MB）
 */
export interface VideoBitrateProfile {
  /**
   * 目标平均码率（kbps）
   */
  targetKbps: number;

  /**
   * VBR 峰值上限码率（kbps）
   */
  maxKbps: number;

  /**
   * VBV 码率缓冲窗口（kbps）
   */
  bufKbps: number;

  /**
   * 关键帧间隔（约 2 秒，兼顾压缩率与抖音/B 站拖动解码兼容性）
   */
  gopFrames: number;
}

/**
 * 将 CPU libx264 画质档位映射为高效预设与 CRF 值（配合 VBV 峰值上限在视觉无损前提下严控体积）
 */
export const resolveVideoQualityFlags = (quality: ExportQualityPreset): { preset: string; crf: string } => {
  if (quality === 'master') {
    return { preset: 'medium', crf: '16' };
  }
  if (quality === 'standard') {
    return { preset: 'superfast', crf: '22' };
  }
  return { preset: 'veryfast', crf: '19' };
};

/**
 * 按画质档位与目标帧率计算贴合抖音 / B 站 / YouTube 1080p 甜点区的 VBR 控码配置
 *
 * @param quality 导出画质档位
 * @param fps 目标输出帧率
 */
export const resolveVideoBitrateProfile = (quality: ExportQualityPreset, fps = 30): VideoBitrateProfile => {
  const safeFps = Math.min(60, Math.max(15, Math.round(Number.isFinite(fps) ? fps : 30)));
  const isHighFps = safeFps > 36;
  const gopFrames = Math.max(30, safeFps * 2);

  if (quality === 'master') {
    return isHighFps
      ? { targetKbps: 18_000, maxKbps: 26_000, bufKbps: 36_000, gopFrames }
      : { targetKbps: 14_000, maxKbps: 20_000, bufKbps: 28_000, gopFrames };
  }

  if (quality === 'standard') {
    return isHighFps
      ? { targetKbps: 6_000, maxKbps: 9_000, bufKbps: 12_000, gopFrames }
      : { targetKbps: 4_500, maxKbps: 6_500, bufKbps: 9_000, gopFrames };
  }

  return isHighFps
    ? { targetKbps: 11_000, maxKbps: 16_000, bufKbps: 22_000, gopFrames }
    : { targetKbps: 8_000, maxKbps: 12_000, bufKbps: 16_000, gopFrames };
};

/**
 * 依据所选视频编码器、画质档位与帧率生成对应的 H.264 VBR 控码参数片段（同时供主进程硬件探测与正式导出复用，确保探测即生效）
 */
export const buildVideoEncoderArgs = (
  encoder: ExportVideoEncoderKind,
  quality: ExportQualityPreset,
  fps = 30
): string[] => {
  const profile = resolveVideoBitrateProfile(quality, fps);
  const targetRate = `${profile.targetKbps}k`;
  const maxRate = `${profile.maxKbps}k`;
  const bufSize = `${profile.bufKbps}k`;
  const gop = String(profile.gopFrames);

  if (encoder === 'h264_nvenc') {
    const preset = quality === 'master' ? 'p6' : quality === 'standard' ? 'p2' : 'p4';
    const cq = quality === 'master' ? '18' : quality === 'standard' ? '24' : '21';
    return [
      '-c:v',
      'h264_nvenc',
      '-preset',
      preset,
      '-rc',
      'vbr',
      '-cq',
      cq,
      '-b:v',
      targetRate,
      '-maxrate',
      maxRate,
      '-bufsize',
      bufSize,
      '-g',
      gop,
      '-pix_fmt',
      'yuv420p',
    ];
  }

  if (encoder === 'h264_amf') {
    const amfQuality = quality === 'master' ? 'quality' : quality === 'standard' ? 'speed' : 'balanced';
    return [
      '-c:v',
      'h264_amf',
      '-usage',
      'transcoding',
      '-quality',
      amfQuality,
      '-rc',
      'vbr_peak',
      '-b:v',
      targetRate,
      '-maxrate',
      maxRate,
      '-bufsize',
      bufSize,
      '-g',
      gop,
      '-pix_fmt',
      'yuv420p',
    ];
  }

  if (encoder === 'h264_qsv') {
    const preset = quality === 'master' ? 'medium' : quality === 'standard' ? 'veryfast' : 'fast';
    const globalQuality = quality === 'master' ? '18' : quality === 'standard' ? '24' : '21';
    return [
      '-c:v',
      'h264_qsv',
      '-preset',
      preset,
      '-global_quality',
      globalQuality,
      '-maxrate',
      maxRate,
      '-bufsize',
      bufSize,
      '-g',
      gop,
      '-pix_fmt',
      'yuv420p',
    ];
  }

  if (encoder === 'h264_mf') {
    return [
      '-c:v',
      'h264_mf',
      '-rate_control',
      'vbr',
      '-b:v',
      targetRate,
      '-maxrate',
      maxRate,
      '-bufsize',
      bufSize,
      '-g',
      gop,
      '-pix_fmt',
      'yuv420p',
    ];
  }

  if (encoder === 'h264_videotoolbox') {
    return [
      '-c:v',
      'h264_videotoolbox',
      '-b:v',
      targetRate,
      '-maxrate',
      maxRate,
      '-bufsize',
      bufSize,
      '-g',
      gop,
      '-pix_fmt',
      'yuv420p',
    ];
  }

  const { preset, crf } = resolveVideoQualityFlags(quality);
  return [
    '-c:v',
    'libx264',
    '-preset',
    preset,
    '-crf',
    crf,
    '-maxrate',
    maxRate,
    '-bufsize',
    bufSize,
    '-g',
    gop,
    '-pix_fmt',
    'yuv420p',
  ];
};

/**
 * 构造确定性 FFmpeg 子进程参数数组（支持 yuv420p / rgba 原始流 + GPU 硬件编码 / CPU x264 → 全平台兼容 MP4）
 *
 * @param input FFmpeg 导出参数配置
 */
export const buildFfmpegExportArgs = (input: BuildFfmpegExportArgsInput): string[] => {
  const width = Math.max(2, Math.floor(input.width / 2) * 2);
  const height = Math.max(2, Math.floor(input.height / 2) * 2);
  const fps = Math.min(60, Math.max(15, Math.round(input.fps)));
  const pixelFormat: ExportPixelFormat = input.pixelFormat === 'yuv420p' ? 'yuv420p' : 'rgba';
  const encoder: ExportVideoEncoderKind = input.videoEncoder ?? 'libx264';

  const args: string[] = [
    '-y',
    '-hide_banner',
    '-loglevel',
    'error',
    '-f',
    'rawvideo',
    '-pixel_format',
    pixelFormat,
    '-video_size',
    `${width}x${height}`,
    '-framerate',
    String(fps),
    '-i',
    'pipe:0',
  ];

  const hasAudio = input.audioMode !== 'none' && Boolean(input.audioInputPath);
  if (hasAudio && input.audioInputPath) {
    if (input.audioMode === 'source-file') {
      const trimStart = Math.max(0, input.trimStartSec ?? 0);
      if (trimStart > 0.01) {
        args.push('-ss', trimStart.toFixed(3));
      }
      const clipDuration = Math.max(0, input.clipDurationSec ?? 0);
      if (clipDuration > 0.1) {
        args.push('-t', clipDuration.toFixed(3));
      }
    }

    args.push('-i', input.audioInputPath);
  }

  args.push('-map', '0:v:0');
  if (hasAudio) {
    args.push('-map', '1:a:0');
  }

  // 视频编码：H.264 VBR 峰值控码 + yuv420p + 2 秒 GOP + faststart，兼容抖音、B 站、小红书与系统播放器
  args.push(...buildVideoEncoderArgs(encoder, input.quality, fps), '-color_range', 'tv', '-movflags', '+faststart');

  if (hasAudio) {
    if (input.audioMode === 'source-file') {
      const filters: string[] = [];
      const fxPreset: MusicAudioFxPreset = input.fxPreset ?? (input.enable8D ? '8d-orbit' : 'off');
      const intensity = Math.min(1, Math.max(0, input.fxIntensity ?? 0.7));
      const rate = fxPreset === 'slowed-reverb' ? Math.min(0.94, Math.max(0.78, input.playbackRate ?? 0.86)) : 1;

      if (fxPreset === '8d-orbit') {
        const hz = Math.min(1.0, Math.max(0.04, input.panSpeedHz ?? 0.16));
        const amount = Math.min(0.95, Math.max(0.3, 0.4 + intensity * 0.52));
        filters.push(`apulsator=mode=sine:hz=${hz.toFixed(3)}:amount=${amount.toFixed(2)}`);
      } else if (fxPreset === 'concert-hall') {
        const decay = (0.3 + intensity * 0.35).toFixed(2);
        filters.push(`aecho=0.82:0.76:65|130:${decay}|${(Number(decay) * 0.75).toFixed(2)}`);
      } else if (fxPreset === 'lofi-vinyl') {
        const cutoff = Math.round(12000 - intensity * 7800);
        filters.push(`highpass=f=180,lowpass=f=${cutoff}`);
      } else if (fxPreset === 'slowed-reverb') {
        const slowedSampleRate = Math.round(44100 * rate);
        const decay = (0.35 + intensity * 0.38).toFixed(2);
        filters.push(
          `asetrate=${slowedSampleRate},aresample=44100,aecho=0.8:0.82:90|180:${decay}|${(Number(decay) * 0.72).toFixed(2)}`
        );
      } else if (fxPreset === 'muffled-room') {
        const cutoff = Math.round(2200 - intensity * 1550);
        filters.push(`bass=g=${(3 + intensity * 3).toFixed(1)}:f=110,lowpass=f=${cutoff}`);
      } else if (fxPreset === 'bass-boost') {
        filters.push(`bass=g=${(3 + intensity * 7).toFixed(1)}:f=82,alimiter=limit=0.95`);
      }

      const effectiveClipLen = Math.max(0.5, (input.clipDurationSec ?? 0) / rate);
      const maxFade = effectiveClipLen * 0.35;
      const fadeIn = Math.min(maxFade, Math.max(0, input.fadeInSec ?? 0));
      const fadeOut = Math.min(maxFade, Math.max(0, input.fadeOutSec ?? 0));
      if (fadeIn > 0.05) {
        filters.push(`afade=t=in:st=0:d=${fadeIn.toFixed(3)}`);
      }
      if (fadeOut > 0.05 && effectiveClipLen > fadeOut) {
        const fadeOutStart = Math.max(0, effectiveClipLen - fadeOut);
        filters.push(`afade=t=out:st=${fadeOutStart.toFixed(3)}:d=${fadeOut.toFixed(3)}`);
      }
      if (filters.length > 0) {
        args.push('-af', filters.join(','));
      }
    }

    args.push('-c:a', 'aac', '-b:a', '192k', '-ar', '44100', '-ac', '2', '-shortest');
  } else {
    args.push('-an');
  }

  args.push(input.outputPath);
  return args;
};
