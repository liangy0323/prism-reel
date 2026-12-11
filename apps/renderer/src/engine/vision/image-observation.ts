import type { DirectorImageObservation, MusicVisualBackgroundImage, MusicVisualScene } from '@prism-reel/shared';

/**
 * 每维最多采样 96 个像素，读回范围与输入图片尺寸无关。
 */
const SIZE = 96;
const FOCUS_SIZE = 64;
const MAX_VARIANTS = 8;
const observations = new WeakMap<HTMLImageElement, Map<string, DirectorImageObservation>>();
const imageFocus = new WeakMap<HTMLImageElement, DirectorImageObservation['salientFocus'] | null>();

/**
 * 采样整张原图的亮度边缘，查找可能位于当前画幅之外的构图主体。
 * 无显著边缘时缓存空值，由调用方采用当前布局的焦点。
 *
 * @param image 已解码项目图片。
 * @param ctx 本次视觉观测使用的离屏画布上下文，计算时会重置画布尺寸。
 * @returns 原图归一化坐标中的显著边缘重心。
 */
const resolveImageFocus = (
  image: HTMLImageElement,
  ctx: CanvasRenderingContext2D
): DirectorImageObservation['salientFocus'] | null => {
  const cached = imageFocus.get(image);
  if (cached !== undefined) return cached;
  ctx.canvas.width = FOCUS_SIZE;
  ctx.canvas.height = FOCUS_SIZE;
  ctx.drawImage(image, 0, 0, FOCUS_SIZE, FOCUS_SIZE);
  const { data } = ctx.getImageData(0, 0, FOCUS_SIZE, FOCUS_SIZE);
  const previousRow = new Float32Array(FOCUS_SIZE);
  let energy = 0;
  let focusX = 0;
  let focusY = 0;
  for (let y = 0; y < FOCUS_SIZE; y++) {
    let previousPixel = 0;
    for (let x = 0; x < FOCUS_SIZE; x++) {
      const index = (y * FOCUS_SIZE + x) * 4;
      const brightness = (0.2126 * data[index]! + 0.7152 * data[index + 1]! + 0.0722 * data[index + 2]!) / 255;
      if (x > 1 && x < FOCUS_SIZE - 2 && y > 1 && y < FOCUS_SIZE - 2) {
        const edge = Math.max(0, Math.abs(brightness - previousPixel) + Math.abs(brightness - previousRow[x]!) - 0.06);
        energy += edge;
        focusX += (x + 0.5) * edge;
        focusY += (y + 0.5) * edge;
      }
      previousPixel = brightness;
      previousRow[x] = brightness;
    }
  }
  const focus: DirectorImageObservation['salientFocus'] | null = energy
    ? [
        Math.round((focusX * 100) / (energy * FOCUS_SIZE)) / 100,
        Math.round((focusY * 100) / (energy * FOCUS_SIZE)) / 100,
      ]
    : null;
  imageFocus.set(image, focus);
  return focus;
};

/**
 * 采用舞台着色器静态基准的纹理窗口，容纳模式还保留画幅内的氛围边缘。
 */
const resolveTextureWindow = (
  imageRatio: number,
  stageRatio: number,
  layout: Pick<MusicVisualBackgroundImage, 'fitMode' | 'focalX' | 'focalY' | 'zoom' | 'drift' | 'panParallax'>
) => {
  const { focalX, focalY, zoom, fitMode } = layout;
  if (fitMode === 'contain') {
    const width = Math.max(1, stageRatio / imageRatio) / zoom;
    const height = Math.max(1, imageRatio / stageRatio) / zoom;
    return { width, height, x: 0.5 - width / 2 + (focalX - 0.5) * 0.25, y: 0.5 - height / 2 + (focalY - 0.5) * 0.25 };
  }
  const paddedZoom = zoom * (1 + layout.panParallax * 0.028 + layout.drift * 0.018);
  const width = Math.min(1, stageRatio / imageRatio) / paddedZoom;
  const height = Math.min(1, imageRatio / stageRatio) / paddedZoom;
  return {
    width,
    height,
    x: Math.max(0, Math.min(1 - width, focalX - width / 2)),
    y: Math.max(0, Math.min(1 - height, focalY - height / 2)),
  };
};

/**
 * 按实际画幅采样主色与歌词区亮度，并以全图边缘重心提供构图建议。
 * 同一解码图片共享全图焦点，各裁切方案独立缓存。取样失败时返回空，允许继续纯文本创作。
 *
 * @param image 已在工作区解码的本地图片。
 * @param assetId 图片在项目内的受控标识。
 * @param scene 决定裁切、歌词布局和画布底色的当前场景。
 * @returns 供导演读取的观测摘要，图片或画布不可用时返回空。
 */
