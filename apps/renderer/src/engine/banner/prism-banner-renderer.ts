import type { ThemeMode } from '@prism-reel/shared';

/**
 * 首页图形硬件探测结果（通过离屏短生命周期 WebGL2 上下文读取并立即释放）
 */
export interface WebGLDeviceInfo {
  /**
   * 当前渲染环境是否支持 WebGL2
   */
  webgl2Supported: boolean;

  /**
   * 清洗后的 GPU 显卡名称（无法识别时回退通用标识）
   */
  gpuRenderer: string;

  /**
   * WebGL2 最大纹理边长（像素），用于反映显卡渲染规格
   */
  maxTextureSize: number;
}

/**
 * Aurora 极光点阵背景控制器句柄
 */
export interface AuroraBannerHandle {
  /**
   * 切换深浅主题，实时同步底色、极光高光与点阵穿透参数
   */
  setTheme: (mode: ThemeMode) => void;

  /**
   * 更新极光主色调（支持 #RGB / #RRGGBB）
   */
  setColor: (color: string) => void;

  /**
   * 销毁动画帧、观察器与全部 WebGL 显存资源
   */
  dispose: () => void;
}

/**
 * 默认极光光晕颜色（高通透翡翠绿）
 */
export const DEFAULT_AURORA_COLOR = '#25f39b';

const FULLSCREEN_VERT = `
attribute vec2 p;
void main() {
  gl_Position = vec4(p, 0., 1.);
}
`;

const AURORA_FRAG = `
precision highp float;

uniform vec2 uRes;
uniform float uTime;
uniform vec3  uBase;
uniform vec3  uTint;
uniform float uPeak;
uniform vec2  uShape;
uniform float uCore;
uniform float uGamma;
uniform float uPulse;
uniform float uScale;

vec2 fade(vec2 t) { return t * t * t * (t * (t * 6.0 - 15.0) + 10.0); }

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123); }

float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = fade(f);
  return mix(mix(hash(i),              hash(i + vec2(1, 0)), u.x),
             mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
}

float fbm(vec2 p) {
  float v = 0.0, a = 0.55, norm = 0.0;
  for (int i = 0; i < 3; i++) {
    v += a * noise(p);
    norm += a;
    p *= 2.03;
    a *= 0.5;
  }
  return v / norm;
}

void main() {
  vec2  uv = gl_FragCoord.xy / uRes;
  float ar = uRes.x / uRes.y;
  vec2  p  = vec2(uv.x * ar, uv.y) * uScale;
  float t  = uTime * 0.05;

  vec2 q = vec2(fbm(p + vec2(0.0, t)),
                fbm(p + vec2(5.2, 1.3) - t * 0.7));
  vec2 r = vec2(fbm(p + 1.4 * q + vec2(1.7, 9.2) + t * 0.9),
                fbm(p + 1.4 * q + vec2(8.3, 2.8) - t * 0.8));
  float shape = smoothstep(uShape.x, uShape.y, fbm(p + 1.5 * r));

  vec2  hot  = vec2(0.34 + 0.26 * sin(uTime * 0.10), 0.90 + 0.10 * cos(uTime * 0.075));
  float d    = distance(vec2(uv.x * ar, uv.y), vec2(hot.x * ar, hot.y));
  float core = exp(-d * d * 3.2);

  float pulse = 0.68 * (1.0 + uPulse * (0.353 * sin(uTime * 0.21)
                                      + 0.206 * sin(uTime * 0.083 + 1.7)));

  float amt = clamp((shape + core * uCore) * pulse, 0.0, 1.0)
            * pow(clamp(uv.y, 0.0, 1.0), uGamma) * uPeak;

  gl_FragColor = vec4(mix(uBase, uTint, amt), 1.0);
}
`;

