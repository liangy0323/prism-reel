<template>
  <div class="lyrics-popover" role="dialog" aria-label="歌词与文案设置">
    <div class="lyrics-popover__head">
      <div class="lyrics-popover__title-group">
        <span class="lyrics-popover__title">歌词与文案</span>
        <span class="lyrics-popover__sub">逐字流光扫色 · 真实景深离焦 · 杂志潮流排版</span>
      </div>
      <button type="button" class="lyrics-popover__close" aria-label="关闭歌词与文案面板" @click="emit('close')">
        <lucide-icon icon="X" :size="14" aria-hidden="true" />
      </button>
    </div>

    <div class="lyrics-popover__grid">
      <div class="lyrics-popover__field">
        <label class="lyrics-popover__label" for="studio-track-title">主标题 / 歌名</label>
        <input
          id="studio-track-title"
          :value="trackTitle"
          type="text"
          class="lyrics-popover__input"
          placeholder="输入展示在画面中的曲目名"
          maxlength="80"
          @input="handleTextFieldInput('trackTitle', $event)"
        />
      </div>

      <div class="lyrics-popover__field">
        <label class="lyrics-popover__label" for="studio-track-artist">歌手 / 创作者</label>
        <input
          id="studio-track-artist"
          :value="artist"
          type="text"
          class="lyrics-popover__input"
          placeholder="例如：深夜电台 · 选填"
          maxlength="80"
          @input="handleTextFieldInput('artist', $event)"
        />
      </div>
    </div>

    <div class="lyrics-popover__field">
      <label class="lyrics-popover__label" for="studio-channel-watermark">左上角频道印记（选填）</label>
      <input
        id="studio-channel-watermark"
        :value="channelWatermark"
        type="text"
        class="lyrics-popover__input"
        placeholder="例如：8D 深夜电台 · 第 141 集"
        maxlength="40"
        @input="handleTextFieldInput('channelWatermark', $event)"
      />
    </div>

    <div class="lyrics-popover__row">
      <span class="lyrics-popover__label">歌词排版</span>
      <div class="lyrics-popover__segmented" role="group" aria-label="歌词排版模式">
        <button
          v-for="item in lyricStyleOptions"
          :key="item.value"
          type="button"
          class="lyrics-popover__seg-btn"
          :class="{ 'lyrics-popover__seg-btn--active': lyricStyle === item.value }"
          @click="emit('update:lyricStyle', item.value)"
        >
          {{ item.label }}
        </button>
      </div>
    </div>

    <div
      class="lyrics-popover__slider-group"
      :class="{ 'lyrics-popover__slider-group--disabled': lyricStyle === 'hidden' }"
    >
      <div class="lyrics-popover__slider-head">
        <label class="lyrics-popover__label" for="studio-lyric-scale">歌词大小</label>
        <div class="lyrics-popover__slider-meta">
          <span class="lyrics-popover__scale-value">{{ formattedScale }}</span>
          <button
            type="button"
            class="lyrics-popover__mini-btn"
            :disabled="lyricStyle === 'hidden' || isDefaultScale"
            @click="emit('update:lyricScale', defaultLyricScale)"
          >
            重置
          </button>
        </div>
      </div>
      <input
        id="studio-lyric-scale"
        type="range"
        class="lyrics-popover__range"
        :min="minLyricScale"
        :max="maxLyricScale"
        step="0.05"
        :value="normalizedScale"
        :disabled="lyricStyle === 'hidden'"
        aria-label="歌词大小缩放"
        @input="handleScaleInput"
      />
    </div>

    <div class="lyrics-popover__row">
      <span class="lyrics-popover__label">时间偏移微调</span>
      <div class="lyrics-popover__offset-group">
        <button type="button" class="lyrics-popover__mini-btn" @click="handleStepOffset(-0.2)">-0.2s</button>
        <span class="lyrics-popover__offset-value">{{ formattedOffset }}</span>
        <button type="button" class="lyrics-popover__mini-btn" @click="handleStepOffset(0.2)">+0.2s</button>
        <button
          type="button"
          class="lyrics-popover__mini-btn"
          :disabled="lyricOffsetSec === 0"
          @click="emit('update:lyricOffsetSec', 0)"
        >
          归零
        </button>
      </div>
    </div>

    <div class="lyrics-popover__field">
      <div class="lyrics-popover__editor-head">
        <label class="lyrics-popover__label" for="studio-lrc-editor">
          LRC 歌词时间轴
          <span class="lyrics-popover__count">（{{ lyrics.length }} 句）</span>
        </label>
        <div class="lyrics-popover__editor-actions">
          <button
            type="button"
            class="lyrics-popover__link-btn"
            :disabled="isResolvingLyrics"
            :aria-busy="isResolvingLyrics"
            @click="emit('autoMatch')"
          >
            <circle-loading v-if="isResolvingLyrics" :size="11" color="currentColor" />
            <span>{{ isResolvingLyrics ? '匹配中…' : '自动匹配' }}</span>
          </button>
          <button type="button" class="lyrics-popover__link-btn" @click="handleTriggerLrcPick">导入 .lrc</button>
          <button type="button" class="lyrics-popover__link-btn" @click="handleFillDemoLyrics">填入示例</button>
          <button
            v-if="lyrics.length > 0"
            type="button"
            class="lyrics-popover__link-btn lyrics-popover__link-btn--danger"
            @click="handleClearLyrics"
          >
            清空
          </button>
        </div>
      </div>

      <p v-if="isResolvingLyrics || lyricStatusMessage" class="lyrics-popover__status" role="status">
        <circle-loading v-if="isResolvingLyrics" :size="12" />
        <span>{{ lyricStatusMessage || '正在自动匹配同步歌词…' }}</span>
      </p>

      <textarea
        id="studio-lrc-editor"
        v-model="rawLrcText"
        class="lyrics-popover__textarea"
        rows="5"
        placeholder="[00:00.00]粘贴标准 LRC 或 <00:00.50>逐字增强 LRC，或直接逐行输入单语歌词…"
        @input="handleLrcInput"
      />

      <input ref="lrcInputRef" type="file" accept=".lrc,.txt,text/plain" hidden @change="handleLrcFileChange" />
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, useTemplateRef, watch } from 'vue';
import { DEFAULT_LYRIC_SCALE, MAX_LYRIC_SCALE, MIN_LYRIC_SCALE } from '@prism-reel/shared';
import type { LyricLine, MusicVisualLyricStyle } from '@prism-reel/shared';

