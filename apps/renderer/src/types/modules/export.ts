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
