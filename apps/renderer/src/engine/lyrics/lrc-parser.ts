import type { LyricLine } from '@prism-reel/shared';

import type { LyricTimelineState } from '../types';

/**
 * 单句歌词切换时的确定性弹簧滚动过渡时长（秒）
 */
const LYRIC_TRANSITION_DURATION_SEC = 0.44;

/**
 * 匹配标准 LRC 时间标签（支持 `[mm:ss]`、`[mm:ss.xx]`、`[mm:ss.xxx]` 与冒号小数位）
 */
const LRC_TAG_REGEX = /\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g;

/**
 * 匹配 LRC 元数据头标签（如 `[ti:]`、`[ar:]`、`[al:]`、`[by:]`、`[offset:]`）
 */
const LRC_META_LINE_REGEX = /^\[[a-zA-Z]+:[^\]]*\]$/;

/**
 * 内置中文深夜氛围示例单语歌词，方便用户尚未导入音频/LRC 时一键体验三行景深与电影单行效果
 */
export const DEMO_MUSIC_LYRICS: readonly LyricLine[] = [
  { timeSec: 0, text: '潮汐漫过凌晨两点半的海岸线' },
  { timeSec: 5.2, text: '风把远方灯塔的碎光吹进耳机' },
  { timeSec: 10.6, text: '左耳是微凉夜雾，右耳是回声渐起' },
  { timeSec: 16.2, text: '在无声的节拍里与自己短暂重逢' },
  { timeSec: 22.0, text: '每一道涟漪都在替时间缓慢呼吸' },
  { timeSec: 28.4, text: '把未说完的心事留在光影深处' },
  { timeSec: 34.8, text: '等到星环再次亮起，整片夜色便会回应' },
  { timeSec: 41.2, text: '这一刻只需闭上眼，听声浪环绕四周' },
] as const;

/**
 * 解析标准 LRC 文本为按时间升序排列的单语歌词数组
 *
 * 支持单行多时间戳（如 `[00:12.00][01:02.50]副歌句`），自动忽略空白行与 `[ti:]` 等元数据头；
 * 若整段输入不含任何时间标签，则自动按每行 4.5 秒分配均匀预览时间戳，方便直接粘贴纯文本歌词。
 *
 * @param raw 原始 LRC 或纯文本歌词字符串
 */
export const parseLrcText = (raw: string): LyricLine[] => {
  if (!raw.trim()) {
    return [];
  }

  const lines = raw.split(/\r?\n/);
  const timedResult: LyricLine[] = [];
  const plainLines: string[] = [];

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      continue;
    }

    LRC_TAG_REGEX.lastIndex = 0;
    const timestamps: number[] = [];
    let match = LRC_TAG_REGEX.exec(trimmed);
    while (match !== null) {
      const minutes = Number(match[1] ?? 0);
      const seconds = Number(match[2] ?? 0);
      const fracRaw = match[3] ?? '';
      const fracSec = fracRaw ? Number(fracRaw) / Math.pow(10, fracRaw.length) : 0;
      const totalSec = minutes * 60 + seconds + fracSec;
      if (Number.isFinite(totalSec) && totalSec >= 0) {
        timestamps.push(Math.round(totalSec * 1000) / 1000);
      }
      match = LRC_TAG_REGEX.exec(trimmed);
    }

    if (timestamps.length > 0) {
      const text = trimmed.replace(LRC_TAG_REGEX, '').trim();
      if (!text) {
        continue;
      }
      for (const timeSec of timestamps) {
        timedResult.push({ timeSec, text });
      }
      continue;
    }

    if (!LRC_META_LINE_REGEX.test(trimmed)) {
      plainLines.push(trimmed);
    }
  }

  if (timedResult.length > 0) {
    return timedResult.sort((left, right) => left.timeSec - right.timeSec);
  }

  return plainLines.map((text, index) => ({
    timeSec: Math.round(index * 4.5 * 100) / 100,
    text,
  }));
};

/**
 * 将单语歌词时间轴格式化为标准 `[mm:ss.xx]` LRC 文本，供编辑器双向读写
 *
 * @param lyrics 歌词数组
 */
export const formatLrcText = (lyrics: readonly LyricLine[]): string => {
  if (lyrics.length === 0) {
    return '';
  }

  return lyrics
    .map((line) => {
      const safeSec = Math.max(0, Number.isFinite(line.timeSec) ? line.timeSec : 0);
      const minutes = Math.floor(safeSec / 60);
      const remain = safeSec - minutes * 60;
      const wholeSec = Math.floor(remain);
      const centis = Math.round((remain - wholeSec) * 100);
      const adjustedWhole = centis >= 100 ? wholeSec + 1 : wholeSec;
      const adjustedCentis = centis >= 100 ? 0 : centis;
      const mm = String(minutes).padStart(2, '0');
      const ss = String(adjustedWhole).padStart(2, '0');
      const cc = String(adjustedCentis).padStart(2, '0');
      return `[${mm}:${ss}.${cc}]${line.text}`;
    })
    .join('\n');
};

/**
 * 确定性弹簧缓出函数（闭式数学曲线，零帧间状态）
 */
const easeOutSpring = (progress: number): number => {
  const clamped = Math.min(1, Math.max(0, progress));
  return 1 - Math.pow(1 - clamped, 3.4);
};

/**
 * 根据当前渲染时刻与时间偏移计算确定性歌词聚焦行与平滑滚动索引
 *
 * 严格遵循 `renderAt(t)` 确定性原则：给定相同的 `(lyrics, timeSec, offsetSec)`，
 * 无论正播、拖拽进度条还是离线步进导出，结果必然完全一致。
 *
 * @param lyrics 已按时间升序排列的单语歌词数组
 * @param timeSec 当前渲染时刻（秒）
 * @param offsetSec 用户设置的歌词时间偏移（秒，正值延后出现，负值提前出现）
 */
export const resolveLyricTimelineState = (
  lyrics: readonly LyricLine[],
  timeSec: number,
  offsetSec = 0
): LyricTimelineState => {
  if (lyrics.length === 0) {
    return {
      activeIndex: -1,
      displayIndex: -1,
      transitionProgress: 1,
    };
  }

  const shiftedTime = timeSec - offsetSec;
  let activeIndex = -1;
  for (let i = 0; i < lyrics.length; i += 1) {
    if (shiftedTime >= lyrics[i]!.timeSec) {
      activeIndex = i;
    } else {
      break;
    }
  }

  // 尚未到达首句时间点时，聚焦于第 0 句待命，确保画面开场稳定不闪烁
  if (activeIndex < 0) {
    return {
      activeIndex: 0,
      displayIndex: 0,
      transitionProgress: 1,
    };
  }

  if (activeIndex === 0) {
    const elapsed = Math.max(0, shiftedTime - lyrics[0]!.timeSec);
    const transitionProgress = easeOutSpring(elapsed / LYRIC_TRANSITION_DURATION_SEC);
    return {
      activeIndex: 0,
      displayIndex: 0,
      transitionProgress,
    };
  }

  const currentLine = lyrics[activeIndex]!;
  const prevLine = lyrics[activeIndex - 1]!;
  const gapSec = Math.max(0.12, currentLine.timeSec - prevLine.timeSec);
  const transitionWindow = Math.min(LYRIC_TRANSITION_DURATION_SEC, gapSec * 0.72);
  const elapsed = Math.max(0, shiftedTime - currentLine.timeSec);
  const transitionProgress = easeOutSpring(elapsed / transitionWindow);

  return {
    activeIndex,
    displayIndex: activeIndex - 1 + transitionProgress,
    transitionProgress,
  };
};