const DOTS_FRAG = `
precision highp float;

uniform vec2 uRes;
uniform sampler2D uAurora;
uniform vec4  uDot;
uniform vec3  uDotColor;
uniform float uDotTime;
uniform float uPxRatio;

float fade(float t) { return t * t * t * (t * (t * 6.0 - 15.0) + 10.0); }

float dHash2(float i, float j) { return fract(sin(i * 127.1 + j * 311.7) * 43758.5453); }

float dHash3(float ix, float iy, float iz) {
  return fract(sin(ix * 127.1 + iy * 311.7 + iz * 74.7) * 43758.5453123);
}

float dBilinear(float x, float y, float iz) {
  float x0 = floor(x), y0 = floor(y);
  float fx = fade(x - x0), fy = fade(y - y0);
  return mix(mix(dHash3(x0, y0, iz),       dHash3(x0 + 1.0, y0, iz),       fx),
             mix(dHash3(x0, y0 + 1.0, iz), dHash3(x0 + 1.0, y0 + 1.0, iz), fx), fy);
}

float dNoise3(float x, float y, float z) {
  float iz = floor(z);
  return mix(dBilinear(x, y, iz), dBilinear(x, y, iz + 1.0), fade(z - iz));
}

void main() {
  vec3 col = texture2D(uAurora, gl_FragCoord.xy / uRes).rgb;

  if (uDot.w > 0.0) {
    float spacing = uDot.x;
    vec2 cssSize = uRes / uPxRatio;
    vec2 cssPx   = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y) / uPxRatio;

    vec2 cells  = ceil(cssSize / spacing) + 1.0;
    vec2 origin = (cssSize - (cells - 1.0) * spacing) * 0.5;
    vec2 cell   = clamp(floor((cssPx - origin) / spacing + 0.5), vec2(0.0), cells - 1.0);
    vec2 center = origin + cell * spacing;

    float nx = cell.x * 0.18, ny = cell.y * 0.18;
    float z1 = uDotTime + dHash2(cell.x + 3.0, cell.y + 11.0) * 40.0;
    float n  = dNoise3(nx, ny, z1) * 0.65
             + dNoise3(nx * 2.05 + 19.1, ny * 2.05 + 7.3, z1 * 2.05 + 3.7) * 0.35;

    float rad = uDot.z + (uDot.y - uDot.z) * n;
    float aa  = 1.0 / uPxRatio;
    float cov = smoothstep(rad + aa * 0.5, rad - aa * 0.5, distance(cssPx, center));
    col = mix(col, uDotColor, cov * uDot.w);
  }

  gl_FragColor = vec4(col, 1.0);
}
`;

interface AuroraThemePreset {
  baseRgb: readonly [number, number, number];
  dotRgb: readonly [number, number, number];
  peak: number;
  shape: readonly [number, number];
  core: number;
  gamma: number;
  pulse: number;
  dotOpacity: number;
}

/**
 * 深浅主题标定参数：底色严格对齐 --card-bg-color（深色 #1c1c1c、浅色 #ffffff），实现极光与卡片无缝融边
 */
const AURORA_THEME_PRESETS: Record<ThemeMode, AuroraThemePreset> = {
  light: {
    baseRgb: [1, 1, 1],
    dotRgb: [1, 1, 1],
    peak: 0.42,
    shape: [0.34, 1.0],
    core: 0.25,
    gamma: 1.25,
    pulse: 0.12,
    dotOpacity: 1,
  },
  dark: {
    baseRgb: [28 / 255, 28 / 255, 28 / 255],
    dotRgb: [28 / 255, 28 / 255, 28 / 255],
    peak: 0.44,
    shape: [0.28, 1.0],
    core: 0.3,
    gamma: 1.15,
    pulse: 0.16,
    dotOpacity: 0.88,
  },
};

const FRAME_INTERVAL_MS = 1000 / 30;

/**
 * 清洗 Chromium ANGLE 包装后的显卡驱动字符串，仅保留直观可读的 GPU 型号名称
 */
