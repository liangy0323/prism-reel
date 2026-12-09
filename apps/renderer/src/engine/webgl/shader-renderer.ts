import type { MusicTransitionStyle, MusicVisualScene } from '@prism-reel/shared';

import { hexToRgb01 } from './color';
import { computeTransitionBlend, isPostFxActive, POST_FX_FRAGMENT_SHADER, resolvePostFxConfig } from './post-fx';
import { BUILTIN_FRAGMENT_SHADERS, FULLSCREEN_VERTEX_SHADER } from './shaders';

/**
 * 单帧音频能量与声场特征，供确定性 renderAt(t) 与离屏封面截帧共用
 */
export interface ShaderAudioSample {
  /**
   * 低频鼓点能量（0~1）
   */
  bass: number;

  /**
   * 中频人声与旋律能量（0~1）
   */
  mid: number;

  /**
   * 高频泛音与细节能量（0~1）
   */
  high: number;

  /**
   * 当前帧鼓点瞬态冲击（0~1）
   */
  beat: number;

  /**
   * 8D 环绕左右方位（-1 左声道 ~ 1 右声道）
   */
  pan: number;
}

/**
 * 双着色器转场描述符（用于切景平滑溶解与 V2-5 整曲情绪分镜段落转场）
 */
export interface ShaderTransitionSpec {
  /**
   * 转场起始（前一个）场景快照
   */
  fromScene: MusicVisualScene;

  /**
   * 归一化转场进度（0 = 完全为 fromScene，1 = 完全为目标 scene）
   */
  progress: number;

  /**
   * 转场动效风格
   */
  style: MusicTransitionStyle;
}

/**
 * 单个编译完成的 WebGL2 场景着色器程序及全部 Uniform 句柄
 */
interface CompiledShaderProgram {
  program: WebGLProgram;
  fragmentSource: string;
  uRes: WebGLUniformLocation | null;
  uTime: WebGLUniformLocation | null;
  uBass: WebGLUniformLocation | null;
  uMid: WebGLUniformLocation | null;
  uHigh: WebGLUniformLocation | null;
  uBeat: WebGLUniformLocation | null;
  uPan: WebGLUniformLocation | null;
  uBright: WebGLUniformLocation | null;
  uC0: WebGLUniformLocation | null;
  uC1: WebGLUniformLocation | null;
  uC2: WebGLUniformLocation | null;
  uCoverTex: WebGLUniformLocation | null;
}

/**
 * Pass 2 统一电影后期与双着色器混合程序句柄
 */
interface CompiledPostFxProgram {
  program: WebGLProgram;
  uTexA: WebGLUniformLocation | null;
  uTexB: WebGLUniformLocation | null;
  uRes: WebGLUniformLocation | null;
  uTime: WebGLUniformLocation | null;
  uBass: WebGLUniformLocation | null;
  uBeat: WebGLUniformLocation | null;
  uPan: WebGLUniformLocation | null;
  uMix: WebGLUniformLocation | null;
  uTransFlash: WebGLUniformLocation | null;
  uTransZoom: WebGLUniformLocation | null;
  uBloom: WebGLUniformLocation | null;
  uGrain: WebGLUniformLocation | null;
  uChromatic: WebGLUniformLocation | null;
  uCameraPunch: WebGLUniformLocation | null;
}

/**
 * 离屏 FBO 颜色纹理渲染目标
 */
interface OffscreenRenderTarget {
  framebuffer: WebGLFramebuffer;
  texture: WebGLTexture;
  width: number;
  height: number;
}

/**
 * 自定义 GLSL 编译校验结果
 */
export interface ShaderCompileResult {
  /**
   * 是否成功通过编译与链接
   */
  ok: boolean;

  /**
   * 失败时返回的 GLSL 编译器诊断信息
   */
  error?: string;
}

/**
 * 静态截帧默认音频样本，确保起始页与模板缩略图呈现饱满光晕与层次
 */
