import { DEFAULT_LYRIC_SCALE, MAX_LYRIC_SCALE, MIN_LYRIC_SCALE } from '@prism-reel/shared';
import type { MusicVisualScene } from '@prism-reel/shared';

import { resolveLyricTimelineState, splitEditorialPhrases } from '../lyrics/lrc-parser';
import type { EngineAudioFrame, ForegroundOverlayContext, LyricTimelineState } from '../types';
import { hexToRgb01 } from '../webgl/color';
import { computeCameraTransform, computeTransitionBlend, resolvePostFxConfig } from '../webgl/post-fx';
import type { ShaderTransitionSpec } from '../webgl/shader-renderer';

const SERIF_FONT_STACK = '"Noto Serif SC", "Songti SC", "STSong", "PingFang SC", Georgia, serif';
const SANS_FONT_STACK = '"PingFang SC", "Microsoft YaHei UI", "Segoe UI", system-ui, sans-serif';
const MONO_FONT_STACK = '"JetBrains Mono", "Cascadia Mono", Consolas, monospace';

/**
 * 规整歌词字号缩放倍率，统一约束在合法区间 [0.7, 1.6]，缺失或非有限数值时兜底为 1.0
 *
 * @param rawScale 场景中保存的歌词缩放倍率
 */
export const resolveLyricScale = (rawScale?: number): number => {
  if (typeof rawScale !== 'number' || !Number.isFinite(rawScale)) {
    return DEFAULT_LYRIC_SCALE;
  }
  return Math.min(MAX_LYRIC_SCALE, Math.max(MIN_LYRIC_SCALE, rawScale));
};

/**
 * 确定性文字可读性护航参数（同时作用于实时舞台与离线 MP4 合成，彻底防止高能亮边吃字）
 */
export interface TextLegibilityProfile {
  /**
   * 曲目主副标题柔和椭圆衬底中心压暗强度（0~0.72）
   */
  titleScrimAlpha: number;

  /**
   * 动态歌词区柔和椭圆衬底中心压暗强度（0~0.76）
   */
  lyricScrimAlpha: number;

  /**
   * 文本底层极细暗边护航描边透明度（0~0.62）
   */
  strokeAlpha: number;

  /**
   * 文本压暗投影透明度（0~0.92）
   */
  shadowAlpha: number;

  /**
   * 柔和压暗衬底基础深色 RGB（轻度融合当前场景底色，绝不显脏灰或生硬黑框）
   */
  scrimRgb: [number, number, number];
}

/**
 * 具备高亮光束、亮色山脊、星环吸积盘或高反差亮斑的着色器护航加权表
 */
const HIGH_CONTRAST_SHADER_RISK: Readonly<Record<string, number>> = {
  'golden-dusk': 0.34,
  'neon-stage': 0.32,
  'cosmic-nebula': 0.3,
  'ink-landscape': 0.28,
  'sonic-terrain': 0.32,
  'vinyl-orbit': 0.3,
  'spectrum-matrix': 0.3,
  custom: 0.3,
};

/**
 * 计算单个十六进制颜色的相对感知亮度（ITU-R BT.709，范围 0~1）
 */
