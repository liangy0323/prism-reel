import {
  DEFAULT_MUSIC_COVER_ASSET,
  DEFAULT_MUSIC_COVER_PLACEMENT,
  MUSIC_COVER_ANCHORS,
  MUSIC_COVER_SOURCES,
  MUSIC_COVER_STYLES,
} from '@prism-reel/shared';
import type {
  AspectRatio,
  MusicCoverAnchor,
  MusicCoverPlacement,
  MusicCoverPlacementAdvice,
  MusicCoverSource,
  MusicCoverStyle,
  MusicVisualCoverAsset,
  MusicVisualSafeAreaPreset,
  MusicVisualScene,
  StageCompositionMetrics,
  ThemePalette,
} from '@prism-reel/shared';

const COVER_SOURCE_SET = new Set<string>(MUSIC_COVER_SOURCES);
const COVER_STYLE_SET = new Set<string>(MUSIC_COVER_STYLES);
const COVER_ANCHOR_SET = new Set<string>(MUSIC_COVER_ANCHORS);

/**
 * 规整智能封面资产配置（严格默认关闭，绝不擅自启用封面遮挡纯光影舞台）
 *
 * @param raw 可选原始封面配置对象
 */
export const resolveCoverAsset = (raw?: Partial<MusicVisualCoverAsset> | null): MusicVisualCoverAsset => {
  if (!raw || typeof raw !== 'object') {
    return {
      ...DEFAULT_MUSIC_COVER_ASSET,
      placement: { ...DEFAULT_MUSIC_COVER_PLACEMENT },
    };
  }

  const source: MusicCoverSource =
    typeof raw.source === 'string' && COVER_SOURCE_SET.has(raw.source)
      ? (raw.source as MusicCoverSource)
      : DEFAULT_MUSIC_COVER_ASSET.source;
  const style: MusicCoverStyle =
    typeof raw.style === 'string' && COVER_STYLE_SET.has(raw.style)
      ? (raw.style as MusicCoverStyle)
      : DEFAULT_MUSIC_COVER_ASSET.style;
  const dataUrl = typeof raw.dataUrl === 'string' ? raw.dataUrl.trim() : '';
  const placementMode = raw.placementMode === 'manual' ? 'manual' : 'auto-ai';
  const rawPlacement = raw.placement;
  const anchor: MusicCoverAnchor =
    rawPlacement && typeof rawPlacement.anchor === 'string' && COVER_ANCHOR_SET.has(rawPlacement.anchor)
      ? rawPlacement.anchor
      : DEFAULT_MUSIC_COVER_PLACEMENT.anchor;
  const clamp = (val: unknown, min: number, max: number, fb: number): number =>
    typeof val === 'number' && Number.isFinite(val) ? Math.min(max, Math.max(min, val)) : fb;

  const placement: MusicCoverPlacement = {
    anchor,
    xRatio: clamp(rawPlacement?.xRatio, 0.08, 0.92, DEFAULT_MUSIC_COVER_PLACEMENT.xRatio),
    yRatio: clamp(rawPlacement?.yRatio, 0.1, 0.88, DEFAULT_MUSIC_COVER_PLACEMENT.yRatio),
    scale: clamp(rawPlacement?.scale, 0.65, 1.35, DEFAULT_MUSIC_COVER_PLACEMENT.scale),
    ...(rawPlacement?.reason ? { reason: rawPlacement.reason } : {}),
  };

  return {
    enabled: raw.enabled === true && Boolean(dataUrl),
    source,
    dataUrl,
    style,
    placementMode,
    placement,
    ...(raw.attribution ? { attribution: raw.attribution } : {}),
    ...(raw.extractedPalette ? { extractedPalette: { ...raw.extractedPalette } } : {}),
  };
};

/**
 * 按画幅比例、平台安全区与封面形态，将语义锚点解析为精确且不越界的舞台归一化坐标 `(xRatio, yRatio)`
 *
 * @param anchor 语义锚点名称
 * @param aspectRatio 当前画幅比例
 * @param safeAreaPreset 当前平台安全区预设
 * @param style 封面融合形态
 */