export const DEFAULT_PREVIEW_AUDIO_SAMPLE: ShaderAudioSample = {
  bass: 0.36,
  mid: 0.28,
  high: 0.22,
  beat: 0.2,
  pan: 0.24,
};

/**
 * 纯 TS WebGL2 2-Pass FBO 电影级背景渲染器
 *
 * 严格遵循框架无关红线（零 Vue / Pinia / Electron 依赖），同时服务于：
 * 1. 起始页 6 套首发场景灵感与项目/模板真实 WebGL2 离屏截帧；
 * 2. 制作页实时 60fps 舞台背景渲染、自定义 GLSL 编译自检与双着色器平滑转场；
 * 3. 离线高清导出管线的确定性 `renderFrame(scene, timeSec, audio, width, height, transition)`；
 * 4. 当 `postFx.preset === 'clean'` 且无转场时自动走单 Pass 零 FBO 直出，有后期或转场时走 2-Pass FBO 电影后期管线。
 */
export class WebGLShaderRenderer {
  private readonly canvas: HTMLCanvasElement;
  private readonly gl: WebGL2RenderingContext | null;
  private vertexShader: WebGLShader | null = null;
  private vao: WebGLVertexArrayObject | null = null;
  private vertexBuffer: WebGLBuffer | null = null;
  private readonly programCache = new Map<string, CompiledShaderProgram>();
  private postFxProgram: CompiledPostFxProgram | null = null;
  private postFxCompileFailed = false;
  private targetA: OffscreenRenderTarget | null = null;
  private targetB: OffscreenRenderTarget | null = null;
  private targetOut: OffscreenRenderTarget | null = null;
  private isDisposed = false;

  /**
   * 绑定目标画布并初始化 WebGL2 全屏三角形几何管线
   *
   * @param canvas 目标渲染画布（支持可见舞台画布或离屏画布）
   * @param preserveDrawingBuffer 需要立即 `toDataURL` 或 `drawImage` 截帧的离屏画布可设为 true
   */
  public constructor(canvas: HTMLCanvasElement, preserveDrawingBuffer = false) {
    this.canvas = canvas;
    this.gl = canvas.getContext('webgl2', {
      antialias: false,
      alpha: false,
      depth: false,
      stencil: false,
      preserveDrawingBuffer,
      powerPreference: 'default',
    });

    if (this.gl) {
      this.initGeometry(this.gl);
    }
  }

  /**
   * 返回当前环境是否成功获得 WebGL2 上下文
   */
  public get isSupported(): boolean {
    return this.gl !== null && !this.isDisposed;
  }

  /**
   * 暴露底层 WebGL2 上下文（供离屏导出管线在同上下文内零拷贝合成与 YUV420p 打包复用）
   */
  public getContext(): WebGL2RenderingContext | null {
    return this.isDisposed ? null : this.gl;
  }

  /**
   * 暴露已编译的全屏三角形顶点着色器（供离屏 YUV420p 打包着色器复用）
   */
  public getVertexShader(): WebGLShader | null {
    return this.isDisposed ? null : this.vertexShader;
  }

  /**
   * 暴露已绑定的全屏三角形顶点数组对象
   */
  public getVertexArray(): WebGLVertexArrayObject | null {
    return this.isDisposed ? null : this.vao;
  }