import CircleLoading from '@/components/base/circle-loading/index.vue';
import LucideIcon from '@/components/base/lucide-icon/index.vue';
import { DEMO_MUSIC_LYRICS, formatLrcText, parseLrcText, resolveLyricScale } from '@/engine';

interface LyricStyleOption {
  value: MusicVisualLyricStyle;
  label: string;
}

const props = defineProps<{
  /**
   * 画面主标题
   */
  trackTitle: string;

  /**
   * 歌手或创作者名
   */
  artist: string;

  /**
   * 左上角频道印记
   */
  channelWatermark: string;

  /**
   * 当前单语歌词排版模式
   */
  lyricStyle: MusicVisualLyricStyle;

  /**
   * 歌词整体时间偏移（秒）
   */
  lyricOffsetSec: number;

  /**
   * 歌词字号缩放倍率（0.7~1.6，默认 1.0）
   */
  lyricScale?: number;

  /**
   * 当前单语歌词时间轴
   */
  lyrics: readonly LyricLine[];

  /**
   * 是否正在后台执行自动歌词匹配
   */
  isResolvingLyrics?: boolean;

  /**
   * 最近一次自动歌词匹配的来源说明文案
   */
  lyricStatusMessage?: string;
}>();

const emit = defineEmits<{
  'update:trackTitle': [value: string];
  'update:artist': [value: string];
  'update:channelWatermark': [value: string];
  'update:lyricStyle': [value: MusicVisualLyricStyle];
  'update:lyricScale': [value: number];
  'update:lyricOffsetSec': [value: number];
  'update:lyrics': [value: LyricLine[]];
  autoMatch: [];
  close: [];
}>();

const lrcInputRef = useTemplateRef<HTMLInputElement>('lrcInputRef');
const rawLrcText = ref('');
let isEditingTextarea = false;

const lyricStyleOptions: readonly LyricStyleOption[] = [
  { value: 'focus-depth', label: '景深流光' },
  { value: 'cinema-line', label: '电影单行' },
  { value: 'editorial-kinetic', label: '杂志爆发' },
  { value: 'hidden', label: '隐藏' },
] as const;