export const resolveAnchorCoordinates = (
  anchor: MusicCoverAnchor,
  aspectRatio: AspectRatio,
  safeAreaPreset: MusicVisualSafeAreaPreset,
  style: MusicCoverStyle
): { xRatio: number; yRatio: number } => {
  const isPortrait = aspectRatio === '9:16';
  const isSquare = aspectRatio === '1:1';
  const isDouyinPortrait = isPortrait && safeAreaPreset === 'douyin';
  const isBadge = style === 'corner-badge';

  if (anchor === 'center') return { xRatio: isDouyinPortrait ? 0.455 : 0.5, yRatio: 0.5 };
  if (anchor === 'bottom-right') {
    const left = resolveAnchorCoordinates('bottom-left', aspectRatio, safeAreaPreset, style);
    return { xRatio: isDouyinPortrait ? 0.64 : 1 - left.xRatio, yRatio: left.yRatio };
  }

  if (isPortrait) {
    switch (anchor) {
      case 'top-left':
        return { xRatio: isBadge ? 0.34 : 0.25, yRatio: isDouyinPortrait ? 0.22 : 0.19 };
      case 'top-right':
        return { xRatio: isDouyinPortrait ? 0.64 : isBadge ? 0.66 : 0.74, yRatio: isDouyinPortrait ? 0.22 : 0.19 };
      case 'center-top':
        return { xRatio: isDouyinPortrait ? 0.455 : 0.5, yRatio: isDouyinPortrait ? 0.235 : 0.22 };
      case 'center-left':
        return { xRatio: isBadge ? 0.33 : 0.24, yRatio: 0.45 };
      case 'bottom-left':
        return { xRatio: isBadge ? 0.34 : 0.25, yRatio: isDouyinPortrait ? 0.62 : 0.68 };
    }
  }

  if (isSquare) {
    switch (anchor) {
      case 'top-left':
        return { xRatio: isBadge ? 0.26 : 0.19, yRatio: 0.21 };
      case 'top-right':
        return { xRatio: isBadge ? 0.74 : 0.81, yRatio: 0.21 };
      case 'center-top':
        return { xRatio: 0.5, yRatio: 0.23 };
      case 'center-left':
        return { xRatio: isBadge ? 0.25 : 0.19, yRatio: 0.48 };
      case 'bottom-left':
        return { xRatio: isBadge ? 0.26 : 0.2, yRatio: 0.76 };
    }
  }

  // 16:9 横屏电影构图
  switch (anchor) {
    case 'top-left':
      return { xRatio: isBadge ? 0.19 : 0.145, yRatio: 0.24 };
    case 'top-right':
      return { xRatio: isBadge ? 0.81 : 0.855, yRatio: 0.24 };
    case 'center-top':
      return { xRatio: 0.5, yRatio: 0.23 };
    case 'center-left':
      return { xRatio: isBadge ? 0.19 : 0.155, yRatio: 0.49 };
    case 'bottom-left':
      return { xRatio: isBadge ? 0.19 : 0.155, yRatio: safeAreaPreset === 'bilibili' ? 0.72 : 0.75 };
  }
};

/**
 * 将锚点映射到 3×3 九宫格亮度矩阵的对应索引（行主序 0~8）
 */
const mapAnchorToGridCell = (anchor: MusicCoverAnchor): number => {
  switch (anchor) {
    case 'top-left':
      return 0;
    case 'center-top':
      return 1;
    case 'top-right':
      return 2;
    case 'center-left':
      return 3;
    case 'bottom-left':
      return 6;
    case 'bottom-right':
      return 8;
    case 'center':
      return 4;
  }
};

