import { extname } from 'node:path';
import type { ExportAudioSourceMode, ExportQualityPreset } from '@prism-reel/shared';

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
 * 将画质档位映射为 H.264 编码预设与 CRF 值，兼顾桌面端导出速度与高码率观感
 */
export const resolveVideoQualityFlags = (quality: ExportQualityPreset): { preset: string; crf: string } => {
  if (quality === 'master') {
    return { preset: 'slow', crf: '15' };
  }
  if (quality === 'standard') {
    return { preset: 'veryfast', crf: '21' };
  }
  return { preset: 'fast', crf: '18' };
};

/**
 * 构造确定性 FFmpeg 子进程参数数组（原始 RGBA stdin 管道 + 可选音频混流 → 全平台兼容 yuv420p MP4）
 *
 * @param input FFmpeg 导出参数配置
 */
export const buildFfmpegExportArgs = (input: BuildFfmpegExportArgsInput): string[] => {
  const width = Math.max(2, Math.floor(input.width / 2) * 2);
  const height = Math.max(2, Math.floor(input.height / 2) * 2);
  const fps = Math.min(60, Math.max(15, Math.round(input.fps)));
  const { preset, crf } = resolveVideoQualityFlags(input.quality);

  const args: string[] = [
    '-y',
    '-hide_banner',
    '-loglevel',
    'error',
    '-f',
    'rawvideo',
    '-pixel_format',
    'rgba',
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

  // 视频编码：H.264 High + yuv420p，兼容抖音、B 站、小红书、微信与系统播放器
  args.push(
    '-c:v',
    'libx264',
    '-preset',
    preset,
    '-crf',
    crf,
    '-pix_fmt',
    'yuv420p',
    '-color_range',
    'tv',
    '-movflags',
    '+faststart'
  );

  if (hasAudio) {
    if (input.audioMode === 'source-file') {
      const filters: string[] = [];
      if (input.enable8D) {
        const hz = Math.min(1.0, Math.max(0.04, input.panSpeedHz ?? 0.16));
        filters.push(`apulsator=mode=sine:hz=${hz.toFixed(3)}:amount=0.82`);
      }
      const clipLen = Math.max(0.5, input.clipDurationSec ?? 0);
      const maxFade = clipLen * 0.35;
      const fadeIn = Math.min(maxFade, Math.max(0, input.fadeInSec ?? 0));
      const fadeOut = Math.min(maxFade, Math.max(0, input.fadeOutSec ?? 0));
      if (fadeIn > 0.05) {
        filters.push(`afade=t=in:st=0:d=${fadeIn.toFixed(3)}`);
      }
      if (fadeOut > 0.05 && clipLen > fadeOut) {
        const fadeOutStart = Math.max(0, clipLen - fadeOut);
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