export const observeDirectorImage = (
  image: HTMLImageElement,
  assetId: string,
  scene: Pick<MusicVisualScene, 'aspectRatio' | 'backgroundImage' | 'lyricStyle' | 'palette'>
): DirectorImageObservation | null => {
  const width = image.naturalWidth;
  const height = image.naturalHeight;
  if (!width || !height || typeof document === 'undefined') return null;
  const layout = scene.backgroundImage ?? {
    fitMode: 'cover' as const,
    focalX: 0.5,
    focalY: 0.5,
    zoom: 1,
    drift: 0,
    panParallax: 0,
  };
  const [aspectW = 1, aspectH = 1] = scene.aspectRatio.split(':').map(Number);
  const frame = resolveTextureWindow(width / height, aspectW / aspectH, layout);
  const key = [
    assetId,
    scene.aspectRatio,
    frame.x,
    frame.y,
    frame.width,
    frame.height,
    scene.lyricStyle,
    scene.palette.bg,
  ].join(':');
  const variants = observations.get(image) ?? new Map<string, DirectorImageObservation>();
  const cached = variants.get(key);
  if (cached) {
    variants.delete(key);
    variants.set(key, cached);
    return cached;
  }
  try {
    const canvas = document.createElement('canvas');
    canvas.width = SIZE;
    canvas.height = SIZE;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;
    ctx.fillStyle = scene.palette.bg;
    ctx.fillRect(0, 0, SIZE, SIZE);
    if (layout.fitMode === 'contain') {
      ctx.globalAlpha = 0.23;
      ctx.filter = 'blur(5px)';
      ctx.drawImage(image, 0, 0, SIZE, SIZE);
      ctx.filter = 'none';
      ctx.globalAlpha = 1;
    }
    ctx.drawImage(
      image,
      (-frame.x * SIZE) / frame.width,
      (-frame.y * SIZE) / frame.height,
      SIZE / frame.width,
      SIZE / frame.height
    );

    const { data } = ctx.getImageData(0, 0, SIZE, SIZE);
    const count = new Uint16Array(512);
    const red = new Uint32Array(512);
    const green = new Uint32Array(512);
    const blue = new Uint32Array(512);
    let temperature = 0;
    let zoneLuma = 0;
    let zoneCount = 0;
    const portrait = aspectW < aspectH;
    const lineLyrics = scene.lyricStyle === 'cinema-line';
    const baselineY = scene.lyricStyle === 'editorial-kinetic' ? (portrait ? 0.675 : 0.7) : portrait ? 0.695 : 0.72;
    const lyricTop = Math.floor(SIZE * (baselineY - (lineLyrics ? 0.045 : 0.12)));
    const lyricBottom = Math.ceil(SIZE * (baselineY + (lineLyrics ? 0.055 : 0.15)));
    for (let y = 0; y < SIZE; y++) {
      for (let x = 0; x < SIZE; x++) {
        const i = y * SIZE + x;
        const r = data[i * 4]!;
        const g = data[i * 4 + 1]!;
        const b = data[i * 4 + 2]!;
        const bin = (r >> 5) * 64 + (g >> 5) * 8 + (b >> 5);
        count[bin]!++;
        red[bin]! += r;
        green[bin]! += g;
        blue[bin]! += b;
        temperature += r - b;
        const brightness = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
        if (x >= 8 && x < 88 && y >= lyricTop && y < lyricBottom) {
          zoneLuma += brightness;
          zoneCount++;
        }
      }
    }
    const dominantColors = Array.from(count.keys())
      .filter((bin) => count[bin]! > 0)
      .sort((a, b) => count[b]! - count[a]!)
      .slice(0, 3)
      .map(
        (bin) =>
          '#' +
          [red, green, blue]
            .map((channel) =>
              Math.round(channel[bin]! / count[bin]!)
                .toString(16)
                .padStart(2, '0')
            )
            .join('')
      );
    const round = (value: number): number => Math.round(value * 100) / 100;
    const warmth = temperature / (SIZE * SIZE);
    const lyricZoneLuma = round(zoneLuma / zoneCount);
    const result: DirectorImageObservation = {
      assetId,
      aspectRatio: scene.aspectRatio,
      dominantColors,
      tone: warmth > 12 ? 'warm' : warmth < -12 ? 'cool' : 'neutral',
      lyricZoneLuma,
      recommendedMinDim: round(Math.max(0, Math.min(0.85, 1 - 0.42 / Math.max(0.42, lyricZoneLuma)))),
      salientFocus: resolveImageFocus(image, ctx) ?? [layout.focalX, layout.focalY],
    };
    if (variants.size >= MAX_VARIANTS) {
      const oldest = variants.keys().next().value;
      if (oldest) variants.delete(oldest);
    }
    variants.set(key, result);
    observations.set(image, variants);
    return result;
  } catch {
    return null;
  }
};