/**
 * 实时采样当前已渲染的 WebGL2 + Canvas 2D 舞台低分辨率 3×3 九宫格感知亮度与视觉复杂度分布
 *
 * @param bgCanvas 已渲染完成的背景 WebGL2 画布
 * @param fgCanvas 已渲染完成的前景 Canvas 2D 画布
 */
export const sampleStageCompositionMetrics = (
  bgCanvas: HTMLCanvasElement,
  fgCanvas?: HTMLCanvasElement | null
): StageCompositionMetrics | null => {
  if (typeof document === 'undefined' || bgCanvas.width <= 0 || bgCanvas.height <= 0) {
    return null;
  }

  const gridPixels = 24;
  const probeCanvas = document.createElement('canvas');
  probeCanvas.width = gridPixels;
  probeCanvas.height = gridPixels;
  const ctx = probeCanvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    return null;
  }

  try {
    ctx.fillStyle = '#05080f';
    ctx.fillRect(0, 0, gridPixels, gridPixels);
    ctx.drawImage(bgCanvas, 0, 0, gridPixels, gridPixels);
    if (fgCanvas && fgCanvas.width > 0 && fgCanvas.height > 0) {
      ctx.drawImage(fgCanvas, 0, 0, gridPixels, gridPixels);
    }
    const pixels = ctx.getImageData(0, 0, gridPixels, gridPixels).data;

    const lumaSums = new Float64Array(9);
    const lumaSqSums = new Float64Array(9);
    const counts = new Uint32Array(9);
    let totalLuma = 0;

    for (let y = 0; y < gridPixels; y += 1) {
      const row = Math.min(2, Math.floor((y / gridPixels) * 3));
      for (let x = 0; x < gridPixels; x += 1) {
        const col = Math.min(2, Math.floor((x / gridPixels) * 3));
        const cell = row * 3 + col;
        const idx = (y * gridPixels + x) * 4;
        const luma = (0.2126 * pixels[idx]! + 0.7152 * pixels[idx + 1]! + 0.0722 * pixels[idx + 2]!) / 255;
        lumaSums[cell]! += luma;
        lumaSqSums[cell]! += luma * luma;
        counts[cell]! += 1;
        totalLuma += luma;
      }
    }

    const lumaGrid: number[] = [];
    const busyGrid: number[] = [];
    for (let i = 0; i < 9; i += 1) {
      const n = Math.max(1, counts[i]!);
      const mean = lumaSums[i]! / n;
      const variance = Math.max(0, lumaSqSums[i]! / n - mean * mean);
      lumaGrid.push(Math.round(mean * 1000) / 1000);
      busyGrid.push(Math.round(Math.min(1, Math.sqrt(variance) * 3.2) * 1000) / 1000);
    }

    return {
      lumaGrid,
      busyGrid,
      averageLuma: Math.round((totalLuma / (gridPixels * gridPixels)) * 1000) / 1000,
    };
  } catch {
    return null;
  }
};

/**
 * 纯 TS 构图感知智能择位引擎（无大模型配置时的零延迟高质量决策器，同时作为 AI 择位的安全基线）
 *
 * 综合当前 WebGL2 着色器主视觉焦区、画幅比例、前景主体、歌词占区、平台安全区与实拍九宫格亮度分布，
 * 自动挑选最和谐且绝不遮挡主体的封面形态与摆放坐标。
 *
 * @param scene 当前场景视觉参数
 * @param hasLyrics 当前是否正在渲染可见歌词
 * @param metrics 可选当前舞台实拍 3×3 九宫格亮度与视觉复杂度分布
 */
