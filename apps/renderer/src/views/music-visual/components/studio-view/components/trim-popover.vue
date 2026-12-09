<template>
  <div class="trim-popover" role="dialog" aria-label="音频波形裁剪区间">
    <div class="trim-popover__head">
      <div class="trim-popover__title-group">
        <span class="trim-popover__title">波形区间裁剪</span>
        <span class="trim-popover__sub">拖拽左右手柄或平移选区，预览与导出实时联动循环</span>
      </div>
      <button type="button" class="trim-popover__close" aria-label="关闭波形裁剪面板" @click="emit('close')">
        <lucide-icon icon="X" :size="14" aria-hidden="true" />
      </button>
    </div>

    <div v-if="isAnalyzing" class="trim-popover__state">
      <circle-loading :size="18" />
      <span>正在后台 Web Worker 提取真实 PCM 波形与鼓点特征…</span>
    </div>

    <div v-else-if="!hasAudio || durationSec <= 0" class="trim-popover__empty">
      <p class="trim-popover__empty-text">导入本地 MP3 / WAV / FLAC 音频后，可在此可视化拖拽高潮片段与首尾淡入淡出。</p>
      <button type="button" class="trim-popover__import-btn" @click="emit('requestImport')">
        <lucide-icon icon="Music" :size="14" aria-hidden="true" />
        <span>选择本地音频</span>
      </button>
    </div>

    <template v-else>
      <div class="trim-popover__meta">
        <div class="trim-popover__range-readout">
          <span>{{ formatTimecode(effectiveStartSec) }}</span>
          <span class="trim-popover__sep">—</span>
          <span>{{ formatTimecode(effectiveEndSec) }}</span>
          <span class="trim-popover__pill">{{ selectionSummaryLabel }}</span>
        </div>
        <span v-if="bpm > 0" class="trim-popover__bpm">{{ bpm }} BPM</span>
      </div>

      <div
        ref="waveBoxRef"
        class="trim-popover__wave-box"
        role="group"
        aria-label="音频 PCM 波形选区"
        @pointerdown="handlePointerDown"
        @pointermove="handlePointerMove"
        @pointerup="handlePointerUp"
        @pointercancel="handlePointerUp"
      >
        <canvas ref="waveCanvasRef" class="trim-popover__canvas" />

        <div class="trim-popover__mask trim-popover__mask--left" :style="{ width: `${startPct}%` }" />
        <div class="trim-popover__mask trim-popover__mask--right" :style="{ width: `${Math.max(0, 100 - endPct)}%` }" />

        <div
          ref="windowRef"
          class="trim-popover__window"
          :style="{ left: `${startPct}%`, width: `${Math.max(0.5, endPct - startPct)}%` }"
        >
          <span
            ref="handleStartRef"
            class="trim-popover__handle trim-popover__handle--start"
            aria-label="裁剪起点手柄"
          />
          <span ref="handleEndRef" class="trim-popover__handle trim-popover__handle--end" aria-label="裁剪终点手柄" />
        </div>

        <div class="trim-popover__playhead" :style="{ left: `${playheadPct}%` }" />
      </div>

      <div class="trim-popover__footer">
        <div class="trim-popover__presets">
          <button
            v-for="preset in clipPresets"
            :key="preset.id"
            type="button"
            class="trim-popover__preset-btn"
            :disabled="preset.sec !== null && durationSec < preset.sec"
            @click="handleApplyPreset(preset.sec)"
          >
            {{ preset.label }}
          </button>
        </div>

        <label class="trim-popover__fade-toggle">
          <input type="checkbox" :checked="isFadeEnabled" @change="handleToggleFade" />
          <span>首尾 2s 平滑淡入淡出</span>
        </label>
      </div>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onMounted, useTemplateRef, watch } from 'vue';
import type { AudioTrimRange } from '@prism-reel/shared';

import CircleLoading from '@/components/base/circle-loading/index.vue';
import LucideIcon from '@/components/base/lucide-icon/index.vue';
import { findLoudestClipWindow } from '@/engine';

import { formatTimecode } from '../../../utils/format-helpers';

type DragMode = 'start' | 'end' | 'move' | 'scrub' | null;

interface ClipPresetItem {
  id: string;
  label: string;
  sec: number | null;
}

const MIN_CLIP_SEC = 3;

const props = defineProps<{
  /**
   * 当前是否已载入真实本地音频
   */
  hasAudio: boolean;

  /**
   * 是否正在 Web Worker 中解码分析音频
   */
  isAnalyzing: boolean;

  /**
   * 音频精确总时长（秒）
   */
  durationSec: number;

  /**
   * 估算曲目速度（BPM）
   */
  bpm: number;

  /**
   * 归一化 PCM 波形振幅柱数组
   */
  waveformPeaks: ArrayLike<number>;

  /**
   * 当前生效的裁剪与淡入淡出参数
   */
  trim: AudioTrimRange;

  /**
   * 当前播放头时刻（秒）
   */
  currentTimeSec: number;
}>();