  /**
   * 编译并缓存指定键名对应的片段着色器，支持自定义 GLSL 报错诊断
   *
   * @param key 缓存键名
   * @param fragmentSource GLSL 300 es 片段着色器源码
   */
  public compileProgram(key: string, fragmentSource: string): ShaderCompileResult {
    const gl = this.gl;
    if (!gl || !this.vertexShader || this.isDisposed) {
      return { ok: false, error: '当前渲染环境不支持 WebGL2。' };
    }

    const cached = this.programCache.get(key);
    if (cached && cached.fragmentSource === fragmentSource) {
      return { ok: true };
    }

    const fragmentShader = gl.createShader(gl.FRAGMENT_SHADER);
    if (!fragmentShader) {
      return { ok: false, error: '无法创建 WebGL2 片段着色器对象。' };
    }

    gl.shaderSource(fragmentShader, fragmentSource);
    gl.compileShader(fragmentShader);
    if (!gl.getShaderParameter(fragmentShader, gl.COMPILE_STATUS)) {
      const log = gl.getShaderInfoLog(fragmentShader) ?? '片段着色器编译失败。';
      gl.deleteShader(fragmentShader);
      return { ok: false, error: log.trim() };
    }

    const program = gl.createProgram();
    if (!program) {
      gl.deleteShader(fragmentShader);
      return { ok: false, error: '无法创建 WebGL2 着色器程序。' };
    }

    gl.attachShader(program, this.vertexShader);
    gl.attachShader(program, fragmentShader);
    gl.bindAttribLocation(program, 0, 'aPos');
    gl.linkProgram(program);
    gl.deleteShader(fragmentShader);

    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      const log = gl.getProgramInfoLog(program) ?? '着色器程序链接失败。';
      gl.deleteProgram(program);
      return { ok: false, error: log.trim() };
    }

    if (cached) {
      gl.deleteProgram(cached.program);
    }

    this.programCache.set(key, {
      program,
      fragmentSource,
      uRes: gl.getUniformLocation(program, 'uRes'),
      uTime: gl.getUniformLocation(program, 'uTime'),
      uBass: gl.getUniformLocation(program, 'uBass'),
      uMid: gl.getUniformLocation(program, 'uMid'),
      uHigh: gl.getUniformLocation(program, 'uHigh'),
      uBeat: gl.getUniformLocation(program, 'uBeat'),
      uPan: gl.getUniformLocation(program, 'uPan'),
      uBright: gl.getUniformLocation(program, 'uBright'),
      uC0: gl.getUniformLocation(program, 'uC0'),
      uC1: gl.getUniformLocation(program, 'uC1'),
      uC2: gl.getUniformLocation(program, 'uC2'),
      uCoverTex: gl.getUniformLocation(program, 'uCoverTex'),
    });