export const computeSmartCoverPlacement = (
  scene: MusicVisualScene,
  hasLyrics: boolean,
  metrics?: StageCompositionMetrics | null
): MusicCoverPlacementAdvice => {
  const isPortrait = scene.aspectRatio === '9:16';
  const isDouyinPortrait = isPortrait && scene.safeAreaPreset === 'douyin';
  const hasCenterSubject = scene.foregroundMode === 'vinyl-disc' || scene.foregroundMode === 'sound-rail';

  // 1. 结合当前着色器视觉密度与前景主体形态选择最协调的封面融合样式
  let style: MusicCoverStyle = 'floating-card';
  if (scene.shaderId === 'cosmic-nebula' || scene.shaderId === 'vinyl-orbit' || scene.shaderId === 'spectrum-matrix') {
    style = 'corner-badge';
  } else if (
    (scene.shaderId === 'velvet-bokeh' || scene.shaderId === 'neon-rain-street' || scene.shaderId === 'rain-glass') &&
    scene.foregroundMode !== 'vinyl-disc'
  ) {
    style = 'vinyl-sleeve';
  } else if (scene.foregroundMode === 'vinyl-disc') {
    style = 'corner-badge';
  }

  // 2. 为 5 个候选锚点执行多因子构图打分
  const scores: Record<MusicCoverAnchor, number> = {
    'top-left': 1.2,
    'top-right': 1.0,
    'center-top': 0.8,
    'center-left': 1.1,
    'bottom-left': 0.85,
    'bottom-right': -Infinity,
    center: -Infinity,
  };

  // 着色器焦点避让先验
  if (scene.shaderId === 'cosmic-nebula' || scene.shaderId === 'vinyl-orbit') {
    scores['top-left'] += 1.5;
    scores['top-right'] += 1.25;
    scores['center-top'] -= 2.2;
    scores['center-left'] -= 0.4;
  } else if (scene.shaderId === 'ink-landscape' || scene.shaderId === 'golden-dusk') {
    // 避让右上月轮与落日丁达尔光源
    scores['top-left'] += 1.5;
    scores['top-right'] -= 1.8;
    scores['center-left'] += 0.9;
  } else if (
    scene.shaderId === 'neon-stage' ||
    scene.shaderId === 'sonic-terrain' ||
    scene.shaderId === 'spectrum-matrix'
  ) {
    scores['top-left'] += 1.35;
    scores['top-right'] += 1.25;
    scores['center-top'] += hasCenterSubject ? -1.4 : 0.9;
    scores['bottom-left'] -= 1.2;
  } else if (
    scene.shaderId === 'velvet-bokeh' ||
    scene.shaderId === 'neon-rain-street' ||
    scene.shaderId === 'rain-glass'
  ) {
    scores['bottom-left'] += isPortrait ? 0.3 : 1.15;
    scores['center-left'] += 1.0;
    scores['top-left'] += 0.85;
  } else {
    // prism-aurora / molten-obsidian / ocean-glow / custom
    scores['center-left'] += isPortrait ? -0.4 : 1.15;
    scores['center-top'] += isPortrait && !hasCenterSubject ? 1.45 : -0.3;
    scores['top-left'] += 0.95;
  }

  // 前景主体避让：存在中央黑胶或声场光轨时避开中上部主轴
  if (hasCenterSubject) {
    scores['center-top'] -= 2.4;
  }

  // 竖屏画幅更适合中上或左上平衡构图
  if (isPortrait) {
    scores['center-left'] -= 0.65;
    scores['top-left'] += 0.45;
  }

  // 抖音竖屏安全区硬性避让：严禁进入右侧 14% 交互栏与左下角文案区
  if (isDouyinPortrait) {
    scores['top-right'] -= 4.0;
    scores['bottom-left'] -= 2.5;
    scores['top-left'] += 1.2;
    if (!hasCenterSubject) {
      scores['center-top'] += 1.1;
    }
  } else if (scene.safeAreaPreset === 'bilibili') {
    scores['bottom-left'] -= 1.0;
  }

  // 有同步歌词时适当避开底部偏中下方区
  if (hasLyrics) {
    scores['bottom-left'] -= isPortrait ? 1.0 : 0.25;
  }

  // 融合实拍 WebGL2 + Canvas 九宫格亮度分布：优先落位于暗部、低视觉噪点的呼吸留白区
  let usedCanvasMetrics = false;
  if (metrics && metrics.lumaGrid.length === 9 && metrics.busyGrid.length === 9) {
    usedCanvasMetrics = true;
    for (const anchor of MUSIC_COVER_ANCHORS) {
      const cell = mapAnchorToGridCell(anchor);
      const cellLuma = metrics.lumaGrid[cell] ?? 0.3;
      const cellBusy = metrics.busyGrid[cell] ?? 0.3;
      scores[anchor] += (1 - cellLuma) * 1.45 + (1 - cellBusy) * 0.85;
    }
  }

  // 选出得分最高的最优锚点
  let bestAnchor: MusicCoverAnchor = 'top-left';
  let bestScore = -Infinity;
  for (const anchor of MUSIC_COVER_ANCHORS) {
    if (scores[anchor] > bestScore) {
      bestScore = scores[anchor];
      bestAnchor = anchor;
    }
  }

  const coords = resolveAnchorCoordinates(bestAnchor, scene.aspectRatio, scene.safeAreaPreset, style);
  const scale = isPortrait ? (style === 'corner-badge' ? 0.94 : 0.92) : style === 'vinyl-sleeve' ? 0.96 : 1;

  // 生成透明可读的中文构图择位说明
  const anchorNames: Record<MusicCoverAnchor, string> = {
    'top-left': '左上留白',
    'top-right': '右上留白',
    'center-top': '中上黄金区',
    'center-left': '左侧暗部',
    'bottom-left': '左下温润区',
    'bottom-right': '右下区',
    center: '中央区',
  };

  let reason: string;
  if (isDouyinPortrait) {
    reason = `已严格避开抖音右侧图标栏与底部文案区，落位于${anchorNames[bestAnchor]}`;
  } else if (scene.shaderId === 'cosmic-nebula' || scene.shaderId === 'vinyl-orbit') {
    reason = `已避开深空黑洞中心奇点，采用紧凑徽标落位于${anchorNames[bestAnchor]}`;
  } else if (scene.shaderId === 'ink-landscape' || scene.shaderId === 'golden-dusk') {
    reason = `已避开右上主光源与远景构图焦点，落位于${anchorNames[bestAnchor]}`;
  } else if (
    scene.shaderId === 'neon-stage' ||
    scene.shaderId === 'sonic-terrain' ||
    scene.shaderId === 'spectrum-matrix'
  ) {
    reason = `已避开舞台光束与底部反射主轴，落位于${anchorNames[bestAnchor]}`;
  } else if (usedCanvasMetrics) {
    reason = `已感知当前画布光影暗区与${hasLyrics ? '歌词排版' : '主视觉'}，优选${anchorNames[bestAnchor]}`;
  } else {
    reason = `已结合${scene.aspectRatio}画幅与主视觉焦点，落位于${anchorNames[bestAnchor]}`;
  }

  return {
    style,
    placement: {
      anchor: bestAnchor,
      xRatio: coords.xRatio,
      yRatio: coords.yRatio,
      scale,
      reason,
    },
    advisor: 'composition-engine',
  };
};