const emit = defineEmits<{
  'update:trim': [value: AudioTrimRange];
  commitTrim: [value: AudioTrimRange];
  seek: [timeSec: number];
  requestImport: [];
  close: [];
}>();

const waveBoxRef = useTemplateRef<HTMLDivElement>('waveBoxRef');
const waveCanvasRef = useTemplateRef<HTMLCanvasElement>('waveCanvasRef');
const windowRef = useTemplateRef<HTMLDivElement>('windowRef');
const handleStartRef = useTemplateRef<HTMLSpanElement>('handleStartRef');
const handleEndRef = useTemplateRef<HTMLSpanElement>('handleEndRef');

const clipPresets: readonly ClipPresetItem[] = [
  { id: 'full', label: '全曲', sec: null },
  { id: '15s', label: '副歌 15s', sec: 15 },
  { id: '30s', label: '高潮 30s', sec: 30 },
  { id: '60s', label: '片段 60s', sec: 60 },
] as const;

let dragMode: DragMode = null;
let dragOriginX = 0;
let dragStart0 = 0;
let dragEnd0 = 0;

const safeDuration = computed<number>(() => Math.max(1, props.durationSec || 1));

const effectiveStartSec = computed<number>(() =>
  Math.min(safeDuration.value - 1, Math.max(0, props.trim.startSec || 0))
);

const effectiveEndSec = computed<number>(() => {
  const raw = props.trim.endSec > effectiveStartSec.value ? props.trim.endSec : safeDuration.value;
  return Math.min(safeDuration.value, Math.max(effectiveStartSec.value + 1, raw));
});

const startPct = computed<number>(() => (effectiveStartSec.value / safeDuration.value) * 100);
const endPct = computed<number>(() => (effectiveEndSec.value / safeDuration.value) * 100);
const playheadPct = computed<number>(() =>
  Math.min(100, Math.max(0, (props.currentTimeSec / safeDuration.value) * 100))
);

const isFullTrack = computed<boolean>(
  () => effectiveStartSec.value <= 0.15 && effectiveEndSec.value >= safeDuration.value - 0.15
);

const selectionSummaryLabel = computed<string>(() => {
  const len = Math.max(1, Math.round(effectiveEndSec.value - effectiveStartSec.value));
  return isFullTrack.value ? `已选 ${len}s · 全曲` : `已选 ${len}s 片段`;
});

const isFadeEnabled = computed<boolean>(() => props.trim.fadeInSec > 0 || props.trim.fadeOutSec > 0);

/**
 * 在 HiDPI 波形画布上绘制真实 PCM 振幅柱，选区内高亮主题色、选区外柔化降饱和
 */
const drawWaveform = (): void => {
  const canvas = waveCanvasRef.value;
  const peaks = props.waveformPeaks;
  if (!canvas || !peaks || peaks.length === 0) {
    return;
  }

  const rect = canvas.getBoundingClientRect();
  const logicalW = Math.max(240, Math.round(rect.width || 560));
  const logicalH = Math.max(64, Math.round(rect.height || 82));
  const dpr = Math.min(window.devicePixelRatio || 1, 2);

  const backingW = Math.round(logicalW * dpr);
  const backingH = Math.round(logicalH * dpr);
  if (canvas.width !== backingW || canvas.height !== backingH) {
    canvas.width = backingW;
    canvas.height = backingH;
  }

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return;
  }

  ctx.save();
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, logicalW, logicalH);

  const styles = getComputedStyle(document.documentElement);
  const activeColor = styles.getPropertyValue('--color-primary').trim() || '#42b883';
  const isLight = document.documentElement.dataset.theme === 'light';
  const dimColor = isLight ? 'rgba(24, 28, 25, 0.22)' : 'rgba(255, 255, 255, 0.22)';

  const count = peaks.length;
  const barStep = logicalW / count;
  const barWidth = Math.max(1.6, barStep - 1.4);
  const startRatio = effectiveStartSec.value / safeDuration.value;
  const endRatio = effectiveEndSec.value / safeDuration.value;

  for (let i = 0; i < count; i += 1) {
    const ratio = i / count;
    const val = Math.min(1, Math.max(0.06, Number(peaks[i] ?? 0.08)));
    const barH = Math.max(4, val * (logicalH - 16));
    const x = i * barStep + (barStep - barWidth) * 0.5;
    const y = (logicalH - barH) * 0.5;

    ctx.fillStyle = ratio >= startRatio && ratio <= endRatio ? activeColor : dimColor;
    ctx.beginPath();
    ctx.roundRect(x, y, barWidth, barH, Math.min(2, barWidth * 0.5));
    ctx.fill();
  }

  ctx.restore();
};

/**
 * 响应波形区指针按下：区分左柄、右柄、选区平移与直接点击定位播放头
 */