const computeHexLuminance = (hex: string, fallback: [number, number, number]): number => {
  const [r, g, b] = hexToRgb01(hex, fallback);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

/**
 * 按场景色板亮度、着色器高亮特征、实时节拍能量与转场闪白强度，确定性推导前景文字可读性护航配置
 *
 * @param scene 当前生效场景（含分镜覆盖后的着色器与色板）
 * @param audio 当前帧音频能量特征
 * @param transition 可选跨段转场描述符（用于 beat-flash 闪白瞬间瞬时托底）
 */
export const computeTextLegibilityProtection = (
  scene: MusicVisualScene,
  audio: Pick<EngineAudioFrame, 'bass' | 'mid' | 'high' | 'beat'>,
  transition?: ShaderTransitionSpec | null
): TextLegibilityProfile => {
  const bgLuma = computeHexLuminance(scene.palette.bg, [0.04, 0.06, 0.1]);
  const c1Luma = computeHexLuminance(scene.palette.c1, [0.1, 0.2, 0.3]);
  const c2Luma = computeHexLuminance(scene.palette.c2, [0.22, 0.56, 0.54]);
  const c3Luma = computeHexLuminance(scene.palette.c3, [0.06, 0.1, 0.16]);
  const accentLuma = computeHexLuminance(scene.palette.accent, [0.43, 0.9, 0.72]);

  const paletteBrightness = Math.min(
    1,
    bgLuma * 0.26 + Math.max(c1Luma, c2Luma) * 0.38 + c3Luma * 0.12 + accentLuma * 0.24
  );
  const shaderRisk = HIGH_CONTRAST_SHADER_RISK[scene.shaderId] ?? 0.2;
  const bandEnergy = Math.min(1, audio.bass * 0.45 + audio.mid * 0.35 + audio.high * 0.2);
  const beatPressure = Math.min(1, audio.beat * 0.62 + bandEnergy * 0.38);
  const intensityFactor = Math.min(1.25, Math.max(0.75, 0.78 + scene.intensity * 0.26));

  let flashIntensity = 0;
  if (transition && transition.progress > 0 && transition.progress < 1) {
    flashIntensity = computeTransitionBlend(transition.progress, transition.style).flashIntensity;
  }

  const basePressure = Math.min(
    1,
    (paletteBrightness * 0.44 + shaderRisk + beatPressure * 0.22) * intensityFactor + flashIntensity * 0.55
  );

  const [bgR, bgG, bgB] = hexToRgb01(scene.palette.bg, [0.03, 0.05, 0.08]);
  // 衬底采用场景深暗色调与纯夜黑的 25/75 融合，确保羽化边缘自然融入画面、毫无脏块感
  const scrimRgb: [number, number, number] = [
    Math.round(bgR * 255 * 0.22 + 4),
    Math.round(bgG * 255 * 0.22 + 6),
    Math.round(bgB * 255 * 0.22 + 10),
  ];

  return {
    titleScrimAlpha: Math.min(0.68, Math.max(0.24, 0.2 + basePressure * 0.42)),
    lyricScrimAlpha: Math.min(0.74, Math.max(0.28, 0.24 + basePressure * 0.45)),
    strokeAlpha: Math.min(0.6, Math.max(0.26, 0.22 + basePressure * 0.34)),
    shadowAlpha: Math.min(0.92, Math.max(0.62, 0.58 + basePressure * 0.3)),
    scrimRgb,
  };
};

/**
 * 在指定椭圆区域绘制四段平滑羽化的无边界压暗衬底，保护前景白字不被高能亮边切割
 */
const drawSoftLegibilityScrim = (
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  alpha: number,
  rgb: [number, number, number]
): void => {
  if (rx <= 2 || ry <= 2 || alpha <= 0.01) {
    return;
  }

  const [r, g, b] = rgb;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(rx, ry);
  const grad = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
  grad.addColorStop(0, `rgba(${r}, ${g}, ${b}, ${alpha.toFixed(3)})`);
  grad.addColorStop(0.42, `rgba(${r}, ${g}, ${b}, ${(alpha * 0.72).toFixed(3)})`);
  grad.addColorStop(0.75, `rgba(${r}, ${g}, ${b}, ${(alpha * 0.24).toFixed(3)})`);
  grad.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0)`);
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(0, 0, 1, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
};

/**
 * 按最大宽度等比收窄字号（替代 Canvas maxWidth 强行横向压扁），确保超长歌名或竖屏长歌词清晰不畸变
 */
const resolveFitFontSize = (
  ctx: CanvasRenderingContext2D,
  text: string,
  weight: number,
  baseSize: number,
  minSize: number,
  fontStack: string,
  maxWidth: number
): number => {
  ctx.font = `${weight} ${baseSize}px ${fontStack}`;
  const measured = ctx.measureText(text).width;
  if (measured <= maxWidth || measured <= 1) {
    return baseSize;
  }
  return Math.max(minSize, Math.floor((baseSize * maxWidth) / measured));
};

/**
 * 将十六进制颜色与指定透明度转换为 Canvas 2D 标准 `rgba(...)` 字符串
 */
const hexToRgba = (hex: string, alpha: number, fallback: [number, number, number] = [0.43, 0.9, 0.72]): string => {
  const [r, g, b] = hexToRgb01(hex, fallback);
  const clampedAlpha = Math.min(1, Math.max(0, alpha));
  return `rgba(${Math.round(r * 255)}, ${Math.round(g * 255)}, ${Math.round(b * 255)}, ${clampedAlpha.toFixed(3)})`;
};

/**
 * 将秒数格式化为固定宽度的 `MM:SS` 时间码
 */
const formatClockTime = (seconds: number): string => {
  const safe = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
};

/**
 * 绘制标准圆角矩形路径（兼容任意 Chromium Canvas 2D 环境）
 */
const traceRoundedRectPath = (
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number
): void => {
  const r = Math.min(radius, w * 0.5, h * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
};

/**
 * 将封面图按等比居中裁切（cover-fit）填满目标矩形区域，杜绝拉伸变形
 */
const drawCoverImageFit = (
  ctx: CanvasRenderingContext2D,
  image: CanvasImageSource,
  x: number,
  y: number,
  w: number,
  h: number
): void => {
  const srcW =
    image instanceof HTMLImageElement
      ? image.naturalWidth || image.width
      : 'width' in image && typeof image.width === 'number'
        ? image.width
        : w;
  const srcH =
    image instanceof HTMLImageElement
      ? image.naturalHeight || image.height
      : 'height' in image && typeof image.height === 'number'
        ? image.height
        : h;

  if (srcW <= 0 || srcH <= 0) {
    return;
  }

  const srcAspect = srcW / srcH;
  const dstAspect = w / Math.max(1, h);
  let sx = 0;
  let sy = 0;
  let sw = srcW;
  let sh = srcH;

  if (srcAspect > dstAspect) {
    sw = srcH * dstAspect;
    sx = (srcW - sw) * 0.5;
  } else if (srcAspect < dstAspect) {
    sh = srcW / dstAspect;
    sy = (srcH - sh) * 0.5;
  }

  ctx.drawImage(image, sx, sy, sw, sh, x, y, w, h);
};

/**
 * 在画布中绘制带平滑圆角端点的单条声场光轨路径
 */
const traceSoundWavePath = (
  ctx: CanvasRenderingContext2D,
  centerX: number,
  centerY: number,
  width: number,
  timeSec: number,
  audio: EngineAudioFrame,
  amplitude: number,
  phaseShift: number,
  invert: boolean
): void => {
  const sampleCount = 48;
  const spectrum = audio.spectrum;
  const specLen = Math.max(1, spectrum.length);

  ctx.beginPath();
  for (let i = 0; i <= sampleCount; i += 1) {
    const u = i / sampleCount;
    const x = centerX - width * 0.5 + u * width;
    // 两端平滑收束至零，中间根据 8D 声像方位产生焦点偏移
    const edgeEnvelope = Math.pow(Math.sin(u * Math.PI), 1.35);
    const panFocus = Math.exp(-Math.pow((u - (0.5 + audio.pan * 0.24)) * 2.4, 2));
    const binIdx = Math.min(specLen - 1, Math.floor(Math.abs(u - 0.5) * 2 * specLen));
    const binEnergy = spectrum[binIdx] ?? 0.24;

    const carrier =
      Math.sin(u * 13.5 + timeSec * 3.4 + phaseShift + audio.pan * 2.2) * 0.68 +
      Math.cos(u * 23.0 - timeSec * 5.2 + phaseShift * 1.4) * 0.32;
    const rawDy =
      carrier * edgeEnvelope * (0.45 + panFocus * 0.65) * (amplitude * (0.35 + binEnergy * 0.95 + audio.bass * 0.45));
    const y = centerY + (invert ? -rawDy : rawDy);

    if (i === 0) {
      ctx.moveTo(x, y);
    } else {
      ctx.lineTo(x, y);
    }
  }
};

/**
 * 纯 TS HiDPI Canvas 2D 前景排版与单语同步歌词渲染器
 *
 * 严格遵循确定性 `renderAt(t)` 契约：所有文字、黑胶旋转角、声场光轨与三行景深歌词滚动
 * 均完全由 `(timeSec, audioFrame, scene, overlay)` 唯一决定，零帧间累加状态、零框架耦合。
 */
export class ForegroundCanvasRenderer {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D | null;
  private isDisposed = false;

  /**
   * 绑定透明前景画布并初始化 2D 上下文
   *
   * @param canvas 目标透明前景画布
   */
  public constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: true });
  }

  /**
   * 返回当前 2D 渲染上下文是否可用
   */
  public get isSupported(): boolean {
    return this.ctx !== null && !this.isDisposed;
  }

  /**
   * 在指定逻辑尺寸与 HiDPI 倍率下确定性绘制单帧前景信息层
   *
   * @param timeSec 当前渲染时刻（秒）
   * @param audio 当前帧音频能量与声场采样
   * @param scene 当前场景视觉参数
   * @param overlay 曲目文案、频道印记、8D 开关与单语歌词快照
   * @param logicalWidth 画布逻辑宽度
   * @param logicalHeight 画布逻辑高度
   * @param pixelRatio 高分屏像素倍率（1~2）
   */
  public renderFrame(
    timeSec: number,
    audio: EngineAudioFrame,
    scene: MusicVisualScene,
    overlay: ForegroundOverlayContext,
    logicalWidth: number,
    logicalHeight: number,
    pixelRatio = 2,
    transition?: ShaderTransitionSpec | null
  ): boolean {
    const ctx = this.ctx;
    if (!ctx || this.isDisposed || logicalWidth <= 0 || logicalHeight <= 0) {
      return false;
    }

    const dpr = Math.min(Math.max(Number.isFinite(pixelRatio) ? pixelRatio : 1, 1), 2);
    const backingW = Math.max(1, Math.round(logicalWidth * dpr));
    const backingH = Math.max(1, Math.round(logicalHeight * dpr));
    if (this.canvas.width !== backingW || this.canvas.height !== backingH) {
      this.canvas.width = backingW;
      this.canvas.height = backingH;
    }

    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, logicalWidth, logicalHeight);

    const w = logicalWidth;
    const h = logicalHeight;
    const unit = Math.min(w, h);
    const isPortrait = scene.aspectRatio === '9:16';
    const isSquare = scene.aspectRatio === '1:1';
    // 竖屏启用抖音安全区时自动微左避让右侧 14% 交互图标栏，其余画幅居中构图
    const centerX = isPortrait && scene.safeAreaPreset === 'douyin' ? w * 0.455 : w * 0.5;
    const accent = scene.palette.accent || scene.palette.c2 || '#6ee7b7';
    const hasVisibleLyrics = scene.lyricStyle !== 'hidden' && overlay.lyrics.length > 0;
    const legibility = computeTextLegibilityProtection(scene, audio, transition);

    this.drawChannelWatermark(ctx, overlay.channelWatermark, w, h, unit, isPortrait);

    if (overlay.enable8D) {
      this.drawSpatialPanRail(ctx, centerX, h, unit, audio, accent, isPortrait);
    }

    // 虚拟电影镜头前景 3D 分层视差：与背景反向微移 + 强拍微呼吸，同时保持角标与底轨稳固锚定
    const postFx = resolvePostFxConfig(scene.postFx);
    const camera = computeCameraTransform(timeSec, audio, postFx);
    const parallaxScale = unit / 720;
    const hasFgParallax =
      Math.abs(camera.fgShiftX) > 0.01 || Math.abs(camera.fgShiftY) > 0.01 || Math.abs(camera.fgScale - 1) > 0.0002;

    if (hasFgParallax) {
      ctx.save();
      ctx.translate(w * 0.5 + camera.fgShiftX * parallaxScale, h * 0.5 + camera.fgShiftY * parallaxScale);
      ctx.scale(camera.fgScale, camera.fgScale);
      ctx.translate(-w * 0.5, -h * 0.5);
    }

    const titleY = this.drawForegroundSubject(
      ctx,
      scene,
      timeSec,
      audio,
      centerX,
      w,
      h,
      unit,
      accent,
      isPortrait,
      isSquare,
      hasVisibleLyrics,
      scene.cover?.enabled ? (overlay.coverImage ?? null) : null
    );

    if (scene.cover?.enabled && overlay.coverImage) {
      this.drawSmartCover(ctx, scene, overlay, timeSec, audio, w, h, unit, accent, isPortrait);
    }

    this.drawTrackEditorial(ctx, scene, overlay, centerX, titleY, w, unit, accent, isPortrait, legibility);

    if (hasVisibleLyrics) {
      this.drawLyrics(ctx, scene, overlay, timeSec, audio, centerX, w, h, unit, accent, isPortrait, legibility);
    }

    if (hasFgParallax) {
      ctx.restore();
    }

    this.drawProgressTrack(ctx, timeSec, audio, centerX, w, h, unit, accent, isPortrait);

    ctx.restore();
    return true;
  }

  /**
   * 标记渲染器已销毁并清空画布
   */
  public dispose(): void {
    if (this.isDisposed) {
      return;
    }
    this.isDisposed = true;
    if (this.ctx) {
      this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    }
  }

  /**
   * 绘制左上角可选创作者频道印记或连载集数
   */
  private drawChannelWatermark(
    ctx: CanvasRenderingContext2D,
    watermark: string,
    w: number,
    h: number,
    unit: number,
    isPortrait: boolean
  ): void {
    const label = watermark.trim();
    if (!label) {
      return;
    }

    ctx.save();
    ctx.font = `500 ${Math.round(unit * 0.023)}px ${SANS_FONT_STACK}`;
    ctx.fillStyle = 'rgba(244, 248, 246, 0.68)';
    ctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
    ctx.shadowBlur = 8;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, w * (isPortrait ? 0.062 : 0.044), h * (isPortrait ? 0.118 : 0.066), w * 0.48);
    ctx.restore();
  }

  /**
   * 绘制顶部 8D 空间声像实时游标轨（L —●— R），让观众“看见”8D 声场流动
   */
  private drawSpatialPanRail(
    ctx: CanvasRenderingContext2D,
    centerX: number,
    h: number,
    unit: number,
    audio: EngineAudioFrame,
    accent: string,
    isPortrait: boolean
  ): void {
    ctx.save();
    const trackWidth = unit * (isPortrait ? 0.28 : 0.22);
    const trackY = h * (isPortrait ? 0.154 : 0.066);
    const leftX = centerX - trackWidth * 0.5;
    const rightX = centerX + trackWidth * 0.5;
    const clampedPan = Math.min(1, Math.max(-1, audio.pan));
    const dotX = centerX + clampedPan * (trackWidth * 0.45);

    // 轨道底线
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.18)';
    ctx.lineWidth = 1.6;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(leftX, trackY);
    ctx.lineTo(rightX, trackY);
    ctx.stroke();

    // 中心基准微刻度
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(centerX, trackY - 3.5);
    ctx.lineTo(centerX, trackY + 3.5);
    ctx.stroke();

    // 声像游标光点
    const dotRadius = 3.8 + audio.beat * 2.2;
    ctx.shadowColor = accent;
    ctx.shadowBlur = 12;
    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.arc(dotX, trackY, dotRadius, 0, Math.PI * 2);
    ctx.fill();

    // 中心高光核
    ctx.shadowBlur = 0;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
    ctx.beginPath();
    ctx.arc(dotX, trackY, dotRadius * 0.42, 0, Math.PI * 2);
    ctx.fill();

    // 左右声道标识
    const fontSize = Math.round(unit * 0.017);
    ctx.font = `600 ${fontSize}px ${MONO_FONT_STACK}`;
    ctx.textBaseline = 'middle';
    ctx.fillStyle = clampedPan < -0.25 ? accent : 'rgba(236, 244, 240, 0.52)';
    ctx.textAlign = 'right';
    ctx.fillText('L', leftX - 9, trackY);

    ctx.fillStyle = clampedPan > 0.25 ? accent : 'rgba(236, 244, 240, 0.52)';
    ctx.textAlign = 'left';
    ctx.fillText('R', rightX + 9, trackY);
    ctx.restore();
  }

  /**
   * 按当前前景主体模式绘制视觉主体，并返回下方曲目主标题的推荐基线 Y 坐标
   */
  private drawForegroundSubject(
    ctx: CanvasRenderingContext2D,
    scene: MusicVisualScene,
    timeSec: number,
    audio: EngineAudioFrame,
    centerX: number,
    w: number,
    h: number,
    unit: number,
    accent: string,
    isPortrait: boolean,
    isSquare: boolean,
    hasVisibleLyrics: boolean,
    coverImage: CanvasImageSource | null
  ): number {
    if (scene.foregroundMode === 'vinyl-disc') {
      const discY = isPortrait ? h * 0.295 : isSquare ? h * 0.275 : hasVisibleLyrics ? h * 0.262 : h * 0.305;
      const radius = unit * (isPortrait ? 0.168 : hasVisibleLyrics ? 0.134 : 0.145);
      this.drawVinylDisc(ctx, centerX, discY, radius, timeSec * scene.speed, audio, scene, accent, coverImage);
      return discY + radius + unit * (isPortrait ? 0.078 : 0.064);
    }

    if (scene.foregroundMode === 'sound-rail') {
      const railY = isPortrait ? h * 0.315 : h * 0.31;
      const railWidth = w * (isPortrait ? 0.62 : 0.46);
      this.drawSoundRail(ctx, centerX, railY, railWidth, unit, timeSec * scene.speed, audio, scene.intensity, accent);
      return railY + unit * (isPortrait ? 0.145 : 0.135);
    }

    // minimal-cinema：纯净电影构图，有歌词时略微上提主标题，留足下半画幅景深呼吸感
    if (hasVisibleLyrics) {
      return isPortrait ? h * 0.39 : h * 0.385;
    }
    return isPortrait ? h * 0.45 : h * 0.445;
  }

  /**
   * 绘制拟物旋转黑胶唱片主体（支持 8D 高光偏转、精细纹路与低频节拍呼吸）
   */
  private drawVinylDisc(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    radius: number,
    effectiveTime: number,
    audio: EngineAudioFrame,
    scene: MusicVisualScene,
    accent: string,
    coverImage: CanvasImageSource | null = null
  ): void {
    ctx.save();
    ctx.translate(cx, cy);

    // 背后氛围光晕（随低频轻柔呼吸）
    const glowScale = 1.46 + audio.bass * 0.14 * scene.intensity;
    const backGlow = ctx.createRadialGradient(0, 0, radius * 0.62, 0, 0, radius * glowScale);
    backGlow.addColorStop(0, hexToRgba(accent, 0.28 + audio.beat * 0.12));
    backGlow.addColorStop(0.65, hexToRgba(scene.palette.c1, 0.12));
    backGlow.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = backGlow;
    ctx.beginPath();
    ctx.arc(0, 0, radius * glowScale, 0, Math.PI * 2);
    ctx.fill();

    // 唱片本体暗色阴影与磨砂黑底盘
    ctx.shadowColor = 'rgba(0, 0, 0, 0.68)';
    ctx.shadowBlur = 28;
    ctx.shadowOffsetY = 12;
    const discGrad = ctx.createRadialGradient(-radius * 0.25, -radius * 0.25, radius * 0.1, 0, 0, radius);
    discGrad.addColorStop(0, '#181c20');
    discGrad.addColorStop(0.55, '#0c0e11');
    discGrad.addColorStop(1, '#060709');
    ctx.fillStyle = discGrad;
    ctx.beginPath();
    ctx.arc(0, 0, radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;

    // 随 8D 声像方位偏转的各向异性圆锥高光
    if (typeof ctx.createConicGradient === 'function') {
      const conic = ctx.createConicGradient(-0.78 + audio.pan * 0.42, 0, 0);
      conic.addColorStop(0, 'rgba(255, 255, 255, 0)');
      conic.addColorStop(0.11, 'rgba(255, 255, 255, 0.18)');
      conic.addColorStop(0.22, 'rgba(255, 255, 255, 0)');
      conic.addColorStop(0.5, 'rgba(255, 255, 255, 0)');
      conic.addColorStop(0.61, 'rgba(255, 255, 255, 0.14)');
      conic.addColorStop(0.73, 'rgba(255, 255, 255, 0)');
      conic.addColorStop(1, 'rgba(255, 255, 255, 0)');
      ctx.fillStyle = conic;
      ctx.beginPath();
      ctx.arc(0, 0, radius, 0, Math.PI * 2);
      ctx.fill();
    }

    // 外圈倒角微光边
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.arc(0, 0, radius - 0.8, 0, Math.PI * 2);
    ctx.stroke();

    // 确定性角速度旋转（零累加，任意时间点精确对应）
    ctx.rotate(effectiveTime * 0.56);

    // 细密黑胶音轨沟槽
    for (let g = 0.42; g <= 0.93; g += 0.048) {
      ctx.strokeStyle = g > 0.86 ? 'rgba(255, 255, 255, 0.07)' : 'rgba(255, 255, 255, 0.045)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(0, 0, radius * g, 0, Math.PI * 2);
      ctx.stroke();
    }

    // 唱片旋转视觉参考微弧（确保匀速转动肉眼清晰可感）
    ctx.strokeStyle = hexToRgba(accent, 0.36);
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(0, 0, radius * 0.68, -0.35, 0.35);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 0, radius * 0.68, Math.PI - 0.35, Math.PI + 0.35);
    ctx.stroke();

    // 中央定制唱片厂牌圆标（开启智能封面时直接印制真实专辑封面盘贴）
    const labelR = radius * 0.34 * (1 + audio.beat * 0.035);
    if (coverImage) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(0, 0, labelR, 0, Math.PI * 2);
      ctx.clip();
      drawCoverImageFit(ctx, coverImage, -labelR, -labelR, labelR * 2, labelR * 2);
      ctx.fillStyle = 'rgba(0, 0, 0, 0.12)';
      ctx.fillRect(-labelR, -labelR, labelR * 2, labelR * 2);
      ctx.restore();

      ctx.strokeStyle = 'rgba(255, 255, 255, 0.36)';
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.arc(0, 0, labelR, 0, Math.PI * 2);
      ctx.stroke();
    } else {
      const labelGrad = ctx.createLinearGradient(-labelR, -labelR, labelR, labelR);
      labelGrad.addColorStop(0, accent);
      labelGrad.addColorStop(0.55, scene.palette.c1 || '#175761');
      labelGrad.addColorStop(1, '#101518');
      ctx.fillStyle = labelGrad;
      ctx.beginPath();
      ctx.arc(0, 0, labelR, 0, Math.PI * 2);
      ctx.fill();

      // 厂牌装饰内环与方位标记点
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.32)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(0, 0, labelR * 0.72, 0, Math.PI * 2);
      ctx.stroke();

      ctx.fillStyle = 'rgba(255, 255, 255, 0.78)';
      ctx.beginPath();
      ctx.arc(labelR * 0.52, 0, Math.max(1.8, radius * 0.022), 0, Math.PI * 2);
      ctx.fill();
    }

    // 中心金属轴孔
    ctx.fillStyle = '#090b0d';
    ctx.beginPath();
    ctx.arc(0, 0, radius * 0.072, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.38)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(0, 0, radius * 0.072, 0, Math.PI * 2);
    ctx.stroke();

    ctx.restore();
  }

  /**
   * 绘制跟随 32 段频谱与 8D 方位流动的双层声场光轨
   */
  private drawSoundRail(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    width: number,
    unit: number,
    effectiveTime: number,
    audio: EngineAudioFrame,
    intensity: number,
    accent: string
  ): void {
    ctx.save();
    const scaledAmp = unit * 0.072 * Math.max(0.35, intensity);

    // 极细声场基准轴与两端标定点
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(cx - width * 0.5, cy);
    ctx.lineTo(cx + width * 0.5, cy);
    ctx.stroke();

    ctx.fillStyle = hexToRgba(accent, 0.75);
    ctx.beginPath();
    ctx.arc(cx - width * 0.5, cy, 2.2, 0, Math.PI * 2);
    ctx.arc(cx + width * 0.5, cy, 2.2, 0, Math.PI * 2);
    ctx.fill();

    // 副层反向谐波丝带（低透明柔光，增加立体声场厚度）
    traceSoundWavePath(ctx, cx, cy, width, effectiveTime, audio, scaledAmp * 0.62, 1.35, true);
    ctx.strokeStyle = 'rgba(240, 248, 255, 0.38)';
    ctx.lineWidth = 1.5;
    ctx.lineJoin = 'round';
    ctx.stroke();

    // 主层高能声浪光轨（主题强调色外发光）
    traceSoundWavePath(ctx, cx, cy, width, effectiveTime, audio, scaledAmp, 0, false);
    ctx.shadowColor = accent;
    ctx.shadowBlur = 14;
    ctx.strokeStyle = accent;
    ctx.lineWidth = 2.6;
    ctx.lineCap = 'round';
    ctx.stroke();

    // 主层内芯白热细丝
    ctx.shadowBlur = 0;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.restore();
  }

  /**
   * 按用户开启的智能封面配置与 AI 择位坐标，确定性绘制 4 种电影级封面融合形态
   */
  private drawSmartCover(
    ctx: CanvasRenderingContext2D,
    scene: MusicVisualScene,
    overlay: ForegroundOverlayContext,
    timeSec: number,
    audio: EngineAudioFrame,
    w: number,
    h: number,
    unit: number,
    accent: string,
    isPortrait: boolean
  ): void {
    const cover = scene.cover;
    const coverImg = overlay.coverImage;
    if (!cover?.enabled || !coverImg) {
      return;
    }

    const scale = Math.min(1.35, Math.max(0.65, cover.placement.scale || 1));
    const rawCx = w * Math.min(0.92, Math.max(0.08, cover.placement.xRatio));
    const rawCy = h * Math.min(0.88, Math.max(0.1, cover.placement.yRatio));

    if (cover.style === 'corner-badge') {
      this.drawCoverCornerBadge(ctx, coverImg, overlay, audio, rawCx, rawCy, w, h, unit, accent, isPortrait, scale);
      return;
    }

    if (cover.style === 'vinyl-sleeve') {
      this.drawCoverVinylSleeve(
        ctx,
        coverImg,
        scene,
        timeSec,
        audio,
        rawCx,
        rawCy,
        w,
        h,
        unit,
        accent,
        isPortrait,
        scale
      );
      return;
    }

    this.drawCoverFloatingCard(ctx, coverImg, timeSec, audio, rawCx, rawCy, w, h, unit, accent, isPortrait, scale);
  }

  /**
   * 绘制 3D 悬浮玻璃封面卡（带 8D 微透视偏转、鼓点轻呼吸与光学描边高光）
   */
  private drawCoverFloatingCard(
    ctx: CanvasRenderingContext2D,
    coverImg: CanvasImageSource,
    timeSec: number,
    audio: EngineAudioFrame,
    rawCx: number,
    rawCy: number,
    w: number,
    h: number,
    unit: number,
    accent: string,
    isPortrait: boolean,
    scale: number
  ): void {
    const cardSize = unit * (isPortrait ? 0.245 : 0.27) * scale;
    const half = cardSize * 0.5;
    const pad = Math.max(16, unit * 0.045);
    const cx = Math.min(w - half - pad, Math.max(half + pad, rawCx));
    const cy = Math.min(h - half - pad, Math.max(half + pad, rawCy));
    const radius = cardSize * 0.085;

    ctx.save();
    ctx.translate(cx, cy + Math.sin(timeSec * 1.15) * 2.4);

    // 随 8D 方位与低频鼓点产生克制的 3D 悬浮透视偏转与呼吸缩放
    const beatScale = 1 + audio.beat * 0.022;
    const tiltX = audio.pan * 0.045 + Math.sin(timeSec * 0.7) * 0.012;
    const tiltY = -audio.pan * 0.032 + Math.cos(timeSec * 0.55) * 0.01;
    ctx.scale(beatScale, beatScale);
    ctx.transform(1, tiltY, tiltX, 1, 0, 0);

    // 背后氛围光晕
    const halo = ctx.createRadialGradient(0, 0, half * 0.35, 0, 0, half * 1.55);
    halo.addColorStop(0, hexToRgba(accent, 0.32 + audio.beat * 0.14));
    halo.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(0, 0, half * 1.55, 0, Math.PI * 2);
    ctx.fill();

    // 投影与裁切绘入高清封面
    ctx.shadowColor = 'rgba(0, 0, 0, 0.62)';
    ctx.shadowBlur = 28;
    ctx.shadowOffsetY = 12;
    traceRoundedRectPath(ctx, -half, -half, cardSize, cardSize, radius);
    ctx.fillStyle = '#0c1017';
    ctx.fill();

    ctx.shadowColor = 'transparent';
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;

    ctx.save();
    traceRoundedRectPath(ctx, -half, -half, cardSize, cardSize, radius);
    ctx.clip();
    drawCoverImageFit(ctx, coverImg, -half, -half, cardSize, cardSize);

    // 柔和斜向光学玻璃反光
    const sheen = ctx.createLinearGradient(-half, -half, half * 0.8, half * 0.4);
    sheen.addColorStop(0, 'rgba(255, 255, 255, 0.22)');
    sheen.addColorStop(0.32, 'rgba(255, 255, 255, 0.04)');
    sheen.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = sheen;
    ctx.fillRect(-half, -half, cardSize, cardSize);
    ctx.restore();

    // 光学玻璃细描边
    traceRoundedRectPath(ctx, -half, -half, cardSize, cardSize, radius);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)';
    ctx.lineWidth = 1.25;
    ctx.stroke();

    ctx.restore();
  }

  /**
   * 绘制真封面黑胶封套（方正实体唱片封套 + 右侧抽拉出的旋转黑胶圆盘与封面中心盘贴）
   */
  private drawCoverVinylSleeve(
    ctx: CanvasRenderingContext2D,
    coverImg: CanvasImageSource,
    scene: MusicVisualScene,
    timeSec: number,
    audio: EngineAudioFrame,
    rawCx: number,
    rawCy: number,
    w: number,
    h: number,
    unit: number,
    accent: string,
    isPortrait: boolean,
    scale: number
  ): void {
    const sleeveSize = unit * (isPortrait ? 0.225 : 0.245) * scale;
    const discR = sleeveSize * 0.46;
    const totalHalfW = sleeveSize * 0.5 + discR * 0.65;
    const halfH = sleeveSize * 0.5;
    const pad = Math.max(16, unit * 0.042);
    const cx = Math.min(w - totalHalfW - pad, Math.max(totalHalfW + pad, rawCx));
    const cy = Math.min(h - halfH - pad, Math.max(halfH + pad, rawCy));

    ctx.save();
    ctx.translate(cx, cy + Math.sin(timeSec * 0.9) * 1.8);

    // 1. 右侧抽拉旋转黑胶圆盘
    const discX = sleeveSize * 0.36;
    ctx.save();
    ctx.translate(discX, 0);
    ctx.shadowColor = 'rgba(0, 0, 0, 0.58)';
    ctx.shadowBlur = 22;
    ctx.shadowOffsetY = 8;
    const discGrad = ctx.createRadialGradient(-discR * 0.2, -discR * 0.2, discR * 0.1, 0, 0, discR);
    discGrad.addColorStop(0, '#1c2026');
    discGrad.addColorStop(0.6, '#0c0e12');
    discGrad.addColorStop(1, '#050608');
    ctx.fillStyle = discGrad;
    ctx.beginPath();
    ctx.arc(0, 0, discR, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.shadowBlur = 0;

    ctx.rotate(timeSec * scene.speed * 0.62);
    for (let g = 0.46; g <= 0.92; g += 0.09) {
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.075)';
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      ctx.arc(0, 0, discR * g, 0, Math.PI * 2);
      ctx.stroke();
    }

    const labelR = discR * 0.36;
    ctx.save();
    ctx.beginPath();
    ctx.arc(0, 0, labelR, 0, Math.PI * 2);
    ctx.clip();
    drawCoverImageFit(ctx, coverImg, -labelR, -labelR, labelR * 2, labelR * 2);
    ctx.restore();

    ctx.fillStyle = '#08090c';
    ctx.beginPath();
    ctx.arc(0, 0, discR * 0.085, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // 2. 左侧实体唱片封套底卡
    const sleeveX = -sleeveSize * 0.62;
    const sleeveY = -sleeveSize * 0.5;
    const radius = sleeveSize * 0.045;

    ctx.shadowColor = 'rgba(0, 0, 0, 0.65)';
    ctx.shadowBlur = 24;
    ctx.shadowOffsetX = 6;
    ctx.shadowOffsetY = 10;
    traceRoundedRectPath(ctx, sleeveX, sleeveY, sleeveSize, sleeveSize, radius);
    ctx.fillStyle = '#0e1116';
    ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.shadowBlur = 0;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 0;

    ctx.save();
    traceRoundedRectPath(ctx, sleeveX, sleeveY, sleeveSize, sleeveSize, radius);
    ctx.clip();
    drawCoverImageFit(ctx, coverImg, sleeveX, sleeveY, sleeveSize, sleeveSize);

    // 左侧书脊装帧折痕微光
    const spine = ctx.createLinearGradient(sleeveX, 0, sleeveX + sleeveSize * 0.09, 0);
    spine.addColorStop(0, 'rgba(255, 255, 255, 0.24)');
    spine.addColorStop(0.45, 'rgba(0, 0, 0, 0.22)');
    spine.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = spine;
    ctx.fillRect(sleeveX, sleeveY, sleeveSize * 0.1, sleeveSize);
    ctx.restore();

    traceRoundedRectPath(ctx, sleeveX, sleeveY, sleeveSize, sleeveSize, radius);
    ctx.strokeStyle = hexToRgba(accent, 0.34);
    ctx.lineWidth = 1.1;
    ctx.stroke();

    ctx.restore();
  }

  /**
   * 绘制极简电影唱片徽标（紧凑通透，天然避让星际黑洞或 3D 频谱柱阵等高密度中心主体）
   */
  private drawCoverCornerBadge(
    ctx: CanvasRenderingContext2D,
    coverImg: CanvasImageSource,
    overlay: ForegroundOverlayContext,
    audio: EngineAudioFrame,
    rawCx: number,
    rawCy: number,
    w: number,
    h: number,
    unit: number,
    accent: string,
    isPortrait: boolean,
    scale: number
  ): void {
    const badgeH = unit * (isPortrait ? 0.095 : 0.092) * scale;
    const badgeW = unit * (isPortrait ? 0.44 : 0.345) * scale;
    const halfW = badgeW * 0.5;
    const halfH = badgeH * 0.5;
    const pad = Math.max(14, unit * 0.036);
    const cx = Math.min(w - halfW - pad, Math.max(halfW + pad, rawCx));
    const cy = Math.min(h - halfH - pad, Math.max(halfH + pad, rawCy));
    const x = cx - halfW;
    const y = cy - halfH;
    const radius = badgeH * 0.24;

    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.52)';
    ctx.shadowBlur = 18;
    ctx.shadowOffsetY = 6;
    traceRoundedRectPath(ctx, x, y, badgeW, badgeH, radius);
    ctx.fillStyle = 'rgba(10, 14, 22, 0.68)';
    ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;

    traceRoundedRectPath(ctx, x, y, badgeW, badgeH, radius);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.18)';
    ctx.lineWidth = 1;
    ctx.stroke();

    // 左侧精致方形缩略封面
    const innerPad = badgeH * 0.13;
    const thumbSize = badgeH - innerPad * 2;
    const thumbX = x + innerPad;
    const thumbY = y + innerPad;

    ctx.save();
    traceRoundedRectPath(ctx, thumbX, thumbY, thumbSize, thumbSize, radius * 0.6);
    ctx.clip();
    drawCoverImageFit(ctx, coverImg, thumbX, thumbY, thumbSize, thumbSize);
    ctx.restore();

    // 中部紧凑曲目信息
    const textX = thumbX + thumbSize + innerPad * 1.15;
    const eqBlockW = badgeH * 0.55;
    const maxTextW = Math.max(24, x + badgeW - textX - eqBlockW - innerPad);
    const title = overlay.trackTitle.trim() || 'PrismReel';
    const sub = overlay.artist.trim() || 'Now Playing';

    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = 'rgba(248, 252, 250, 0.94)';
    ctx.font = `600 ${Math.round(badgeH * 0.255)}px ${SANS_FONT_STACK}`;
    ctx.fillText(title, textX, cy - badgeH * 0.145, maxTextW);

    ctx.fillStyle = 'rgba(218, 232, 226, 0.66)';
    ctx.font = `500 ${Math.round(badgeH * 0.19)}px ${SANS_FONT_STACK}`;
    ctx.fillText(sub, textX, cy + badgeH * 0.165, maxTextW);

    // 右侧 4 根微型实时频谱脉冲柱
    const eqStartX = x + badgeW - innerPad - eqBlockW + 4;
    const barCount = 4;
    const barW = Math.max(2, badgeH * 0.052);
    const barGap = barW * 0.9;
    const maxBarH = badgeH * 0.44;

    ctx.fillStyle = accent;
    for (let i = 0; i < barCount; i += 1) {
      const bin = audio.spectrum[Math.min(audio.spectrum.length - 1, i * 5 + 1)] ?? 0.35;
      const barH = Math.max(badgeH * 0.1, maxBarH * Math.min(1, 0.25 + bin * 0.85 + audio.beat * 0.22));
      const bx = eqStartX + i * (barW + barGap);
      traceRoundedRectPath(ctx, bx, cy - barH * 0.5, barW, barH, barW * 0.5);
      ctx.fill();
    }

    ctx.restore();
  }

  /**
   * 绘制电影级曲目主标题、歌手副标题与极细强调分割线（带自适应羽化局部衬底与轻描边护航，亮景不吃字）
   */
  private drawTrackEditorial(
    ctx: CanvasRenderingContext2D,
    scene: MusicVisualScene,
    overlay: ForegroundOverlayContext,
    centerX: number,
    titleY: number,
    w: number,
    unit: number,
    accent: string,
    isPortrait: boolean,
    legibility: TextLegibilityProfile
  ): void {
    const title = overlay.trackTitle.trim() || '未命名音乐视效';
    const artist = overlay.artist.trim();
    const subParts: string[] = [];
    if (artist) {
      subParts.push(artist);
    }
    const fxTag =
      overlay.audioFxLabel !== undefined ? overlay.audioFxLabel.trim() : overlay.enable8D ? '8D 环绕声场' : '';
    if (fxTag) {
      subParts.push(fxTag);
    }
    const subText = subParts.join('  ·  ');
    const isDouyinPortrait = isPortrait && scene.safeAreaPreset === 'douyin';
    const maxTextWidth = w * (isDouyinPortrait ? 0.7 : isPortrait ? 0.76 : 0.76);

    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    // 主标题自适配字号（杜绝长歌名在竖屏横向压扁）
    const baseTitleSize = Math.round(unit * (isPortrait ? 0.066 : 0.064));
    const minTitleSize = Math.round(unit * (isPortrait ? 0.042 : 0.04));
    const titleFontSize = resolveFitFontSize(
      ctx,
      title,
      600,
      baseTitleSize,
      minTitleSize,
      SERIF_FONT_STACK,
      maxTextWidth
    );
    ctx.font = `600 ${titleFontSize}px ${SERIF_FONT_STACK}`;
    const titleW = Math.min(maxTextWidth, ctx.measureText(title).width);

    const subY = titleY + unit * (isPortrait ? 0.062 : 0.058);
    const subFontSize = Math.round(unit * 0.024);
    let subW = 0;
    if (subText) {
      ctx.font = `500 ${subFontSize}px ${SANS_FONT_STACK}`;
      subW = Math.min(maxTextWidth, ctx.measureText(subText).width);
    }

    // 1. 曲目可读区域柔和局部衬底（无边框羽化椭圆，按背景亮度与强拍动态托底）
    const scrimCenterY = subText ? titleY + unit * 0.032 : titleY + unit * 0.008;
    const scrimRx = Math.min(w * 0.48, Math.max(unit * 0.3, Math.max(titleW, subW) * 0.72 + unit * 0.14));
    const scrimRy = unit * (subText ? (isPortrait ? 0.132 : 0.118) : isPortrait ? 0.098 : 0.09);
    drawSoftLegibilityScrim(
      ctx,
      centerX,
      scrimCenterY,
      scrimRx,
      scrimRy,
      legibility.titleScrimAlpha,
      legibility.scrimRgb
    );

    // 2. 主标题（底层轻描边隔离亮边 + 柔和深阴影 + 洁白前景字）
    ctx.font = `600 ${titleFontSize}px ${SERIF_FONT_STACK}`;
    ctx.lineJoin = 'round';
    ctx.lineWidth = Math.max(2, titleFontSize * 0.085);
    ctx.strokeStyle = `rgba(4, 7, 12, ${legibility.strokeAlpha.toFixed(3)})`;
    ctx.strokeText(title, centerX, titleY, maxTextWidth);

    ctx.shadowColor = `rgba(0, 0, 0, ${legibility.shadowAlpha.toFixed(3)})`;
    ctx.shadowBlur = 18;
    ctx.shadowOffsetY = 2;
    ctx.fillStyle = '#fafdfc';
    ctx.fillText(title, centerX, titleY, maxTextWidth);

    // 3. 副标题（歌手 + 声场标识）
    if (subText) {
      const fitSubSize = resolveFitFontSize(
        ctx,
        subText,
        500,
        subFontSize,
        Math.round(unit * 0.019),
        SANS_FONT_STACK,
        maxTextWidth
      );
      ctx.font = `500 ${fitSubSize}px ${SANS_FONT_STACK}`;
      ctx.shadowBlur = 0;
      ctx.shadowOffsetY = 0;
      ctx.lineWidth = Math.max(1.5, fitSubSize * 0.12);
      ctx.strokeStyle = `rgba(4, 7, 12, ${(legibility.strokeAlpha * 0.9).toFixed(3)})`;
      ctx.strokeText(subText, centerX, subY, maxTextWidth);

      ctx.shadowColor = `rgba(0, 0, 0, ${legibility.shadowAlpha.toFixed(3)})`;
      ctx.shadowBlur = 12;
      ctx.shadowOffsetY = 1.5;
      ctx.fillStyle = 'rgba(241, 248, 245, 0.88)';
      ctx.fillText(subText, centerX, subY, maxTextWidth);
    }

    // 4. 极细主题强调分割线
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;
    const ruleW = unit * 0.072;
    const ruleY = subText ? subY + unit * 0.036 : titleY + unit * 0.054;
    ctx.fillStyle = hexToRgba(accent, 0.78);
    ctx.fillRect(centerX - ruleW * 0.5, ruleY, ruleW, 1.8);
    ctx.restore();
  }

  /**
   * 绘制单语同步动态歌词（升级景深离焦逐字流光 / 电影单行扫色 / AE 级杂志潮流爆发排版 + 自适应局部可读衬底）
   */
  private drawLyrics(
    ctx: CanvasRenderingContext2D,
    scene: MusicVisualScene,
    overlay: ForegroundOverlayContext,
    timeSec: number,
    audio: EngineAudioFrame,
    centerX: number,
    w: number,
    h: number,
    unit: number,
    accent: string,
    isPortrait: boolean,
    legibility: TextLegibilityProfile
  ): void {
    const timeline = resolveLyricTimelineState(overlay.lyrics, timeSec, scene.lyricOffsetSec);
    if (timeline.activeIndex < 0) {
      return;
    }

    const lyricScale = resolveLyricScale(scene.lyricScale);
    const minScaleFactor = Math.min(1.15, lyricScale);
    const baseY = isPortrait ? h * 0.695 : h * 0.72;
    const baseFontSize = Math.round(unit * (isPortrait ? 0.037 : 0.034) * lyricScale);
    const minFontSize = Math.round(unit * (isPortrait ? 0.026 : 0.024) * minScaleFactor);
    const isDouyinPortrait = isPortrait && scene.safeAreaPreset === 'douyin';
    const maxLineW = w * (isDouyinPortrait ? 0.68 : isPortrait ? 0.74 : 0.72);

    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    if (scene.lyricStyle === 'editorial-kinetic') {
      this.drawEditorialKineticLyrics(
        ctx,
        scene,
        overlay,
        timeline,
        audio,
        centerX,
        w,
        h,
        unit,
        accent,
        isPortrait,
        legibility
      );
      ctx.restore();
      return;
    }

    if (scene.lyricStyle === 'cinema-line') {
      const activeText = overlay.lyrics[timeline.activeIndex]?.text ?? '';
      if (activeText) {
        const entryAlpha = 0.25 + timeline.transitionProgress * 0.75;
        const entryLift = (1 - timeline.transitionProgress) * 7;
        const y = baseY + entryLift;
        const fitSize = resolveFitFontSize(ctx, activeText, 600, baseFontSize, minFontSize, SERIF_FONT_STACK, maxLineW);
        ctx.font = `600 ${fitSize}px ${SERIF_FONT_STACK}`;
        const measuredW = Math.min(maxLineW, ctx.measureText(activeText).width);

        // 电影单行局部柔和衬底（随入场淡入与背景亮度平滑护航）
        drawSoftLegibilityScrim(
          ctx,
          centerX,
          y + fitSize * 0.16,
          Math.min(w * 0.48, Math.max(unit * 0.28, measuredW * 0.72 + unit * 0.13)),
          Math.max(fitSize * 2.1, unit * 0.095),
          legibility.lyricScrimAlpha * entryAlpha,
          legibility.scrimRgb
        );

        const drawnW = this.drawLiquidGlowText(
          ctx,
          activeText,
          centerX,
          y,
          maxLineW,
          fitSize,
          timeline.lineProgress,
          accent,
          audio,
          entryAlpha,
          legibility
        );

        // 电影单行下方克制的流光进度细丝
        const guideW = Math.min(maxLineW * 0.48, Math.max(unit * 0.14, drawnW * 0.42));
        const guideY = y + fitSize * 0.88;
        ctx.fillStyle = `rgba(255, 255, 255, ${(0.14 * entryAlpha).toFixed(3)})`;
        ctx.fillRect(centerX - guideW * 0.5, guideY, guideW, 1.5);
        ctx.fillStyle = hexToRgba(accent, 0.86 * entryAlpha);
        ctx.fillRect(centerX - guideW * 0.5, guideY, guideW * timeline.lineProgress, 1.5);
      }
      ctx.restore();
      return;
    }

    // focus-depth：AE 级真实景深离焦虚化 + 当前句逐字/智能流光扫色 + 局部柔和护航衬底
    const lineStep = Math.min(baseFontSize * 1.62, h * (isPortrait ? 0.068 : 0.092));
    const startIdx = Math.max(0, timeline.activeIndex - 2);
    const endIdx = Math.min(overlay.lyrics.length - 1, timeline.activeIndex + 2);

    const activeSample = overlay.lyrics[timeline.activeIndex]?.text ?? '';
    ctx.font = `600 ${baseFontSize}px ${SERIF_FONT_STACK}`;
    const activeW = Math.min(maxLineW, ctx.measureText(activeSample).width);
    drawSoftLegibilityScrim(
      ctx,
      centerX,
      baseY,
      Math.min(w * 0.48, Math.max(unit * 0.34, activeW * 0.72 + unit * 0.15)),
      lineStep * 1.95,
      legibility.lyricScrimAlpha,
      legibility.scrimRgb
    );

    for (let i = startIdx; i <= endIdx; i += 1) {
      const delta = i - timeline.displayIndex;
      const absDelta = Math.abs(delta);
      if (absDelta > 1.58) {
        continue;
      }

      const y = baseY + delta * lineStep;
      const depth = Math.min(1, absDelta);
      const isFocused = absDelta < 0.34;
      const alpha = Math.max(0, (1 - depth * 0.68) * (1 - Math.max(0, absDelta - 1) * 1.8));
      const beatPulse = isFocused ? 1 + audio.beat * 0.022 : 1;
      const scale = (1 - depth * 0.17) * beatPulse;
      const lineText = overlay.lyrics[i]!.text;
      const fitSize = resolveFitFontSize(
        ctx,
        lineText,
        isFocused ? 600 : 400,
        baseFontSize,
        minFontSize,
        SERIF_FONT_STACK,
        maxLineW
      );

      ctx.save();
      ctx.translate(centerX, y);
      ctx.scale(scale, scale);

      if (isFocused) {
        ctx.font = `600 ${fitSize}px ${SERIF_FONT_STACK}`;
        const sweep = i === timeline.activeIndex ? timeline.lineProgress : delta < 0 ? 1 : 0;
        this.drawLiquidGlowText(ctx, lineText, 0, 0, maxLineW, fitSize, sweep, accent, audio, alpha, legibility);
      } else {
        // 上下非活跃句叠加真实光学景深离焦虚化（随距离平滑递进，上限 3.4px 保性能）
        const blurPx = Math.min(3.4, Math.max(0, (absDelta - 0.3) * 2.15));
        if (blurPx > 0.2) {
          ctx.filter = `blur(${blurPx.toFixed(2)}px)`;
        }
        ctx.font = `400 ${fitSize}px ${SERIF_FONT_STACK}`;
        ctx.shadowColor = `rgba(0, 0, 0, ${(legibility.shadowAlpha * 0.65).toFixed(3)})`;
        ctx.shadowBlur = 8;
        const dimFactor = delta < 0 ? 0.84 : 0.94;
        ctx.fillStyle = `rgba(236, 245, 241, ${(alpha * dimFactor).toFixed(3)})`;
        ctx.fillText(lineText, 0, 0, maxLineW);
        ctx.filter = 'none';
      }

      ctx.restore();
    }

    ctx.restore();
  }

  /**
   * 渲染逐字/智能流光扫色单行歌词（轻暗边护航 + 底层霜白未唱态 + 渐变裁切流光已唱层 + 主题色扫光前沿）
   *
   * @returns 实际绘制宽度（逻辑像素），供伴随装饰细线精确对齐
   */
  private drawLiquidGlowText(
    ctx: CanvasRenderingContext2D,
    text: string,
    x: number,
    y: number,
    maxWidth: number,
    fontSize: number,
    sweepProgress: number,
    accent: string,
    audio: EngineAudioFrame,
    alpha: number,
    legibility: TextLegibilityProfile
  ): number {
    const measuredW = ctx.measureText(text).width;
    const drawnW = Math.max(1, Math.min(measuredW, maxWidth));
    const clampedAlpha = Math.min(1, Math.max(0, alpha));
    const progress = Math.min(1, Math.max(0, sweepProgress));

    let textLeft = x - drawnW * 0.5;
    if (ctx.textAlign === 'left' || ctx.textAlign === 'start') {
      textLeft = x;
    } else if (ctx.textAlign === 'right' || ctx.textAlign === 'end') {
      textLeft = x - drawnW;
    }

    // 1. 未唱底层：极细暗边护航 + 清晰霜白 + 电影压暗阴影，确保亮景下整句在扫色前就清晰可读
    ctx.save();
    ctx.lineJoin = 'round';
    ctx.lineWidth = Math.max(1.8, fontSize * 0.095);
    ctx.strokeStyle = `rgba(4, 7, 12, ${(legibility.strokeAlpha * clampedAlpha).toFixed(3)})`;
    ctx.strokeText(text, x, y, maxWidth);

    ctx.shadowColor = `rgba(0, 0, 0, ${(legibility.shadowAlpha * clampedAlpha).toFixed(3)})`;
    ctx.shadowBlur = 16;
    ctx.shadowOffsetY = 2;
    ctx.fillStyle = `rgba(238, 247, 243, ${(0.52 * clampedAlpha).toFixed(3)})`;
    ctx.fillText(text, x, y, maxWidth);
    ctx.restore();

    if (progress <= 0.002) {
      return drawnW;
    }

    // 2. 流光已唱层：水平渐变羽化扫色 + 扫光前沿主题强调色辉光
    ctx.save();
    const feather = Math.min(0.16, Math.max(0.06, (fontSize * 0.95) / drawnW));
    const grad = ctx.createLinearGradient(textLeft, 0, textLeft + drawnW, 0);
    const solidEnd = Math.max(0, Math.min(1, progress - feather));
    const tipPos = Math.max(solidEnd, Math.min(1, progress));
    const fadeEnd = Math.min(1, progress + feather * 0.72);

    grad.addColorStop(0, `rgba(255, 255, 255, ${clampedAlpha.toFixed(3)})`);
    if (solidEnd > 0.001) {
      grad.addColorStop(solidEnd, `rgba(255, 255, 255, ${clampedAlpha.toFixed(3)})`);
    }
    if (progress < 0.995) {
      grad.addColorStop(tipPos, hexToRgba(accent, clampedAlpha));
      if (fadeEnd > tipPos + 0.001) {
        grad.addColorStop(fadeEnd, 'rgba(255, 255, 255, 0)');
      }
      if (fadeEnd < 0.999) {
        grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
      }
    } else {
      grad.addColorStop(1, `rgba(255, 255, 255, ${clampedAlpha.toFixed(3)})`);
    }

    ctx.shadowColor = hexToRgba(accent, (0.58 + audio.beat * 0.24) * clampedAlpha);
    ctx.shadowBlur = 12 + audio.beat * 8;
    ctx.shadowOffsetY = 0;
    ctx.fillStyle = grad;
    ctx.fillText(text, x, y, maxWidth);
    ctx.restore();

    return drawnW;
  }

  /**
   * 绘制 AE 级「杂志潮流爆发排版（editorial-kinetic）」：
   * 上层细体节奏铺垫 + 编号微标 + 核心爆发衬线大字（强拍张力放大与流光扫色）+ 柔和下句预告 + 局部护航衬底
   */
  private drawEditorialKineticLyrics(
    ctx: CanvasRenderingContext2D,
    scene: MusicVisualScene,
    overlay: ForegroundOverlayContext,
    timeline: LyricTimelineState,
    audio: EngineAudioFrame,
    centerX: number,
    w: number,
    h: number,
    unit: number,
    accent: string,
    isPortrait: boolean,
    legibility: TextLegibilityProfile
  ): void {
    const activeLine = overlay.lyrics[timeline.activeIndex];
    if (!activeLine?.text) {
      return;
    }

    const phrases = splitEditorialPhrases(activeLine.text);
    const hasLead = phrases.lead.length > 0;
    const leadChars = [...phrases.lead].length;
    const heroChars = Math.max(1, [...phrases.hero].length);
    const leadWeight = hasLead ? leadChars / (leadChars + heroChars) : 0;

    const leadSweep = hasLead ? Math.min(1, Math.max(0, timeline.lineProgress / Math.max(0.15, leadWeight))) : 1;
    const heroSweep = hasLead
      ? Math.min(1, Math.max(0, (timeline.lineProgress - leadWeight) / Math.max(0.15, 1 - leadWeight)))
      : timeline.lineProgress;

    const entry = timeline.transitionProgress;
    const isEven = timeline.activeIndex % 2 === 0;
    const isDouyinPortrait = isPortrait && scene.safeAreaPreset === 'douyin';
    const maxLineW = w * (isDouyinPortrait ? 0.68 : isPortrait ? 0.72 : 0.74);
    const baseY = isPortrait ? h * 0.675 : h * 0.7;
    const sideShift = isPortrait ? 0 : (isEven ? -1 : 1) * w * 0.032;
    const entrySlideX = isPortrait ? 0 : (1 - entry) * (isEven ? -26 : 26);
    const entryLiftY = (1 - entry) * 14;
    const entryAlpha = Math.min(1, 0.18 + entry * 0.82);
    const anchorX = centerX + sideShift;

    // 预估核心爆发大字尺寸，用于先铺一层覆盖整组杂志排版的柔和椭圆衬底
    const lyricScale = resolveLyricScale(scene.lyricScale);
    const minScaleFactor = Math.min(1.15, lyricScale);
    const verticalSpread = Math.min(1.32, Math.max(0.82, 0.52 + lyricScale * 0.48));
    const baseHeroSize = Math.round(unit * (isPortrait ? 0.056 : 0.055) * lyricScale);
    const heroFontSize = resolveFitFontSize(
      ctx,
      phrases.hero,
      700,
      baseHeroSize,
      Math.round(unit * 0.03 * minScaleFactor),
      SERIF_FONT_STACK,
      maxLineW
    );
    ctx.font = `700 ${heroFontSize}px ${SERIF_FONT_STACK}`;
    const heroEstW = Math.min(maxLineW, ctx.measureText(phrases.hero).width);
    drawSoftLegibilityScrim(
      ctx,
      anchorX,
      baseY,
      Math.min(w * 0.48, Math.max(unit * 0.34, heroEstW * 0.74 + unit * 0.15)),
      unit * (isPortrait ? 0.165 : 0.16) * verticalSpread,
      legibility.lyricScrimAlpha * Math.min(1, entryAlpha + 0.18),
      legibility.scrimRgb
    );

    // 1. 上层：杂志编号微标（01 //）与铺垫短语
    const baseLeadFontSize = Math.round(unit * (isPortrait ? 0.025 : 0.024) * lyricScale);
    const leadFontSize = hasLead
      ? resolveFitFontSize(
          ctx,
          phrases.lead,
          500,
          baseLeadFontSize,
          Math.round(unit * 0.019 * minScaleFactor),
          SANS_FONT_STACK,
          maxLineW * 0.84
        )
      : baseLeadFontSize;
    const leadY = baseY - unit * (isPortrait ? 0.068 : 0.066) * verticalSpread + entryLiftY * 0.65;
    const indexTag = `${String(timeline.activeIndex + 1).padStart(2, '0')} //`;

    ctx.save();
    ctx.translate(anchorX - entrySlideX * 0.45, leadY);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    if (hasLead) {
      ctx.font = `500 ${leadFontSize}px ${SANS_FONT_STACK}`;
      const leadDrawnW = this.drawLiquidGlowText(
        ctx,
        phrases.lead,
        0,
        0,
        maxLineW * 0.86,
        leadFontSize,
        leadSweep,
        accent,
        audio,
        entryAlpha * 0.92,
        legibility
      );

      // 左侧紧贴杂志序号角标
      const tagSize = Math.round(unit * 0.017 * Math.min(1.3, Math.max(0.8, lyricScale)));
      ctx.font = `600 ${tagSize}px ${MONO_FONT_STACK}`;
      ctx.textAlign = 'right';
      ctx.shadowColor = `rgba(0, 0, 0, ${(legibility.shadowAlpha * entryAlpha).toFixed(3)})`;
      ctx.shadowBlur = 8;
      ctx.fillStyle = hexToRgba(accent, 0.92 * entryAlpha);
      ctx.fillText(indexTag, -leadDrawnW * 0.5 - 10, 0);
    } else {
      const tagSize = Math.round(unit * 0.018 * Math.min(1.3, Math.max(0.8, lyricScale)));
      ctx.font = `600 ${tagSize}px ${MONO_FONT_STACK}`;
      ctx.shadowColor = `rgba(0, 0, 0, ${(legibility.shadowAlpha * entryAlpha).toFixed(3)})`;
      ctx.shadowBlur = 8;
      ctx.fillStyle = hexToRgba(accent, 0.9 * entryAlpha);
      ctx.fillText(`${indexTag} LYRIC`, 0, 0);
    }
    ctx.restore();

    // 2. 主层：超大高对比衬线爆发大字（按实际宽度自适配字号，杜绝横压畸变与越界）
    const dropTension = 1 + audio.beat * 0.048 * Math.min(1.3, 0.6 + scene.intensity * 0.4);
    const kineticSkew = (1 - entry) * (isEven ? -0.1 : 0.1);
    const heroY = baseY + (hasLead ? unit * 0.008 : 0) + entryLiftY;

    ctx.save();
    ctx.translate(anchorX + entrySlideX, heroY);
    ctx.scale(dropTension, dropTension);
    if (Math.abs(kineticSkew) > 0.002) {
      ctx.transform(1, 0, kineticSkew, 1, 0, 0);
    }
    ctx.font = `700 ${heroFontSize}px ${SERIF_FONT_STACK}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    const heroDrawnW = this.drawLiquidGlowText(
      ctx,
      phrases.hero,
      0,
      0,
      maxLineW,
      heroFontSize,
      heroSweep,
      accent,
      audio,
      entryAlpha,
      legibility
    );

    // 核心大字下方潮流强调横杠（随流光进度与鼓点伸展）
    const barY = heroFontSize * 0.72;
    const barTotalW = Math.min(maxLineW * 0.75, Math.max(unit * 0.16, heroDrawnW * 0.64));
    ctx.fillStyle = `rgba(255, 255, 255, ${(0.16 * entryAlpha).toFixed(3)})`;
    ctx.fillRect(-barTotalW * 0.5, barY, barTotalW, 2.2);
    ctx.fillStyle = hexToRgba(accent, 0.94 * entryAlpha);
    ctx.fillRect(-barTotalW * 0.5, barY, barTotalW * Math.max(0.08, heroSweep), 2.2);
    ctx.restore();

    // 3. 底层：极克制的下一句虚化节奏预告，衔接整曲呼吸律动
    const nextLine = overlay.lyrics[timeline.activeIndex + 1];
    if (nextLine?.text) {
      const nextY = baseY + unit * (isPortrait ? 0.078 : 0.082) * verticalSpread;
      ctx.save();
      ctx.filter = 'blur(1.2px)';
      ctx.font = `400 ${Math.round(unit * (isPortrait ? 0.022 : 0.021) * lyricScale)}px ${SANS_FONT_STACK}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.shadowColor = `rgba(0, 0, 0, ${(legibility.shadowAlpha * 0.6 * entryAlpha).toFixed(3)})`;
      ctx.shadowBlur = 8;
      ctx.fillStyle = `rgba(232, 242, 238, ${(0.34 * entryAlpha).toFixed(3)})`;
      ctx.fillText(nextLine.text, anchorX, nextY, maxLineW * 0.84);
      ctx.filter = 'none';
      ctx.restore();
    }
  }

  /**
   * 绘制底部极细裁剪区间进度条与克制时间码
   */
  private drawProgressTrack(
    ctx: CanvasRenderingContext2D,
    timeSec: number,
    audio: EngineAudioFrame,
    centerX: number,
    w: number,
    h: number,
    unit: number,
    accent: string,
    isPortrait: boolean
  ): void {
    const clipSpan = Math.max(1, audio.trimEndSec - audio.trimStartSec);
    const elapsedInClip = Math.min(clipSpan, Math.max(0, timeSec - audio.trimStartSec));
    const progress = elapsedInClip / clipSpan;

    const barW = w * (isPortrait ? 0.56 : 0.44);
    const barX = centerX - barW * 0.5;
    const barY = h * (isPortrait ? 0.802 : 0.856);
    const barH = 2.4;

    ctx.save();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
    ctx.fillRect(barX, barY, barW, barH);

    ctx.fillStyle = accent;
    ctx.fillRect(barX, barY, barW * progress, barH);

    // 进度前端微光圆点
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(barX + barW * progress, barY + barH * 0.5, 2.5, 0, Math.PI * 2);
    ctx.fill();

    const clockSize = Math.round(unit * 0.017);
    ctx.font = `500 ${clockSize}px ${MONO_FONT_STACK}`;
    ctx.fillStyle = 'rgba(232, 240, 236, 0.54)';
    ctx.textBaseline = 'top';
    ctx.textAlign = 'left';
    ctx.fillText(formatClockTime(elapsedInClip), barX, barY + 8);

    ctx.textAlign = 'right';
    ctx.fillText(formatClockTime(clipSpan), barX + barW, barY + 8);
    ctx.restore();
  }
}
