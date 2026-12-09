import type { MusicVisualScene } from '@prism-reel/shared';

import { resolveLyricTimelineState } from '../lyrics/lrc-parser';
import type { EngineAudioFrame, ForegroundOverlayContext } from '../types';
import { hexToRgb01 } from '../webgl/color';

const SERIF_FONT_STACK = '"Noto Serif SC", "Songti SC", "STSong", "PingFang SC", Georgia, serif';
const SANS_FONT_STACK = '"PingFang SC", "Microsoft YaHei UI", "Segoe UI", system-ui, sans-serif';
const MONO_FONT_STACK = '"JetBrains Mono", "Cascadia Mono", Consolas, monospace';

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
    pixelRatio = 2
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

    this.drawChannelWatermark(ctx, overlay.channelWatermark, w, h, unit, isPortrait);

    if (overlay.enable8D) {
      this.drawSpatialPanRail(ctx, centerX, h, unit, audio, accent, isPortrait);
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
      hasVisibleLyrics
    );

    this.drawTrackEditorial(ctx, overlay, centerX, titleY, w, unit, accent, isPortrait);

    if (hasVisibleLyrics) {
      this.drawLyrics(ctx, scene, overlay, timeSec, centerX, w, h, unit, isPortrait);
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
    hasVisibleLyrics: boolean
  ): number {
    if (scene.foregroundMode === 'vinyl-disc') {
      const discY = isPortrait ? h * 0.295 : isSquare ? h * 0.275 : hasVisibleLyrics ? h * 0.262 : h * 0.305;
      const radius = unit * (isPortrait ? 0.168 : hasVisibleLyrics ? 0.134 : 0.145);
      this.drawVinylDisc(ctx, centerX, discY, radius, timeSec * scene.speed, audio, scene, accent);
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
    accent: string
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

    // 中央定制唱片厂牌圆标
    const labelR = radius * 0.33 * (1 + audio.beat * 0.035);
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
   * 绘制电影级曲目主标题、歌手副标题与极细强调分割线
   */
  private drawTrackEditorial(
    ctx: CanvasRenderingContext2D,
    overlay: ForegroundOverlayContext,
    centerX: number,
    titleY: number,
    w: number,
    unit: number,
    accent: string,
    isPortrait: boolean
  ): void {
    const title = overlay.trackTitle.trim() || '未命名音乐视效';
    const artist = overlay.artist.trim();
    const subParts: string[] = [];
    if (artist) {
      subParts.push(artist);
    }
    if (overlay.enable8D) {
      subParts.push('8D 环绕声场');
    }
    const subText = subParts.join('  ·  ');
    const maxTextWidth = w * (isPortrait ? 0.76 : 0.78);

    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    // 主标题
    const titleFontSize = Math.round(unit * (isPortrait ? 0.068 : 0.064));
    ctx.font = `600 ${titleFontSize}px ${SERIF_FONT_STACK}`;
    ctx.shadowColor = 'rgba(0, 0, 0, 0.58)';
    ctx.shadowBlur = 16;
    ctx.shadowOffsetY = 2;
    ctx.fillStyle = '#f8fbfa';
    ctx.fillText(title, centerX, titleY, maxTextWidth);

    // 副标题（歌手 + 8D 标识）
    const subY = titleY + unit * (isPortrait ? 0.064 : 0.058);
    if (subText) {
      ctx.font = `500 ${Math.round(unit * 0.024)}px ${SANS_FONT_STACK}`;
      ctx.shadowBlur = 10;
      ctx.fillStyle = 'rgba(235, 243, 240, 0.78)';
      ctx.fillText(subText, centerX, subY, maxTextWidth);
    }

    // 极细主题强调分割线
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;
    const ruleW = unit * 0.072;
    const ruleY = subText ? subY + unit * 0.036 : titleY + unit * 0.054;
    ctx.fillStyle = hexToRgba(accent, 0.64);
    ctx.fillRect(centerX - ruleW * 0.5, ruleY, ruleW, 1.8);
    ctx.restore();
  }

  /**
   * 绘制单语同步歌词（三行景深弹簧滚动 / 底部电影单行字幕）
   */
  private drawLyrics(
    ctx: CanvasRenderingContext2D,
    scene: MusicVisualScene,
    overlay: ForegroundOverlayContext,
    timeSec: number,
    centerX: number,
    w: number,
    h: number,
    unit: number,
    isPortrait: boolean
  ): void {
    const timeline = resolveLyricTimelineState(overlay.lyrics, timeSec, scene.lyricOffsetSec);
    if (timeline.activeIndex < 0) {
      return;
    }

    const baseY = isPortrait ? h * 0.695 : h * 0.72;
    const fontSize = Math.round(unit * (isPortrait ? 0.037 : 0.034));
    const maxLineW = w * (isPortrait ? 0.74 : 0.72);

    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    if (scene.lyricStyle === 'cinema-line') {
      const activeText = overlay.lyrics[timeline.activeIndex]?.text ?? '';
      if (activeText) {
        const entryAlpha = 0.25 + timeline.transitionProgress * 0.75;
        const entryLift = (1 - timeline.transitionProgress) * 6;
        ctx.font = `500 ${fontSize}px ${SERIF_FONT_STACK}`;
        ctx.shadowColor = 'rgba(0, 0, 0, 0.65)';
        ctx.shadowBlur = 14;
        ctx.fillStyle = `rgba(255, 255, 255, ${entryAlpha.toFixed(3)})`;
        ctx.fillText(activeText, centerX, baseY + entryLift, maxLineW);
      }
      ctx.restore();
      return;
    }

    // focus-depth：确定性三行景深弹簧滚动
    const lineStep = fontSize * 1.56;
    const startIdx = Math.max(0, timeline.activeIndex - 2);
    const endIdx = Math.min(overlay.lyrics.length - 1, timeline.activeIndex + 2);

    for (let i = startIdx; i <= endIdx; i += 1) {
      const delta = i - timeline.displayIndex;
      const absDelta = Math.abs(delta);
      if (absDelta > 1.55) {
        continue;
      }

      const y = baseY + delta * lineStep;
      const depth = Math.min(1, absDelta);
      const alpha = Math.max(0, (1 - depth * 0.72) * (1 - Math.max(0, absDelta - 1) * 1.8));
      const scale = 1 - depth * 0.16;
      const isFocused = absDelta < 0.32;

      ctx.save();
      ctx.translate(centerX, y);
      ctx.scale(scale, scale);
      ctx.font = `${isFocused ? 600 : 400} ${fontSize}px ${SERIF_FONT_STACK}`;
      ctx.shadowColor = isFocused ? 'rgba(0, 0, 0, 0.62)' : 'rgba(0, 0, 0, 0.3)';
      ctx.shadowBlur = isFocused ? 16 : 6;
      ctx.fillStyle = `rgba(248, 252, 250, ${alpha.toFixed(3)})`;
      ctx.fillText(overlay.lyrics[i]!.text, 0, 0, maxLineW);
      ctx.restore();
    }

    ctx.restore();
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
