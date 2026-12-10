import type {
  AudioTrimRange,
  ExportAudioOptions,
  ExportPixelFormat,
  ExportQualityPreset,
  ExportResolutionPreset,
  ExportStartOptions,
  ExportVideoEncoderInfo,
  MusicAudioFxPreset,
  MusicVisualScene,
} from '@prism-reel/shared';

import type { AnalyzedAudioTrack } from './audio';
import type { ForegroundOverlayContext } from './rendering';

/**
 * 为导出传输层提供一帧像素数据。调用方持有渲染资源，传输层确保有信用额度后才请求下一帧。
 *
 * @param frameIndex 从零起算的输出帧序号。
 * @param timeSec 相对于导出起点的输出时间。
 * @returns 符合协商像素格式的二进制帧。
 */
export type FrameProducer = (frameIndex: number, timeSec: number) => Promise<ArrayBuffer>;

/**
 * MP4 传输层的输入契约，供工坊提供各自的画面和音轨。
 */
export interface Mp4ExportOptions {
  /**
   * 主进程编码参数。音轨在启动编码前由 prepareAudio 提供。
   */
  start: Omit<ExportStartOptions, 'audio'>;
  /**
   * 按输出时间生产原始像素帧。
   */
  produceFrame: FrameProducer;
  /**
   * 可选的音轨准备步骤。无此回调时导出纯画面。
   */
  prepareAudio?: (signal: AbortSignal) => Promise<{
    /**
     * 主进程用于选取导出音轨的参数。
     */
    audio: ExportAudioOptions;
    /**
     * 音轨准备过程中产生的降级提示，供进度和结果界面展示。
     */
    notice?: string;
  }>;
  /**
   * 限频报告渲染、编码及封装进度。
   */
  onProgress?: (progress: ExportProgressSnapshot) => void;
}

/**
 * 工坊提供给通用导出弹窗的音轨摘要。无音轨时省略整个摘要。
 */
export interface ExportDialogAudioSummary {
  /**
   * 处理速度变化后实际输出的时长。
   */
  durationSec: number;
  /**
   * 源时间区间及其与输出时长的关系，供用户核对剪辑范围。
   */
  rangeLabel: string;
  /**
   * 导出将应用的音效与淡入淡出说明。
   */
  summaryLabel: string;
  /**
   * 离线准备音轨时显示的进度提示。
   */
  preparingLabel: string;
}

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

/**
 * 离屏合成器缓存的 I420 打包程序及其输入位置。
 */
export interface CompiledYuvPackProgram {
  /**
   * 将背景和前景像素合成并打包为 YUV 的程序对象。
   */
  program: WebGLProgram;
  /**
   * 背景画布纹理采样器的 uniform 位置。
   */
  uBgTex: WebGLUniformLocation | null;
  /**
   * 前景画布纹理采样器的 uniform 位置。
   */
  uFgTex: WebGLUniformLocation | null;
  /**
   * 视频输出尺寸的 uniform 位置，用于计算各平面的采样坐标。
   */
  uVideoSize: WebGLUniformLocation | null;
}

/**
 * 离屏管线产出的已就绪单帧原始像素载荷
 */
