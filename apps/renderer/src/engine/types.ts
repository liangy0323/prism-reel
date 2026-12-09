import type { AspectRatio, ExportResolutionPreset, LyricLine } from '@prism-reel/shared';

import type { ShaderAudioSample } from './webgl/shader-renderer';

/**
 * 同时兼容 Canvas 2D `drawImage` 与 WebGL2 `texImage2D` 的位图封面源类型
 */
export type CoverImageSource = HTMLImageElement | HTMLCanvasElement | ImageBitmap;

/**
 * 确定性单帧音频特征，同时驱动 WebGL2 背景着色器与 HiDPI Canvas 2D 前景动效
 */
export interface EngineAudioFrame extends ShaderAudioSample {
  /**
   * 32 段归一化频谱能量数组（每段范围 0~1），供声场光轨等前景视觉实时读取
   */
  spectrum: readonly number[];

  /**
   * 当前时间点所在的音频/预览总时长（秒）
   */
  durationSec: number;

  /**
   * 当前生效的裁剪起点（秒）
   */
  trimStartSec: number;

  /**
   * 当前生效的裁剪终点（秒）
   */
  trimEndSec: number;
}

/**
 * 渲染在前景画布上的文案、歌词与声场状态快照（全部为纯数据普通对象）
 */
export interface ForegroundOverlayContext {
  /**
   * 画面主标题（优先曲目名，缺省回退项目名）
   */
  trackTitle: string;

  /**
   * 歌手或创作者副标题
   */
  artist: string;

  /**
   * 可选左上角创作者频道印记或连载集数
   */
  channelWatermark: string;

  /**
   * 是否开启 8D 环绕声场指示轨
   */
  enable8D: boolean;

  /**
   * 可选副标题声场标识文案（如 `8D 环绕声场` / `Slowed + Reverb` / `Live 场馆声场`，空串不显示）
   */
  audioFxLabel?: string;

  /**
   * 已按时间升序排列的单语同步歌词数组
   */
  lyrics: readonly LyricLine[];

  /**
   * 可选已解码的智能封面位图源（仅在用户开启智能封面融合后传入，供前景卡片与液态封面背景共用）
   */
  coverImage?: CoverImageSource | null;
}

/**
 * 某一确定时刻的同步歌词滚动与逐字流光扫色状态（纯函数解析，零帧间累加状态）
 */
export interface LyricTimelineState {
  /**
   * 当前生效歌词行索引；尚未进入第一句或无歌词时为 -1
   */
  activeIndex: number;

  /**
   * 经过确定性弹簧缓动计算后的连续滚动行索引，支持任意时刻跳转与离线步进导出
   */
  displayIndex: number;

  /**
   * 当前句进入后的归一化入场过渡进度（0~1）
   */
  transitionProgress: number;

  /**
   * 当前句的逐字/智能流光扫色归一化进度（0~1），同时驱动真逐字 LRC 与普通逐行 LRC
   */
  lineProgress: number;

  /**
   * 当前句估算或真实演唱时长（秒）
   */
  lineDurationSec: number;
}

/**
 * 杂志潮流爆发排版（editorial-kinetic）对单句歌词的语义层级拆分结果
 */
export interface EditorialLyricPhrases {
  /**
   * 上层铺垫短语（短句爆发时可为空串）
   */
  lead: string;

  /**
   * 主视觉高潮大字短语
   */
  hero: string;
}

/**
 * 双层舞台画布渲染尺寸配置
 */
export interface StageRenderResolution {
  /**
   * 背景 WebGL2 画布像素宽度
   */
  bgWidth: number;

  /**
   * 背景 WebGL2 画布像素高度
   */
  bgHeight: number;

  /**
   * 前景 Canvas 2D 逻辑宽度
   */
  fgWidth: number;

  /**
   * 前景 Canvas 2D 逻辑高度
   */
  fgHeight: number;

  /**
   * 前景 Canvas 2D 高分屏倍率（上限 2，兼顾文字锐利度与合成性能）
   */
  pixelRatio: number;
}

/**
 * 按画幅比例推导 WebGL2 背景与 HiDPI 前景的标准预览分辨率
 *
 * @param aspectRatio 当前场景画幅比例
 * @param devicePixelRatio 宿主设备像素比，默认 2
 */
export const resolveStageResolution = (aspectRatio: AspectRatio, devicePixelRatio = 2): StageRenderResolution => {
  const pixelRatio = Math.min(Math.max(Number.isFinite(devicePixelRatio) ? devicePixelRatio : 1, 1), 2);

  if (aspectRatio === '9:16') {
    return {
      bgWidth: 540,
      bgHeight: 960,
      fgWidth: 540,
      fgHeight: 960,
      pixelRatio,
    };
  }

  if (aspectRatio === '1:1') {
    return {
      bgWidth: 720,
      bgHeight: 720,
      fgWidth: 720,
      fgHeight: 720,
      pixelRatio,
    };
  }

  return {
    bgWidth: 960,
    bgHeight: 540,
    fgWidth: 960,
    fgHeight: 540,
    pixelRatio,
  };
};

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
 * 根据画幅比例与分辨率档位计算像素级对齐的导出双层尺寸
 *
 * @param aspectRatio 当前场景画幅比例
 * @param resolution 导出分辨率档位（720p 或 1080p）
 */
export const resolveExportDimensions = (
  aspectRatio: AspectRatio,
  resolution: ExportResolutionPreset = '1080p'
): ExportCanvasDimensions => {
  const is720p = resolution === '720p';

  if (aspectRatio === '9:16') {
    const width = is720p ? 720 : 1080;
    const height = is720p ? 1280 : 1920;
    return {
      width,
      height,
      logicalWidth: 540,
      logicalHeight: 960,
      pixelRatio: width / 540,
    };
  }

  if (aspectRatio === '1:1') {
    const size = is720p ? 720 : 1080;
    return {
      width: size,
      height: size,
      logicalWidth: 720,
      logicalHeight: 720,
      pixelRatio: size / 720,
    };
  }

  const width = is720p ? 1280 : 1920;
  const height = is720p ? 720 : 1080;
  return {
    width,
    height,
    logicalWidth: 960,
    logicalHeight: 540,
    pixelRatio: width / 960,
  };
};
