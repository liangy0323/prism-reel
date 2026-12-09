import type { MusicVisualScene } from '@prism-reel/shared';

import { ForegroundCanvasRenderer } from './canvas2d/foreground-renderer';
import { resolveStageResolution } from './types';
import type { EngineAudioFrame, ForegroundOverlayContext } from './types';
import { WebGLShaderRenderer } from './webgl/shader-renderer';
import type { ShaderCompileResult } from './webgl/shader-renderer';

/**
 * 音乐视效统一确定性双层渲染内核
 *
 * 严格遵循 `.rules/render-engine.md` 的核心契约：
 * - 唯一真入口为 `renderAt(timeSec, audioFrame, scene, overlay)`；
 * - 背景由 WebGL2 GLSL 300 es 着色器驱动，前景由 HiDPI Canvas 2D 托管；
 * - 100% 纯 TypeScript，零 Vue / Pinia / Electron 依赖，可直接服务实时 60fps 舞台与未来离线导出。
 */
export class MusicVisualEngine {
  private readonly bgRenderer: WebGLShaderRenderer;
  private readonly fgRenderer: ForegroundCanvasRenderer;
  private isDisposed = false;

  /**
   * 绑定舞台背景 WebGL2 画布与透明前景 Canvas 2D 画布
   *
   * @param bgCanvas WebGL2 背景画布
   * @param fgCanvas HiDPI 前景排版与歌词画布
   * @param preserveDrawingBuffer 若需同步对背景画布执行像素读取/截帧，可传 true
   */
  public constructor(bgCanvas: HTMLCanvasElement, fgCanvas: HTMLCanvasElement, preserveDrawingBuffer = false) {
    this.bgRenderer = new WebGLShaderRenderer(bgCanvas, preserveDrawingBuffer);
    this.fgRenderer = new ForegroundCanvasRenderer(fgCanvas);
  }

  /**
   * 返回 WebGL2 背景管线是否初始化成功
   */
  public get isWebGLSupported(): boolean {
    return this.bgRenderer.isSupported;
  }

  /**
   * 编译校验自定义 GLSL 300 es 片段着色器（供 AI 视觉导演自检修复闭环使用）
   *
   * @param fragmentSource GLSL 300 es 片段着色器源码
   */
  public compileCustomShader(fragmentSource: string): ShaderCompileResult {
    return this.bgRenderer.compileProgram('custom', fragmentSource);
  }

  /**
   * 确定性渲染指定时间点的完整双层音乐视效画面
   *
   * @param timeSec 当前渲染时刻（秒）
   * @param audioFrame 当前帧音频能量、32 段频谱与 8D 方位特征
   * @param scene 当前场景视觉参数快照
   * @param overlay 前景曲目文案、频道印记、8D 开关与单语歌词快照
   * @param devicePixelRatio 宿主设备像素比，用于提升前景文字锐利度
   */
  public renderAt(
    timeSec: number,
    audioFrame: EngineAudioFrame,
    scene: MusicVisualScene,
    overlay: ForegroundOverlayContext,
    devicePixelRatio = 2
  ): boolean {
    if (this.isDisposed) {
      return false;
    }

    const size = resolveStageResolution(scene.aspectRatio, devicePixelRatio);
    const bgRendered = this.bgRenderer.renderFrame(scene, timeSec, audioFrame, size.bgWidth, size.bgHeight);
    const fgRendered = this.fgRenderer.renderFrame(
      timeSec,
      audioFrame,
      scene,
      overlay,
      size.fgWidth,
      size.fgHeight,
      size.pixelRatio
    );

    return bgRendered || fgRendered;
  }

  /**
   * 释放双层渲染器持有的全部 WebGL2 与 Canvas 资源
   */
  public dispose(): void {
    if (this.isDisposed) {
      return;
    }
    this.isDisposed = true;
    this.bgRenderer.dispose();
    this.fgRenderer.dispose();
  }
}