export const formatWebGLRendererName = (raw: string): string => {
  const trimmed = raw.trim();
  if (!trimmed) {
    return '集成 / 默认图形处理器';
  }

  const angleMatch = /^ANGLE\s*\(([^,]+),\s*([^,(]+)/i.exec(trimmed);
  if (angleMatch) {
    const model = angleMatch[2]
      .replace(/Direct3D\d+.*$/i, '')
      .replace(/OpenGL.*$/i, '')
      .replace(/Vulkan.*$/i, '')
      .replace(/vs_\d+_\d+.*$/i, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (model) {
      return model;
    }
  }

  return trimmed.replace(/\s+/g, ' ').slice(0, 48);
};

/**
 * 通过一次性离屏画布探测本机 WebGL2 支持度与真实 GPU 显卡型号，探测完毕立即释放上下文零显存占用
 */
export const probeWebGLDeviceInfo = (): WebGLDeviceInfo => {
  if (typeof document === 'undefined') {
    return {
      webgl2Supported: false,
      gpuRenderer: '未知图形设备',
      maxTextureSize: 0,
    };
  }

  const canvas = document.createElement('canvas');
  canvas.width = 2;
  canvas.height = 2;
  const gl = canvas.getContext('webgl2', { powerPreference: 'high-performance', failIfMajorPerformanceCaveat: false });

  if (!gl) {
    return {
      webgl2Supported: false,
      gpuRenderer: '未启用 WebGL2 加速',
      maxTextureSize: 0,
    };
  }

  let rawRenderer = '';
  const debugExt = gl.getExtension('WEBGL_debug_renderer_info');
  if (debugExt) {
    rawRenderer = String(gl.getParameter(debugExt.UNMASKED_RENDERER_WEBGL) ?? '');
  }
  if (!rawRenderer) {
    rawRenderer = String(gl.getParameter(gl.RENDERER) ?? '');
  }
  const maxTextureSize = Number(gl.getParameter(gl.MAX_TEXTURE_SIZE) ?? 0);
  gl.getExtension('WEBGL_lose_context')?.loseContext();

  return {
    webgl2Supported: true,
    gpuRenderer: formatWebGLRendererName(rawRenderer),
    maxTextureSize: Number.isFinite(maxTextureSize) ? maxTextureSize : 0,
  };
};

const parseHexRgb01 = (color: string): [number, number, number] => {
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(color.trim())?.[1] ?? DEFAULT_AURORA_COLOR.slice(1);
  const full = hex.length === 3 ? hex.replace(/./g, '$&$&') : hex;
  return [
    Number.parseInt(full.slice(0, 2), 16) / 255,
    Number.parseInt(full.slice(2, 4), 16) / 255,
    Number.parseInt(full.slice(4, 6), 16) / 255,
  ];
};

const createShaderProgram = (gl: WebGLRenderingContext, fragmentSource: string): WebGLProgram => {
  const program = gl.createProgram();
  if (!program) {
    throw new Error('无法创建 WebGL 程序');
  }

  try {
    for (const [type, source] of [
      [gl.VERTEX_SHADER, FULLSCREEN_VERT],
      [gl.FRAGMENT_SHADER, fragmentSource],
    ] as const) {
      const shader = gl.createShader(type);
      if (!shader) {
        throw new Error('无法创建 WebGL 着色器');
      }
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
        const message = gl.getShaderInfoLog(shader);
        gl.deleteShader(shader);
        throw new Error(message || 'WebGL 着色器编译失败');
      }
      gl.attachShader(program, shader);
      gl.deleteShader(shader);
    }

    gl.bindAttribLocation(program, 0, 'p');
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      throw new Error(gl.getProgramInfoLog(program) || 'WebGL 程序链接失败');
    }
    return program;
  } catch (error) {
    gl.deleteProgram(program);
    throw error;
  }
};

/**
 * 挂载 2-Pass WebGL 极光光晕 + 抗锯齿呼吸点阵渲染器（1/4 分辨率极光 FBO + 全分辨率点阵叠加）
 *
 * 严格遵循纯 TS 引擎隔离原则：30fps 低负载节流、自动暂停于不可见或减少动效状态，卸载时完整释放 GPU 缓冲。
 */
export const mountAuroraBanner = (
  canvas: HTMLCanvasElement,
  options?: {
    theme?: ThemeMode;
    color?: string;
  }
): AuroraBannerHandle | null => {
  const gl = canvas.getContext('webgl', { antialias: false, alpha: false, depth: false, stencil: false });
  if (!gl) {
    return null;
  }

  const auroraProgram = createShaderProgram(gl, AURORA_FRAG);
  const dotsProgram = createShaderProgram(gl, DOTS_FRAG);
  const triangle = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, triangle);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

  gl.useProgram(auroraProgram);
  const aLoc = (name: string) => gl.getUniformLocation(auroraProgram, name);
  const auroraResolution = aLoc('uRes');
  const auroraTime = aLoc('uTime');
  const auroraBase = aLoc('uBase');
  const auroraTint = aLoc('uTint');
  const auroraPeak = aLoc('uPeak');
  const auroraShape = aLoc('uShape');
  const auroraCore = aLoc('uCore');
  const auroraGamma = aLoc('uGamma');
  const auroraPulse = aLoc('uPulse');
  gl.uniform1f(aLoc('uScale'), 1);

  gl.useProgram(dotsProgram);
  const dLoc = (name: string) => gl.getUniformLocation(dotsProgram, name);
  const dotResolution = dLoc('uRes');
  const dotTime = dLoc('uDotTime');
  const dotPixelRatio = dLoc('uPxRatio');
  const dotSpec = dLoc('uDot');
  const dotColor = dLoc('uDotColor');
  gl.uniform1i(dLoc('uAurora'), 0);

  const texture = gl.createTexture();
  const framebuffer = gl.createFramebuffer();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

  const textureLimit: number = gl.getParameter(gl.MAX_TEXTURE_SIZE);
  let width = 0;
  let height = 0;
  let textureWidth = 0;
  let textureHeight = 0;
  let elapsed = 4_000;
  let lastTime = 0;
  let nextFrame = 0;
  let frameId = 0;
  let onScreen = true;
  let disposed = false;

  const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)') ?? null;

  const applyThemePreset = (mode: ThemeMode): void => {
    const preset = AURORA_THEME_PRESETS[mode];
    gl.useProgram(auroraProgram);
    gl.uniform3f(auroraBase, preset.baseRgb[0], preset.baseRgb[1], preset.baseRgb[2]);
    gl.uniform1f(auroraPeak, preset.peak);
    gl.uniform2f(auroraShape, preset.shape[0], preset.shape[1]);
    gl.uniform1f(auroraCore, preset.core);
    gl.uniform1f(auroraGamma, preset.gamma);
    gl.uniform1f(auroraPulse, preset.pulse);

    gl.useProgram(dotsProgram);
    gl.uniform4f(dotSpec, 8, 2, 0.5, preset.dotOpacity);
    gl.uniform3f(dotColor, preset.dotRgb[0], preset.dotRgb[1], preset.dotRgb[2]);
  };

  const applyColor = (color: string): void => {
    const [r, g, b] = parseHexRgb01(color);
    gl.useProgram(auroraProgram);
    gl.uniform3f(auroraTint, r, g, b);
  };

  const resize = (): void => {
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    const nextWidth = Math.max(1, Math.round(canvas.clientWidth * ratio));
    const nextHeight = Math.max(1, Math.round(canvas.clientHeight * ratio));
    if (width === nextWidth && height === nextHeight) return;

    canvas.width = width = nextWidth;
    canvas.height = height = nextHeight;
    textureWidth = Math.min(textureLimit, Math.max(1, Math.round(width * 0.25)));
    textureHeight = Math.min(textureLimit, Math.max(1, Math.round(height * 0.25)));

    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, textureWidth, textureHeight, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
    const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    if (status !== gl.FRAMEBUFFER_COMPLETE) {
      throw new Error(`WebGL 帧缓冲不可用 (${status})`);
    }

    gl.useProgram(auroraProgram);
    gl.uniform2f(auroraResolution, textureWidth, textureHeight);
    gl.useProgram(dotsProgram);
    gl.uniform2f(dotResolution, width, height);
    gl.uniform1f(dotPixelRatio, ratio);
  };

  const draw = (): void => {
    if (disposed) return;
    resize();
    const seconds = (reducedMotion?.matches ? 12_000 : elapsed) * 0.001;

    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    gl.viewport(0, 0, textureWidth, textureHeight);
    gl.useProgram(auroraProgram);
    gl.uniform1f(auroraTime, 8 * seconds);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, width, height);
    gl.useProgram(dotsProgram);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.uniform1f(dotTime, 2.8 * seconds);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };

  const disposeGl = (): void => {
    gl.useProgram(null);
    gl.deleteFramebuffer(framebuffer);
    gl.deleteTexture(texture);
    gl.deleteBuffer(triangle);
    gl.deleteProgram(dotsProgram);
    gl.deleteProgram(auroraProgram);
  };

  try {
    applyThemePreset(options?.theme ?? 'dark');
    applyColor(options?.color ?? DEFAULT_AURORA_COLOR);
    draw();
  } catch (error) {
    disposeGl();
    throw error;
  }

  const tick = (now: number): void => {
    elapsed += Math.min(100, Math.max(0, now - lastTime));
    lastTime = now;
    if (elapsed >= nextFrame) {
      nextFrame = elapsed + FRAME_INTERVAL_MS;
      draw();
    }
    frameId = window.requestAnimationFrame(tick);
  };

  const sync = (): void => {
    window.cancelAnimationFrame(frameId);
    frameId = 0;
    if (!disposed && !document.hidden && onScreen && !reducedMotion?.matches) {
      lastTime = performance.now();
      nextFrame = elapsed;
      frameId = window.requestAnimationFrame(tick);
    }
  };

  const handleMotionChange = (): void => {
    draw();
    sync();
  };

  const resizeObserver = new ResizeObserver(() => {
    if (!frameId) {
      draw();
    }
  });
  const screenObserver = new IntersectionObserver((entries) => {
    onScreen = entries.some((entry) => entry.isIntersecting);
    sync();
  });

  const dispose = (): void => {
    if (disposed) return;
    disposed = true;
    window.cancelAnimationFrame(frameId);
    resizeObserver.disconnect();
    screenObserver.disconnect();
    document.removeEventListener('visibilitychange', sync);
    reducedMotion?.removeEventListener('change', handleMotionChange);
    canvas.removeEventListener('webglcontextlost', dispose);
    disposeGl();
  };

  resizeObserver.observe(canvas);
  screenObserver.observe(canvas);
  document.addEventListener('visibilitychange', sync);
  reducedMotion?.addEventListener('change', handleMotionChange);
  canvas.addEventListener('webglcontextlost', dispose);
  sync();

  return {
    setTheme: (mode) => {
      if (disposed) return;
      applyThemePreset(mode);
      draw();
    },
    setColor: (color) => {
      if (disposed) return;
      applyColor(color);
      draw();
    },
    dispose,
  };
};