    return { ok: true };
  }

  /**
   * 确定性绘制单帧 WebGL2 背景画面（支持 2-Pass FBO 电影后期与双着色器交叉溶解转场）
   *
   * @param scene 当前目标场景配置
   * @param timeSec 确定性时间（秒）
   * @param audio 当前帧音频能量与声场采样
   * @param width 目标像素宽度
   * @param height 目标像素高度
   * @param transition 可选双着色器转场参数
   */
  public renderFrame(
    scene: MusicVisualScene,
    timeSec: number,
    audio: ShaderAudioSample,
    width: number,
    height: number,
    transition?: ShaderTransitionSpec | null,
    _coverImage?: TexImageSource | null
  ): boolean {
    const gl = this.gl;
    if (!gl || this.isDisposed || width <= 0 || height <= 0) {
      return false;
    }

    if (this.canvas.width !== width || this.canvas.height !== height) {
      this.canvas.width = width;
      this.canvas.height = height;
    }

    return this.renderSceneToFramebuffer(gl, null, scene, timeSec, audio, width, height, transition);
  }

  /**
   * 确定性绘制指定时刻的背景画面到离屏 VRAM 纹理（供高速导出管线直接在 GPU 内合成前景与打包 YUV420p，零画布回读）
   */
  public renderFrameToTexture(
    scene: MusicVisualScene,
    timeSec: number,
    audio: ShaderAudioSample,
    width: number,
    height: number,
    transition?: ShaderTransitionSpec | null,
    bgScale = 1
  ): WebGLTexture | null {
    const gl = this.gl;
    if (!gl || this.isDisposed || width <= 0 || height <= 0) {
      return null;
    }

    const safeScale = Math.min(1, Math.max(0.5, Number.isFinite(bgScale) ? bgScale : 1));
    const postFx = resolvePostFxConfig(scene.postFx);
    const hasTransition =
      Boolean(transition) &&
      transition!.progress > 0.001 &&
      transition!.progress < 0.999 &&
      Boolean(transition!.fromScene);
    const needsPostPass = hasTransition || isPostFxActive(postFx);

    // 无后期直通路径时直接以 bgScale 渲染背景纹理（由下游 YUV 着色器双线性放大，前景文字/封面仍保持 100% 原生分辨率）
    const outW = needsPostPass ? width : Math.max(320, Math.round((width * safeScale) / 2) * 2);
    const outH = needsPostPass ? height : Math.max(180, Math.round((height * safeScale) / 2) * 2);

    const outTarget = this.ensureRenderTarget(gl, 'out', outW, outH);
    if (!outTarget) {
      return null;
    }

    const ok = this.renderSceneToFramebuffer(
      gl,
      outTarget.framebuffer,
      scene,
      timeSec,
      audio,
      outW,
      outH,
      transition,
      safeScale
    );
    return ok ? outTarget.texture : null;
  }

  /**
   * 将当前场景（含可选双着色器转场与 2-Pass 电影后期）绘制到目标帧缓冲（默认画布或离屏纹理 FBO）
   */
  private renderSceneToFramebuffer(
    gl: WebGL2RenderingContext,
    outputFramebuffer: WebGLFramebuffer | null,
    scene: MusicVisualScene,
    timeSec: number,
    audio: ShaderAudioSample,
    width: number,
    height: number,
    transition?: ShaderTransitionSpec | null,
    bgScale = 1
  ): boolean {
    const compiledTo = this.resolveProgram(scene, 'custom');
    if (!compiledTo) {
      return false;
    }

    const postFx = resolvePostFxConfig(scene.postFx);
    const hasTransition =
      Boolean(transition) &&
      transition!.progress > 0.001 &&
      transition!.progress < 0.999 &&
      Boolean(transition!.fromScene);
    const needsPostPass = hasTransition || isPostFxActive(postFx);

    // 快速直通路径：纯净原画且无转场时跳过中间 FBO，保持最低 GPU 负载
    if (!needsPostPass) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, outputFramebuffer);
      this.drawSceneProgram(gl, compiledTo, scene, timeSec, audio, width, height);
      return true;
    }

    const safeScale = Math.min(1, Math.max(0.5, bgScale));
    const pass1W = Math.max(320, Math.round((width * safeScale) / 2) * 2);
    const pass1H = Math.max(180, Math.round((height * safeScale) / 2) * 2);

    const postProg = this.ensurePostFxProgram(gl);
    const fboA = postProg ? this.ensureRenderTarget(gl, 'a', pass1W, pass1H) : null;
    if (!postProg || !fboA) {
      // 极端驱动不支持 FBO 时安全降级为单 Pass 直出，确保绝不黑屏
      gl.bindFramebuffer(gl.FRAMEBUFFER, outputFramebuffer);
      this.drawSceneProgram(gl, compiledTo, scene, timeSec, audio, width, height);
      return true;
    }

    let mixWeight = 0;
    let transFlash = 0;
    let transZoom = 0;
    let activeTexB: WebGLTexture = fboA.texture;

    if (hasTransition && transition) {
      const compiledFrom = this.resolveProgram(transition.fromScene, 'custom-from');
      const fboB = compiledFrom ? this.ensureRenderTarget(gl, 'b', pass1W, pass1H) : null;
      if (compiledFrom && fboB) {
        // Pass 1A：将转场前场景渲染至 FBO_A
        gl.bindFramebuffer(gl.FRAMEBUFFER, fboA.framebuffer);
        this.drawSceneProgram(gl, compiledFrom, transition.fromScene, timeSec, audio, pass1W, pass1H);

        // Pass 1B：将目标场景渲染至 FBO_B
        gl.bindFramebuffer(gl.FRAMEBUFFER, fboB.framebuffer);
        this.drawSceneProgram(gl, compiledTo, scene, timeSec, audio, pass1W, pass1H);

        const blend = computeTransitionBlend(transition.progress, transition.style);
        mixWeight = blend.mixWeight;
        transFlash = blend.flashIntensity;
        transZoom = blend.zoomBoost;
        activeTexB = fboB.texture;
      } else {
        gl.bindFramebuffer(gl.FRAMEBUFFER, fboA.framebuffer);
        this.drawSceneProgram(gl, compiledTo, scene, timeSec, audio, pass1W, pass1H);
      }
    } else {
      // 单场景 Pass 1：渲染至离屏 FBO_A
      gl.bindFramebuffer(gl.FRAMEBUFFER, fboA.framebuffer);
      this.drawSceneProgram(gl, compiledTo, scene, timeSec, audio, pass1W, pass1H);
    }

    // Pass 2：绑定目标帧缓冲，统一施加虚拟镜头、8D 视差、强拍色散、HDR 泛光与 35mm 胶片颗粒
    gl.bindFramebuffer(gl.FRAMEBUFFER, outputFramebuffer);
    gl.viewport(0, 0, width, height);
    gl.bindVertexArray(this.vao);
    gl.useProgram(postProg.program);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, fboA.texture);
    gl.uniform1i(postProg.uTexA, 0);

    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, activeTexB);
    gl.uniform1i(postProg.uTexB, 1);

    const scaledIntensity = Math.max(0.2, scene.intensity);
    gl.uniform2f(postProg.uRes, width, height);
    gl.uniform1f(postProg.uTime, timeSec);
    gl.uniform1f(postProg.uBass, audio.bass * scaledIntensity);
    gl.uniform1f(postProg.uBeat, audio.beat * scaledIntensity);
    gl.uniform1f(postProg.uPan, audio.pan);
    gl.uniform1f(postProg.uMix, mixWeight);
    gl.uniform1f(postProg.uTransFlash, transFlash);
    gl.uniform1f(postProg.uTransZoom, transZoom);
    gl.uniform1f(postProg.uBloom, postFx.bloom);
    gl.uniform1f(postProg.uGrain, postFx.grain);
    gl.uniform1f(postProg.uChromatic, postFx.chromaticOnBeat);
    gl.uniform1f(postProg.uCameraPunch, postFx.cameraPunch);

    gl.drawArrays(gl.TRIANGLES, 0, 3);
    return true;
  }

  /**
   * 离屏绘制并导出真实 WebGL2 JPEG 缩略图 Data URL
   *
   * @param scene 目标场景配置
   * @param width 缩略图像素宽度
   * @param height 缩略图像素高度
   * @param timeSec 截帧时间点（秒）
   */
  public captureThumbnail(scene: MusicVisualScene, width = 640, height = 400, timeSec = 7.4): string {
    const rendered = this.renderFrame(scene, timeSec, DEFAULT_PREVIEW_AUDIO_SAMPLE, width, height);
    if (!rendered) {
      return '';
    }

    try {
      return this.canvas.toDataURL('image/jpeg', 0.92);
    } catch {
      return '';
    }
  }

  /**
   * 释放全部 WebGL2 着色器程序、离屏 FBO/纹理、缓冲区与顶点数组，防止切换页面产生显存泄漏
   */
  public dispose(): void {
    if (this.isDisposed) {
      return;
    }
    this.isDisposed = true;

    const gl = this.gl;
    if (!gl) {
      return;
    }

    for (const item of this.programCache.values()) {
      gl.deleteProgram(item.program);
    }
    this.programCache.clear();

    if (this.postFxProgram) {
      gl.deleteProgram(this.postFxProgram.program);
      this.postFxProgram = null;
    }
    this.releaseRenderTarget(gl, this.targetA);
    this.targetA = null;
    this.releaseRenderTarget(gl, this.targetB);
    this.targetB = null;
    this.releaseRenderTarget(gl, this.targetOut);
    this.targetOut = null;

    if (this.vertexShader) {
      gl.deleteShader(this.vertexShader);
      this.vertexShader = null;
    }
    if (this.vertexBuffer) {
      gl.deleteBuffer(this.vertexBuffer);
      this.vertexBuffer = null;
    }
    if (this.vao) {
      gl.deleteVertexArray(this.vao);
      this.vao = null;
    }
  }

  /**
   * 执行单场景着色器绘制（供单 Pass 直出或离屏 FBO Pass 1 复用）
   */
  private drawSceneProgram(
    gl: WebGL2RenderingContext,
    compiled: CompiledShaderProgram,
    scene: MusicVisualScene,
    timeSec: number,
    audio: ShaderAudioSample,
    width: number,
    height: number
  ): void {
    const c0 = hexToRgb01(scene.palette.bg, [0.03, 0.1, 0.14]);
    const c1 = hexToRgb01(scene.palette.c1, [0.09, 0.34, 0.38]);
    const c2 = hexToRgb01(scene.palette.c2, [0.32, 0.84, 0.64]);
    const scaledIntensity = Math.max(0.2, scene.intensity);
    const brightness = 0.96 + scaledIntensity * 0.1;

    gl.viewport(0, 0, width, height);
    gl.bindVertexArray(this.vao);
    gl.useProgram(compiled.program);
    gl.uniform2f(compiled.uRes, width, height);
    gl.uniform1f(compiled.uTime, timeSec * Math.max(0.1, scene.speed));
    gl.uniform1f(compiled.uBass, audio.bass * scaledIntensity);
    gl.uniform1f(compiled.uMid, audio.mid * scaledIntensity);
    gl.uniform1f(compiled.uHigh, audio.high * scaledIntensity);
    gl.uniform1f(compiled.uBeat, audio.beat * scaledIntensity);
    gl.uniform1f(compiled.uPan, audio.pan);
    gl.uniform1f(compiled.uBright, brightness);
    gl.uniform3fv(compiled.uC0, c0);
    gl.uniform3fv(compiled.uC1, c1);
    gl.uniform3fv(compiled.uC2, c2);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  /**
   * 懒编译并缓存 Pass 2 统一电影后期与转场着色器程序
   */
  private ensurePostFxProgram(gl: WebGL2RenderingContext): CompiledPostFxProgram | null {
    if (this.postFxProgram) {
      return this.postFxProgram;
    }
    if (this.postFxCompileFailed || !this.vertexShader) {
      return null;
    }

    const fragmentShader = gl.createShader(gl.FRAGMENT_SHADER);
    if (!fragmentShader) {
      this.postFxCompileFailed = true;
      return null;
    }

    gl.shaderSource(fragmentShader, POST_FX_FRAGMENT_SHADER);
    gl.compileShader(fragmentShader);
    if (!gl.getShaderParameter(fragmentShader, gl.COMPILE_STATUS)) {
      gl.deleteShader(fragmentShader);
      this.postFxCompileFailed = true;
      return null;
    }

    const program = gl.createProgram();
    if (!program) {
      gl.deleteShader(fragmentShader);
      this.postFxCompileFailed = true;
      return null;
    }

    gl.attachShader(program, this.vertexShader);
    gl.attachShader(program, fragmentShader);
    gl.bindAttribLocation(program, 0, 'aPos');
    gl.linkProgram(program);
    gl.deleteShader(fragmentShader);

    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      gl.deleteProgram(program);
      this.postFxCompileFailed = true;
      return null;
    }

    this.postFxProgram = {
      program,
      uTexA: gl.getUniformLocation(program, 'uTexA'),
      uTexB: gl.getUniformLocation(program, 'uTexB'),
      uRes: gl.getUniformLocation(program, 'uRes'),
      uTime: gl.getUniformLocation(program, 'uTime'),
      uBass: gl.getUniformLocation(program, 'uBass'),
      uBeat: gl.getUniformLocation(program, 'uBeat'),
      uPan: gl.getUniformLocation(program, 'uPan'),
      uMix: gl.getUniformLocation(program, 'uMix'),
      uTransFlash: gl.getUniformLocation(program, 'uTransFlash'),
      uTransZoom: gl.getUniformLocation(program, 'uTransZoom'),
      uBloom: gl.getUniformLocation(program, 'uBloom'),
      uGrain: gl.getUniformLocation(program, 'uGrain'),
      uChromatic: gl.getUniformLocation(program, 'uChromatic'),
      uCameraPunch: gl.getUniformLocation(program, 'uCameraPunch'),
    };
    return this.postFxProgram;
  }

  /**
   * 懒创建或按需调整离屏 FBO 与 RGBA 纹理尺寸
   */
  private ensureRenderTarget(
    gl: WebGL2RenderingContext,
    slot: 'a' | 'b' | 'out',
    width: number,
    height: number
  ): OffscreenRenderTarget | null {
    const existing = slot === 'a' ? this.targetA : slot === 'b' ? this.targetB : this.targetOut;
    if (existing && existing.width === width && existing.height === height) {
      return existing;
    }

    if (existing) {
      gl.bindTexture(gl.TEXTURE_2D, existing.texture);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.bindTexture(gl.TEXTURE_2D, null);
      existing.width = width;
      existing.height = height;
      return existing;
    }

    const texture = gl.createTexture();
    const framebuffer = gl.createFramebuffer();
    if (!texture || !framebuffer) {
      if (texture) gl.deleteTexture(texture);
      if (framebuffer) gl.deleteFramebuffer(framebuffer);
      return null;
    }

    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);

    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
    const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.bindTexture(gl.TEXTURE_2D, null);

    if (status !== gl.FRAMEBUFFER_COMPLETE) {
      gl.deleteFramebuffer(framebuffer);
      gl.deleteTexture(texture);
      return null;
    }

    const target: OffscreenRenderTarget = { framebuffer, texture, width, height };
    if (slot === 'a') {
      this.targetA = target;
    } else if (slot === 'b') {
      this.targetB = target;
    } else {
      this.targetOut = target;
    }
    return target;
  }

  /**
   * 释放单个离屏 FBO 与关联颜色纹理
   */
  private releaseRenderTarget(gl: WebGL2RenderingContext, target: OffscreenRenderTarget | null): void {
    if (!target) {
      return;
    }
    gl.deleteFramebuffer(target.framebuffer);
    gl.deleteTexture(target.texture);
  }

  /**
   * 初始化全屏大三角形 VAO 与公共顶点着色器
   */
  private initGeometry(gl: WebGL2RenderingContext): void {
    const vs = gl.createShader(gl.VERTEX_SHADER);
    if (!vs) {
      return;
    }
    gl.shaderSource(vs, FULLSCREEN_VERTEX_SHADER);
    gl.compileShader(vs);
    if (!gl.getShaderParameter(vs, gl.COMPILE_STATUS)) {
      gl.deleteShader(vs);
      return;
    }

    this.vertexShader = vs;
    this.vao = gl.createVertexArray();
    gl.bindVertexArray(this.vao);

    this.vertexBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vertexBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  }

  /**
   * 解析当前场景所需的已编译程序；自定义 GLSL 异常时回退流体丝绸极光
   */
  private resolveProgram(scene: MusicVisualScene, customCacheKey: string): CompiledShaderProgram | null {
    if (scene.shaderId === 'custom' && scene.customFragmentShader) {
      const result = this.compileProgram(customCacheKey, scene.customFragmentShader);
      if (result.ok) {
        return this.programCache.get(customCacheKey) ?? null;
      }
    }

    const builtinKey = scene.shaderId === 'custom' ? 'prism-aurora' : scene.shaderId;
    const source = BUILTIN_FRAGMENT_SHADERS[builtinKey] ?? BUILTIN_FRAGMENT_SHADERS['prism-aurora'];
    const result = this.compileProgram(builtinKey, source);
    if (!result.ok) {
      return null;
    }

    return this.programCache.get(builtinKey) ?? null;
  }
}
