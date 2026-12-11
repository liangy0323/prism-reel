import { afterEach, describe, expect, it } from '@rstest/core';
import { DEFAULT_MUSIC_BACKGROUND_IMAGE_PARAMS, DEFAULT_MUSIC_VISUAL_SCENE } from '@prism-reel/shared';
import { observeDirectorImage } from '@/engine';
import { resolveDirectorSceneIntent } from '@/views/music-visual/components/studio-view/composables/director-intent';

const previousDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');

afterEach(() => {
  if (previousDocument) Object.defineProperty(globalThis, 'document', previousDocument);
  else Reflect.deleteProperty(globalThis, 'document');
});

/**
 * 用像素函数模拟原图。画布按真实 drawImage 矩形映射采样，分别计数全图与裁切读回。
 */
const createPixels = (width: number, height: number, sample: (x: number, y: number) => readonly number[]) => {
  const reads = { crop: 0, focus: 0 };
  const simulatedDocument = {
    createElement: () => {
      const canvas = {
        width: 0,
        height: 0,
        getContext: () => ({
          canvas,
          fillRect: () => undefined,
          drawImage: (_image: HTMLImageElement, x: number, y: number, targetWidth: number, targetHeight: number) => {
            draw = [x, y, targetWidth, targetHeight];
          },
          getImageData: () => {
            const { width: w, height: h } = canvas;
            if (w === 64) reads.focus++;
            else reads.crop++;
            const [x, y, targetWidth, targetHeight] = draw;
            const data = new Uint8ClampedArray(w * h * 4);
            for (let row = 0; row < h; row++) {
              for (let col = 0; col < w; col++) {
                const u = (col + 0.5 - x) / targetWidth;
                const v = (row + 0.5 - y) / targetHeight;
                const color = u >= 0 && u < 1 && v >= 0 && v < 1 ? sample(u, v) : [0, 0, 0];
                data.set([...color, 255], (row * w + col) * 4);
              }
            }
            return { data };
          },
        }),
      };
      let draw = [0, 0, 1, 1];
      return canvas;
    },
  };
  Object.defineProperty(globalThis, 'document', { configurable: true, value: simulatedDocument });
  return { image: { naturalWidth: width, naturalHeight: height } as HTMLImageElement, reads };
};

describe('导演参考图观测', () => {
  it('裁切后的亮背景需要压暗，暗背景维持原亮度', () => {
    const { image } = createPixels(160, 90, (x) => (x > 0.36 && x < 0.64 ? [255, 255, 255] : [0, 0, 0]));
    const landscape = observeDirectorImage(image, 'fixture', { ...DEFAULT_MUSIC_VISUAL_SCENE, aspectRatio: '16:9' });
    const portrait = observeDirectorImage(image, 'fixture', { ...DEFAULT_MUSIC_VISUAL_SCENE, aspectRatio: '9:16' });
    expect(landscape?.lyricZoneLuma).toBeLessThan(0.4);
    expect(landscape?.recommendedMinDim).toBe(0);
    expect(portrait?.lyricZoneLuma).toBeGreaterThan(0.95);
    expect(portrait?.recommendedMinDim).toBeGreaterThan(0.5);
  });

  it('根据可见像素计算主色并区分暖、冷、中性色', () => {
    for (const [color, tone, hex] of [
      [[210, 80, 40], 'warm', '#d25028'],
      [[50, 90, 222], 'cool', '#325ade'],
      [[110, 110, 110], 'neutral', '#6e6e6e'],
    ] as const) {
      const { image } = createPixels(64, 64, () => color);
      expect(observeDirectorImage(image, tone, DEFAULT_MUSIC_VISUAL_SCENE)).toMatchObject({
        tone,
        dominantColors: [hex],
      });
    }
  });

  it('全图焦点看见横屏裁切框外的竖图主体，并跨画幅共享一次取样', () => {
    const { image, reads } = createPixels(90, 160, (x, y) =>
      x > 0.36 && x < 0.64 && y > 0.13 && y < 0.28 ? [235, 205, 170] : [8, 8, 8]
    );
    const landscape = observeDirectorImage(image, 'portrait', { ...DEFAULT_MUSIC_VISUAL_SCENE, aspectRatio: '16:9' });
    const portrait = observeDirectorImage(image, 'portrait', { ...DEFAULT_MUSIC_VISUAL_SCENE, aspectRatio: '9:16' });
    expect(landscape?.dominantColors).toEqual(['#080808']);
    expect(landscape?.salientFocus[1]).toBeGreaterThan(0.12);
    expect(landscape?.salientFocus[1]).toBeLessThan(0.29);
    expect(portrait?.salientFocus).toEqual(landscape?.salientFocus);
    expect(reads).toEqual({ crop: 2, focus: 1 });
  });

  it('裁切缓存保留最近使用的八种变体，淘汰后仍复用全图焦点', () => {
    const { image, reads } = createPixels(160, 90, () => [45, 80, 170]);
    const observeWithZoom = (zoom: number) =>
      observeDirectorImage(image, 'lru', {
        ...DEFAULT_MUSIC_VISUAL_SCENE,
        aspectRatio: '9:16',
        backgroundImage: {
          ...DEFAULT_MUSIC_BACKGROUND_IMAGE_PARAMS,
          assetId: 'lru',
          fileName: 'lru.png',
          width: 160,
          height: 90,
          zoom,
        },
      });
    const recent = observeWithZoom(1);
    for (let i = 1; i < 8; i++) observeWithZoom(1 + i / 20);
    expect(observeWithZoom(1)).toBe(recent);
    observeWithZoom(1.4);
    expect(observeWithZoom(1)).toBe(recent);
    expect(reads).toEqual({ crop: 9, focus: 1 });
    observeWithZoom(1.05);
    expect(reads).toEqual({ crop: 10, focus: 1 });
  });
});

describe('导演的舞台画幅预判', () => {
  it.each([
    ['改 9:16', '9:16'],
    ['把原图做成竖屏', '9:16'],
    ['切横屏', '16:9'],
    ['转成正方形', '1:1'],
    ['方形', '1:1'],
  ])('从 %s 识别舞台目标', (prompt, aspectRatio) => {
    expect(resolveDirectorSceneIntent(prompt, false).aspectRatio).toBe(aspectRatio);
  });

  it('只把纯搜图中的竖屏或比例要求用于候选，复合指令仍能变更舞台', () => {
    expect(resolveDirectorSceneIntent('帮我找几张适合竖屏的夜景图', true)).toEqual({
      aspectRatio: undefined,
      allowsSceneEdit: false,
    });
    expect(resolveDirectorSceneIntent('帮我找几张雨夜配图，竖屏', true)).toEqual({
      aspectRatio: undefined,
      allowsSceneEdit: false,
    });
    expect(resolveDirectorSceneIntent('找几张 9:16 雨夜图，顺便把舞台改横屏', true)).toEqual({
      aspectRatio: '16:9',
      allowsSceneEdit: true,
    });
  });
});