/**
 * 将 RGB 通道分量格式化为标准六位十六进制色值
 */
const rgbToHex = (r: number, g: number, b: number): string => {
  const toHex = (v: number): string =>
    Math.round(Math.min(255, Math.max(0, v)))
      .toString(16)
      .padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
};

/**
 * 离线从封面图片中智能提取与深暗舞台高度协调的五色色板（保证 bg 极暗以护航白字歌词可读性）
 *
 * @param source 已解码的封面图像源
 */
export const extractCoverPaletteFromImage = (source: CanvasImageSource): ThemePalette | null => {
  if (typeof document === 'undefined') {
    return null;
  }

  const size = 32;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    return null;
  }

  try {
    ctx.drawImage(source, 0, 0, size, size);
    const data = ctx.getImageData(0, 0, size, size).data;

    let bestVibrant: [number, number, number] = [94, 214, 168];
    let bestVibrantScore = -1;
    let avgR = 0;
    let avgG = 0;
    let avgB = 0;
    let sampleCount = 0;

    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3]! < 128) {
        continue;
      }
      const r = data[i]!;
      const g = data[i + 1]!;
      const b = data[i + 2]!;
      avgR += r;
      avgG += g;
      avgB += b;
      sampleCount += 1;

      const maxC = Math.max(r, g, b);
      const minC = Math.min(r, g, b);
      const sat = maxC > 0 ? (maxC - minC) / maxC : 0;
      const luma = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
      // 偏好中高饱和且不过暗/不过白的电影强调色
      const lumaWeight = 1 - Math.abs(luma - 0.56) * 1.4;
      const score = sat * 1.8 + Math.max(0, lumaWeight);
      if (score > bestVibrantScore) {
        bestVibrantScore = score;
        bestVibrant = [r, g, b];
      }
    }

    if (sampleCount === 0) {
      return null;
    }

    const mr = avgR / sampleCount;
    const mg = avgG / sampleCount;
    const mb = avgB / sampleCount;
    const [vr, vg, vb] = bestVibrant;

    // 暗场保护：bg 压低至 12% 明度、c3 压低至 24% 明度，确保任何封面提取配色都不会过曝刺眼
    const bg = rgbToHex(mr * 0.14 + 4, mg * 0.14 + 6, mb * 0.16 + 10);
    const c3 = rgbToHex(mr * 0.28 + 8, mg * 0.28 + 10, mb * 0.32 + 14);
    const c1 = rgbToHex(mr * 0.58 + vr * 0.22, mg * 0.58 + vg * 0.22, mb * 0.58 + vb * 0.22);
    const c2 = rgbToHex(Math.min(255, vr * 0.92 + 28), Math.min(255, vg * 0.92 + 28), Math.min(255, vb * 0.92 + 28));
    const accent = rgbToHex(Math.min(255, vr * 0.8 + 68), Math.min(255, vg * 0.8 + 68), Math.min(255, vb * 0.8 + 68));

    return { bg, c1, c2, c3, accent };
  } catch {
    return null;
  }
};

