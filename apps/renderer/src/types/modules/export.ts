import type {
  AudioTrimRange,
  ExportPixelFormat,
  ExportQualityPreset,
  ExportResolutionPreset,
  ExportVideoEncoderInfo,
  MusicAudioFxPreset,
  MusicVisualScene,
} from '@prism-reel/shared';

import type { AnalyzedAudioTrack } from './audio';
import type { ForegroundOverlayContext } from './rendering';

/**
 * 离线导出双层画布目标物理尺寸与前景逻辑倍率配置
 */
export interface ExportCanvasDimensions {
  /**
   * 最终输出视频物理像素宽度（偶数，兼容 yuv420p）
   */
  width: number;

  /**
   * 最终输出视频物理像素高度（偶数，兼容 yuv420p）
   */
  height: number;

  /**
   * 与实时舞台严格一致的前景逻辑宽度，确保导出字号、边距与预览 1:1 对齐
   */
  logicalWidth: number;

  /**
   * 与实时舞台严格一致的前景逻辑高度
   */
  logicalHeight: number;

  /**
   * 前景 Canvas 2D 渲染倍率（等于 width / logicalWidth）
   */
  pixelRatio: number;
}

export interface CompiledYuvPackProgram {
  program: WebGLProgram;
  uBgTex: WebGLUniformLocation | null;
  uFgTex: WebGLUniformLocation | null;
  uVideoSize: WebGLUniformLocation | null;
}

/**
 * 离屏管线产出的已就绪单帧原始像素载荷
 */
export interface CompletedExportFrame {
  seq: number;
  buffer: ArrayBuffer;
}

/**
 * WebGL2 打包 YUV420p (I420) 离屏目标尺寸描述符
 */
export interface Yuv420PackDimensions {
  /**
   * 打包后 RGBA8 FBO 宽度（`width / 4`，每 texel 携带 4 个连续单通道字节）
   */
  packWidth: number;

  /**
   * 打包后 RGBA8 FBO 高度（`height * 3 / 2`：前 `height` 行为 Y，接着 `height/4` 行为 U，最后 `height/4` 行为 V）
   */
  packHeight: number;

  /**
   * 最终单帧原始 YUV420p 字节数（`width * height * 1.5`，较 RGBA 节省 62.5% 带宽）
   */
  byteLength: number;
}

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