export interface CompletedExportFrame {
  /**
   * 从零起算的输出帧序号，用于按时间顺序发送帧。
   */
  seq: number;
  /**
   * 符合当前导出像素格式、可转移到主进程的帧数据。
   */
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
 * 导出阶段。preparing-audio 准备音轨，encoding 渲染和编码，finalizing 封装文件，done 表示文件已完成。
 */
export type ExportRunPhase = 'preparing-audio' | 'encoding' | 'finalizing' | 'done';

/**
 * 实时导出进度快照（节流回传给 Vue UI 进度条与预估耗时）
 */
export interface ExportProgressSnapshot {
  /**
   * 当前导出阶段，用于选择进度说明。
   */
  phase: ExportRunPhase;
  /**
   * 渲染端已经生成的帧数。
   */
  renderedFrames: number;
  /**
   * 主进程报告已编码的帧数。
   */
  encodedFrames: number;
  /**
   * 本次导出计划写入的总帧数。
   */
  totalFrames: number;
  /**
   * 提供给界面进度条的完成百分比，范围为 0 至 100。
   */
  percent: number;
  /**
   * 从导出开始到本次进度采样经过的秒数。
   */
  elapsedSec: number;
  /**
   * 根据编码速率推算的剩余秒数，暂不可估算时为空。
   */
  etaSec: number | null;
  /**
   * 当前平均编码速率，单位为帧每秒。
   */
  fpsAchieved: number;
  /**
   * 主进程选用的编码器，协商完成后提供。
   */
  encoder?: ExportVideoEncoderInfo;
  /**
   * 传输使用的原始像素格式，协商完成后提供。
   */
  pixelFormat?: ExportPixelFormat;
  /**
   * 音轨降级时展示的提示。
   */
  audioNotice?: string;
}

/**
 * 单次 MP4 导出完成结果
 */
export interface ExportRunResult {
  /**
   * 主进程成功写入的本地 MP4 文件路径。
   */
  outputPath: string;
  /**
   * 输出视频的时长，单位为毫秒。
   */
  durationMs: number;
  /**
   * 完成封装后文件的字节数。
   */
  fileSizeBytes: number;
  /**
   * 本次导出写入的视频帧数。
   */
  totalFrames: number;
  /**
   * 输出视频的物理像素宽度。
   */
  width: number;
  /**
   * 输出视频的物理像素高度。
   */
  height: number;
  /**
   * 输出视频每秒播放的帧数。
   */
  fps: number;
  /**
   * 完成任务使用的编码器，供界面汇报硬件或软件编码方式。
   */
  encoder?: ExportVideoEncoderInfo;
  /**
   * 任务实际传输给主进程的像素格式。
   */
  pixelFormat?: ExportPixelFormat;
  /**
   * 音轨降级时随结果返回的提示。
   */
  audioNotice?: string;
}

/**
 * 渲染端导出音轨封装预判结果（在分配 OfflineAudioContext 大缓冲前提前规避超限静音风险）
 */
export type ExportAudioPlan =
  | {
      /**
       * 将解码后的音频离线处理为 WAV，保留预览使用的声场。
       */
      strategy: 'rendered-wav';
      /**
       * 预估生成的 WAV 大小，单位为字节。
       */
      estimatedWavBytes: number;
      /**
       * 完整保留音效时无需向用户提示降级。
       */
      notice: '';
    }
  | {
      /**
       * 无法生成 WAV 时由 FFmpeg 直接读取本地源音频。
       */
      strategy: 'source-file';
      /**
       * 原定离线生成 WAV 的预估字节数，用于解释切换原因。
       */
      estimatedWavBytes: number;
      /**
       * 提示改用源音频及预览音效可能不会保留。
       */
      notice: string;
    }
  | {
      /**
       * 项目没有音轨，导出仅含画面的 MP4。
       */
      strategy: 'none';
      /**
       * 纯视觉任务不会分配 WAV 缓冲。
       */
      estimatedWavBytes: 0;
      /**
       * 项目本身没有音轨时无需提示降级。
       */
      notice: '';
    }
  | {
      /**
       * 项目需要音轨，但 WAV 和源文件都无法提供，停止任务以避免意外输出静音成片。
       */
      strategy: 'error';
      /**
       * 尝试准备的 WAV 预估字节数，供诊断内存限制。
       */
      estimatedWavBytes: number;
      /**
       * 告知用户音轨无法准备的原因。
       */
      reason: string;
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
   * 可选项目 ID（当场景引用受控背景图片资产且尚未预解码时按需经主进程 IPC 读取）
   */
  projectId?: string;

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
  /**
   * 需要应用的声场预设，与实时预览共用取值。
   */
  fxPreset?: MusicAudioFxPreset;
  /**
   * 预设音效的强弱，用于还原预览时的混合参数。
   */
  fxIntensity?: number;
  /**
   * 导出轨道相对于源音频的播放倍率。
   */
  playbackRate?: number;
  /**
   * 环绕声相位每秒循环次数。
   */
  panSpeedHz: number;
  /**
   * 应用于导出轨道的混响混合比例。
   */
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