/**
 * 将任意尺寸图片压缩并居中裁切为标准正方形封面 Data URL（体积紧凑，适合 SQLite 本地持久化与高速导出）
 *
 * @param source 已加载的图像元素
 * @param maxEdge 目标边长上限（默认 640px）
 * @param quality JPEG 压缩质量（默认 0.86）
 */
export const compressImageToCoverDataUrl = (
  source: HTMLImageElement | HTMLCanvasElement,
  maxEdge = 640,
  quality = 0.86
): string => {
  if (typeof document === 'undefined') {
    return '';
  }

  const srcW = source instanceof HTMLImageElement ? source.naturalWidth || source.width : source.width;
  const srcH = source instanceof HTMLImageElement ? source.naturalHeight || source.height : source.height;
  if (srcW <= 0 || srcH <= 0) {
    return '';
  }

  const side = Math.min(srcW, srcH);
  const sx = Math.floor((srcW - side) * 0.5);
  const sy = Math.floor((srcH - side) * 0.5);
  const targetSize = Math.min(maxEdge, Math.max(256, side));

  const canvas = document.createElement('canvas');
  canvas.width = targetSize;
  canvas.height = targetSize;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return '';
  }

  ctx.fillStyle = '#0a0d14';
  ctx.fillRect(0, 0, targetSize, targetSize);
  ctx.drawImage(source, sx, sy, side, side, 0, 0, targetSize, targetSize);
  return canvas.toDataURL('image/jpeg', quality);
};

/**
 * 异步将位图 Data URL 解码为可供 Canvas 2D 与 WebGL2 同步绘制的 HTMLImageElement
 *
 * @param dataUrl 本地安全位图 Data URL
 */
export const loadImageFromDataUrl = (dataUrl: string): Promise<HTMLImageElement | null> => {
  if (typeof Image === 'undefined' || !dataUrl.trim()) {
    return Promise.resolve(null);
  }

  return new Promise((resolve) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = dataUrl;
  });
};