const defaultLyricScale = DEFAULT_LYRIC_SCALE;
const minLyricScale = MIN_LYRIC_SCALE;
const maxLyricScale = MAX_LYRIC_SCALE;

const normalizedScale = computed<number>(() => resolveLyricScale(props.lyricScale));
const formattedScale = computed<string>(() => `${Math.round(normalizedScale.value * 100)}%`);
const isDefaultScale = computed<boolean>(() => Math.abs(normalizedScale.value - DEFAULT_LYRIC_SCALE) < 0.005);

const formattedOffset = computed<string>(() => {
  if (props.lyricOffsetSec === 0) {
    return '0.0s';
  }
  const sign = props.lyricOffsetSec > 0 ? '+' : '';
  return `${sign}${props.lyricOffsetSec.toFixed(1)}s`;
});

/**
 * 同步外部传入的歌词数组到文本编辑器，避免打字期间光标跳动
 */
watch(
  () => props.lyrics,
  (nextLyrics) => {
    if (isEditingTextarea) {
      return;
    }
    rawLrcText.value = formatLrcText(nextLyrics);
  },
  { immediate: true }
);

/**
 * 分发单行文本输入变更
 */
const handleTextFieldInput = (field: 'trackTitle' | 'artist' | 'channelWatermark', event: Event): void => {
  const value = (event.target as HTMLInputElement | null)?.value ?? '';
  if (field === 'trackTitle') {
    emit('update:trackTitle', value);
  } else if (field === 'artist') {
    emit('update:artist', value);
  } else {
    emit('update:channelWatermark', value);
  }
};

/**
 * 响应歌词字号缩放滑块拖拽，规整至 [0.7, 1.6] 并实时驱动舞台重绘
 */
const handleScaleInput = (event: Event): void => {
  const raw = Number((event.target as HTMLInputElement | null)?.value);
  if (!Number.isFinite(raw)) {
    return;
  }
  const next = Math.round(resolveLyricScale(raw) * 100) / 100;
  emit('update:lyricScale', next);
};

/**
 * 以 0.2s 步进调整歌词整体偏移并约束在 [-10, 10] 秒区间内
 */
const handleStepOffset = (delta: number): void => {
  const next = Math.round(Math.min(10, Math.max(-10, props.lyricOffsetSec + delta)) * 10) / 10;
  emit('update:lyricOffsetSec', next);
};

/**
 * 实时解析用户输入或粘贴的 LRC 文本并回传给舞台画布
 */
const handleLrcInput = (): void => {
  isEditingTextarea = true;
  emit('update:lyrics', parseLrcText(rawLrcText.value));
  queueMicrotask(() => {
    isEditingTextarea = false;
  });
};

/**
 * 触发本地 `.lrc` 文件选择器
 */
const handleTriggerLrcPick = (): void => {
  lrcInputRef.value?.click();
};

/**
 * 读取本地 `.lrc` 文件并解析为同步歌词
 */
const handleLrcFileChange = async (event: Event): Promise<void> => {
  const input = event.target as HTMLInputElement | null;
  const file = input?.files?.[0];
  if (!file) {
    return;
  }

  try {
    const content = await file.text();
    const parsed = parseLrcText(content);
    rawLrcText.value = formatLrcText(parsed);
    emit('update:lyrics', parsed);
    if (props.lyricStyle === 'hidden') {
      emit('update:lyricStyle', 'focus-depth');
    }
  } finally {
    if (input) {
      input.value = '';
    }
  }
};

/**
 * 一键填入内置示例歌词，方便即时预览景深滚动与电影单行字幕效果
 */
const handleFillDemoLyrics = (): void => {
  const demoList = DEMO_MUSIC_LYRICS.map((item) => ({ ...item }));
  rawLrcText.value = formatLrcText(demoList);
  emit('update:lyrics', demoList);
  if (props.lyricStyle === 'hidden') {
    emit('update:lyricStyle', 'focus-depth');
  }
};

/**
 * 清空当前项目歌词时间轴
 */
const handleClearLyrics = (): void => {
  rawLrcText.value = '';
  emit('update:lyrics', []);
};
</script>

<style lang="scss" src="./lyrics-popover.scss" scoped></style>
