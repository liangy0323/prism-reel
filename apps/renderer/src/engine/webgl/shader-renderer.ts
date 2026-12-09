import type { MusicVisualScene } from '@prism-reel/shared';

import { hexToRgb01 } from './color';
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
 * 单个编译完成的 WebGL2 着色器程序及全部 Uniform 句柄
 */
interface CompiledShaderProgram {
  /**
   * 链接完成的 WebGLProgram 实例
   */
  program: WebGLProgram;

  /**
   * 对应片段着色器源码，用于判断自定义 GLSL 是否变更
   */
  fragmentSource: string;

  /**
   * 画布分辨率 uniform 句柄
   */
  uRes: WebGLUniformLocation | null;

  /**
   * 时间戳 uniform 句柄
   */
  uTime: WebGLUniformLocation | null;

  /**
   * 低频能量 uniform 句柄
   */
  uBass: WebGLUniformLocation | null;

  /**
   * 中频能量 uniform 句柄
   */
  uMid: WebGLUniformLocation | null;

  /**
   * 高频能量 uniform 句柄
   */
  uHigh: WebGLUniformLocation | null;

  /**
   * 鼓点瞬态 uniform 句柄
   */
  uBeat: WebGLUniformLocation | null;

  /**
   * 8D 声像方位 uniform 句柄
   */
  uPan: WebGLUniformLocation | null;

  /**
   * 亮度系数 uniform 句柄
   */
  uBright: WebGLUniformLocation | null;

  /**
   * 暗底色 uniform 句柄
   */
  uC0: WebGLUniformLocation | null;

  /**
   * 中调色 uniform 句柄
   */
  uC1: WebGLUniformLocation | null;

  /**
   * 辉光色 uniform 句柄
   */
  uC2: WebGLUniformLocation | null;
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
 * 纯 TS WebGL2 背景着色器渲染器
 *
 * 严格遵循框架无关红线（零 Vue / Pinia / Electron 依赖），同时服务于：
 * 1. 起始页 6 套首发场景灵感与项目/模板真实 WebGL2 离屏截帧；
 * 2. 制作页实时 60fps 舞台背景渲染与自定义 GLSL 编译自检；
 * 3. 未来离线导出管线的确定性 `renderFrame(timeSec, audio, scene)`。
 */
export class WebGLShaderRenderer {
  private readonly canvas: HTMLCanvasElement;
  private readonly gl: WebGL2RenderingContext | null;
  private vertexShader: WebGLShader | null = null;
  private vao: WebGLVertexArrayObject | null = null;
  private vertexBuffer: WebGLBuffer | null = null;
  private readonly programCache = new Map<string, CompiledShaderProgram>();
  private isDisposed = false;

  /**
   * 绑定目标画布并初始化 WebGL2 全屏三角形几何管线
   *
   * @param canvas 目标渲染画布（支持可见舞台画布或离屏画布）
   * @param preserveDrawingBuffer 需要立即 `toDataURL` 截帧的离屏画布可设为 true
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
    });

    return { ok: true };
  }

  /**
   * 确定性绘制单帧 WebGL2 背景画面，相同输入必然产出一致像素
   *
   * @param scene 当前场景配置
   * @param timeSec 确定性时间（秒）
   * @param audio 当前帧音频能量与声场采样
   * @param width 目标像素宽度
   * @param height 目标像素高度
   */
  public renderFrame(
    scene: MusicVisualScene,
    timeSec: number,
    audio: ShaderAudioSample,
    width: number,
    height: number
  ): boolean {
    const gl = this.gl;
    if (!gl || this.isDisposed || width <= 0 || height <= 0) {
      return false;
    }

    const compiled = this.resolveProgram(scene);
    if (!compiled) {
      return false;
    }

    if (this.canvas.width !== width || this.canvas.height !== height) {
      this.canvas.width = width;
      this.canvas.height = height;
    }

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
   * 释放全部 WebGL2 着色器程序、缓冲区与顶点数组，防止切换页面产生显存泄漏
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
   * 解析当前场景所需的已编译程序；自定义 GLSL 编译失败时自动回退至暗夜海面波光，杜绝黑屏
   */
  private resolveProgram(scene: MusicVisualScene): CompiledShaderProgram | null {
    if (scene.shaderId === 'custom' && scene.customFragmentShader) {
      const result = this.compileProgram('custom', scene.customFragmentShader);
      if (result.ok) {
        return this.programCache.get('custom') ?? null;
      }
    }

    const builtinKey = scene.shaderId === 'custom' ? 'ocean-glow' : scene.shaderId;
    const source = BUILTIN_FRAGMENT_SHADERS[builtinKey] ?? BUILTIN_FRAGMENT_SHADERS['ocean-glow'];
    const result = this.compileProgram(builtinKey, source);
    if (!result.ok) {
      return null;
    }

    return this.programCache.get(builtinKey) ?? null;
  }
}