/**
 * 第 4 级兜底：纯 TS 离线生成高审美极简唱片艺术封套（彻底断网且无任何图片时绝不出现空框或裂图）
 *
 * @param trackTitle 曲目标题
 * @param artist 歌手或创作者名
 * @param palette 当前场景五色色板
 */
export const generateProceduralCoverDataUrl = (trackTitle: string, artist: string, palette: ThemePalette): string => {
  if (typeof document === 'undefined') {
    return '';
  }

  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return '';
  }

  // 深色基底与多源氛围径向光场
  ctx.fillStyle = palette.bg || '#08121c';
  ctx.fillRect(0, 0, size, size);

  const grad1 = ctx.createRadialGradient(size * 0.28, size * 0.3, 18, size * 0.28, size * 0.3, size * 0.72);
  grad1.addColorStop(0, palette.c2 || '#52d6a3');
  grad1.addColorStop(0.45, palette.c1 || '#175761');
  grad1.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.globalAlpha = 0.82;
  ctx.fillStyle = grad1;
  ctx.fillRect(0, 0, size, size);

  const grad2 = ctx.createRadialGradient(size * 0.78, size * 0.76, 12, size * 0.78, size * 0.76, size * 0.62);
  grad2.addColorStop(0, palette.accent || '#6ee7b7');
  grad2.addColorStop(0.55, palette.c3 || '#0e353d');
  grad2.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.globalAlpha = 0.68;
  ctx.fillStyle = grad2;
  ctx.fillRect(0, 0, size, size);
  ctx.globalAlpha = 1;

  // 极简瑞士几何唱片同心圆环与十字准星
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.arc(size * 0.5, size * 0.46, size * 0.24, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.1)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(size * 0.5, size * 0.46, size * 0.34, 0, Math.PI * 2);
  ctx.stroke();

  ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
  ctx.beginPath();
  ctx.arc(size * 0.5, size * 0.46, 12, 0, Math.PI * 2);
  ctx.fill();

  // 唱片封套极简排版角标
  const safeTitle = trackTitle.trim().slice(0, 14) || 'PRISM EDITION';
  const safeArtist = artist.trim().slice(0, 18) || 'LOCAL SESSION';
  ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'bottom';
  ctx.font = '600 30px "Noto Serif SC", "Songti SC", Georgia, serif';
  ctx.fillText(safeTitle, 38, size - 68, size - 76);

  ctx.fillStyle = 'rgba(255, 255, 255, 0.62)';
  ctx.font = '500 17px "PingFang SC", "Microsoft YaHei UI", system-ui, sans-serif';
  ctx.fillText(safeArtist, 38, size - 36, size - 76);

  return canvas.toDataURL('image/jpeg', 0.88);
};

/**
 * 将本地位图二进制字节流解码为可用于 Canvas 2D 与 WebGL2 纹理上传的 HTMLImageElement
 *
 * 解码结束（成功或失败）后立即释放临时 Object URL，避免内存泄漏。
 *
 * @param bytes 图片原始二进制字节
 * @param mimeType 图片 MIME 类型（如 `image/png`、`image/jpeg`、`image/webp`）
 */
export const loadImageFromBytes = (bytes: Uint8Array, mimeType: string): Promise<HTMLImageElement | null> => {
  if (typeof Image === 'undefined' || typeof URL === 'undefined' || bytes.byteLength === 0) {
    return Promise.resolve(null);
  }

  const normalizedBytes = new Uint8Array(bytes.byteLength);
  normalizedBytes.set(bytes);
  const blob = new Blob([normalizedBytes], { type: mimeType || 'image/png' });
  const objectUrl = URL.createObjectURL(blob);

  return new Promise<HTMLImageElement | null>((resolve) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(img.naturalWidth > 0 && img.naturalHeight > 0 ? img : null);
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(null);
    };
    img.src = objectUrl;
  });
};
