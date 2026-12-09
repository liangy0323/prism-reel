import type { MusicVisualScene } from '@prism-reel/shared';

import { ForegroundCanvasRenderer } from '../canvas2d/foreground-renderer';
import type { EngineAudioFrame, ExportCanvasDimensions, ForegroundOverlayContext } from '../types';
import { WebGLShaderRenderer } from '../webgl/shader-renderer';

/**
 * 纯 TS 离屏双层高清视频帧合成器（仅供离线确定性 MP4 导出使用）
 *
 * 独立于主舞台的实时预览画布运行，导出期间互不干扰，且自动排除 DOM 安全区参考线：
 * 1. 全分辨率离屏 WebGL2 着色器背景（`preserveDrawingBuffer: true`）；
 * 2. 1:1 逻辑比例对齐的 HiDPI 前景排版、黑胶/声场光轨与单语歌词；
 * 3. 在 2D 合成画布合并并提取原生 RGBA `ArrayBuffer`，直接通过 `MessagePort` Transferable 零拷贝送往主进程 FFmpeg。
 */
export class OffscreenMusicCompositor {
  private readonly bgCanvas: HTMLCanvasElement;
  private readonly fgCanvas: HTMLCanvasElement;
  private readonly compositeCanvas: HTMLCanvasElement;
  private readonly compositeCtx: CanvasRenderingContext2D | null;
  private readonly bgRenderer: WebGLShaderRenderer;
  private readonly fgRenderer: ForegroundCanvasRenderer;
  private isDisposed = false;

  /**
   * 创建独立的离屏双层合成管线
   */
  public constructor() {
    this.bgCanvas = document.createElement('canvas');
    this.fgCanvas = document.createElement('canvas');
    this.compositeCanvas = document.createElement('canvas');
    this.compositeCtx = this.compositeCanvas.getContext('2d', {
      alpha: false,
      willReadFrequently: true,
    });
    this.bgRenderer = new WebGLShaderRenderer(this.bgCanvas, true);
    this.fgRenderer = new ForegroundCanvasRenderer(this.fgCanvas);
  }

  /**
   * 返回离屏合成管线是否就绪（含 WebGL2 背景与 2D 合成上下文）
   */
  public get isReady(): boolean {
    return !this.isDisposed && this.compositeCtx !== null && this.bgRenderer.isSupported && this.fgRenderer.isSupported;
  }

  /**
   * 确定性渲染并合成指定时刻的整帧高清 RGBA 像素缓冲区（返回可零拷贝转移的 ArrayBuffer）
   *
   * @param timeSec 当前帧时间戳（秒）
   * @param audioFrame 当前帧确定性音频频谱、能量与 8D 方位特征
   * @param scene 场景视觉配置快照
   * @param overlay 前景文案、频道印记与单语歌词快照
   * @param dims 导出目标像素与逻辑倍率尺寸
   */
  public renderRgbaFrame(
    timeSec: number,
    audioFrame: EngineAudioFrame,
    scene: MusicVisualScene,
    overlay: ForegroundOverlayContext,
    dims: ExportCanvasDimensions
  ): ArrayBuffer {
    const ctx = this.compositeCtx;
    if (!ctx || this.isDisposed) {
      throw new Error('离屏视频帧合成器已释放或不可用。');
    }

    if (this.compositeCanvas.width !== dims.width || this.compositeCanvas.height !== dims.height) {
      this.compositeCanvas.width = dims.width;
      this.compositeCanvas.height = dims.height;
    }

    this.bgRenderer.renderFrame(scene, timeSec, audioFrame, dims.width, dims.height);
    this.fgRenderer.renderFrame(
      timeSec,
      audioFrame,
      scene,
      overlay,
      dims.logicalWidth,
      dims.logicalHeight,
      dims.pixelRatio
    );

    ctx.fillStyle = scene.palette.bg || '#05080f';
    ctx.fillRect(0, 0, dims.width, dims.height);
    ctx.drawImage(this.bgCanvas, 0, 0, dims.width, dims.height);
    ctx.drawImage(this.fgCanvas, 0, 0, dims.width, dims.height);

    const imageData = ctx.getImageData(0, 0, dims.width, dims.height);
    return imageData.data.buffer;
  }

  /**
   * 释放离屏 WebGL2 上下文与全部临时画布显存
   */
  public dispose(): void {
    if (this.isDisposed) {
      return;
    }
    this.isDisposed = true;
    this.bgRenderer.dispose();
    this.fgRenderer.dispose();
    this.bgCanvas.width = 0;
    this.bgCanvas.height = 0;
    this.fgCanvas.width = 0;
    this.fgCanvas.height = 0;
    this.compositeCanvas.width = 0;
    this.compositeCanvas.height = 0;
  }
}