const handlePointerDown = (event: PointerEvent): void => {
  const box = waveBoxRef.value;
  if (!box || props.durationSec <= 0) {
    return;
  }

  const rect = box.getBoundingClientRect();
  const ratio = Math.min(1, Math.max(0, (event.clientX - rect.left) / Math.max(1, rect.width)));
  dragOriginX = event.clientX;
  dragStart0 = effectiveStartSec.value;
  dragEnd0 = effectiveEndSec.value;

  if (event.target === handleStartRef.value) {
    dragMode = 'start';
  } else if (event.target === handleEndRef.value) {
    dragMode = 'end';
  } else if (event.target === windowRef.value) {
    dragMode = 'move';
  } else {
    dragMode = 'scrub';
    emit('seek', ratio * safeDuration.value);
  }

  if (typeof box.setPointerCapture === 'function') {
    try {
      box.setPointerCapture(event.pointerId);
    } catch {
      // 合成指针事件或设备指针已释放时静默降级，仍保持同容器内的拖拽追踪
    }
  }
};

/**
 * 响应波形区拖拽移动，实时更新裁剪选区与播放头位置
 */
const handlePointerMove = (event: PointerEvent): void => {
  const box = waveBoxRef.value;
  if (!dragMode || !box) {
    return;
  }

  const rect = box.getBoundingClientRect();
  const dxSec = ((event.clientX - dragOriginX) / Math.max(1, rect.width)) * safeDuration.value;
  const minSpan = Math.min(MIN_CLIP_SEC, safeDuration.value);

  if (dragMode === 'start') {
    const nextStart = Math.round(Math.max(0, Math.min(dragEnd0 - minSpan, dragStart0 + dxSec)) * 10) / 10;
    const nextTrim: AudioTrimRange = { ...props.trim, startSec: nextStart, endSec: dragEnd0 };
    emit('update:trim', nextTrim);
    emit('seek', nextStart);
    return;
  }

  if (dragMode === 'end') {
    const nextEnd =
      Math.round(Math.min(safeDuration.value, Math.max(dragStart0 + minSpan, dragEnd0 + dxSec)) * 10) / 10;
    const nextTrim: AudioTrimRange = { ...props.trim, startSec: dragStart0, endSec: nextEnd };
    emit('update:trim', nextTrim);
    emit('seek', Math.max(dragStart0, nextEnd - 1.5));
    return;
  }

  if (dragMode === 'move') {
    const span = dragEnd0 - dragStart0;
    const nextStart = Math.round(Math.max(0, Math.min(safeDuration.value - span, dragStart0 + dxSec)) * 10) / 10;
    const nextEnd = Math.round(Math.min(safeDuration.value, nextStart + span) * 10) / 10;
    const nextTrim: AudioTrimRange = { ...props.trim, startSec: nextStart, endSec: nextEnd };
    emit('update:trim', nextTrim);
    emit('seek', nextStart);
    return;
  }

  if (dragMode === 'scrub') {
    const ratio = Math.min(1, Math.max(0, (event.clientX - rect.left) / Math.max(1, rect.width)));
    emit('seek', ratio * safeDuration.value);
  }
};

/**
 * 指针抬起时结束拖拽并通知父组件将最新裁剪区间落盘至 SQLite
 */
const handlePointerUp = (): void => {
  if (!dragMode) {
    return;
  }
  const finishedMode = dragMode;
  dragMode = null;
  if (finishedMode !== 'scrub') {
    emit('commitTrim', {
      ...props.trim,
      startSec: effectiveStartSec.value,
      endSec: effectiveEndSec.value,
    });
  }
};

/**
 * 一键套用「全曲 / 副歌 15s / 高潮 30s / 片段 60s」智能能量高潮选区
 */
const handleApplyPreset = (windowSec: number | null): void => {
  let nextTrim: AudioTrimRange;
  if (windowSec === null) {
    nextTrim = {
      ...props.trim,
      startSec: 0,
      endSec: Math.round(safeDuration.value * 10) / 10,
    };
  } else {
    const best = findLoudestClipWindow(props.waveformPeaks, safeDuration.value, windowSec);
    nextTrim = {
      ...props.trim,
      startSec: best.startSec,
      endSec: best.endSec,
    };
  }
  emit('update:trim', nextTrim);
  emit('commitTrim', nextTrim);
  emit('seek', nextTrim.startSec);
};

/**
 * 切换首尾 2s 平滑淡入淡出开关
 */
const handleToggleFade = (event: Event): void => {
  const checked = Boolean((event.target as HTMLInputElement | null)?.checked);
  const nextTrim: AudioTrimRange = {
    ...props.trim,
    startSec: effectiveStartSec.value,
    endSec: effectiveEndSec.value,
    fadeInSec: checked ? 2 : 0,
    fadeOutSec: checked ? 2 : 0,
  };
  emit('update:trim', nextTrim);
  emit('commitTrim', nextTrim);
};

watch(
  () => [props.waveformPeaks, effectiveStartSec.value, effectiveEndSec.value, props.hasAudio, props.isAnalyzing],
  () => {
    void nextTick(drawWaveform);
  }
);

onMounted(() => {
  void nextTick(drawWaveform);
});
</script>

<style lang="scss" src="./trim-popover.scss" scoped></style>
