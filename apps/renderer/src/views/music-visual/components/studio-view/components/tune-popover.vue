<template>
  <div class="tune-popover" role="dialog" aria-label="画面微调设置">
    <div class="tune-popover__head">
      <div class="tune-popover__title-group">
        <span class="tune-popover__title">前景与光影微调</span>
        <span class="tune-popover__sub">实时驱动 WebGL2 着色器与 HiDPI 前景层</span>
      </div>
      <button type="button" class="tune-popover__close" aria-label="关闭画面微调面板" @click="emit('close')">
        <lucide-icon icon="X" :size="14" aria-hidden="true" />
      </button>
    </div>

    <div class="tune-popover__section">
      <span class="tune-popover__label">前景主体</span>
      <div class="tune-popover__mode-grid">
        <button
          v-for="mode in foregroundOptions"
          :key="mode.value"
          type="button"
          class="tune-popover__mode-btn"
          :class="{ 'tune-popover__mode-btn--active': foregroundMode === mode.value }"
          @click="emit('update:foregroundMode', mode.value)"
        >
          <lucide-icon :icon="mode.icon" :size="14" aria-hidden="true" />
          <span>{{ mode.label }}</span>
        </button>
      </div>
    </div>

    <div class="tune-popover__slider-group">
      <div class="tune-popover__slider-row">
        <label class="tune-popover__label" for="studio-intensity-range">音画律动强度</label>
        <span class="tune-popover__value">{{ intensity.toFixed(2) }}x</span>
      </div>
      <input
        id="studio-intensity-range"
        type="range"
        class="tune-popover__range"
        min="0.2"
        max="1.6"
        step="0.05"
        :value="intensity"
        @input="handleRangeInput('intensity', $event)"
      />
    </div>

    <div class="tune-popover__slider-group">
      <div class="tune-popover__slider-row">
        <label class="tune-popover__label" for="studio-speed-range">背景光影流速</label>
        <span class="tune-popover__value">{{ speed.toFixed(2) }}x</span>
      </div>
      <input
        id="studio-speed-range"
        type="range"
        class="tune-popover__range"
        min="0.3"
        max="2.0"
        step="0.05"
        :value="speed"
        @input="handleRangeInput('speed', $event)"
      />
    </div>

    <div class="tune-popover__section">
      <div class="tune-popover__palette-head">
        <span class="tune-popover__label">氛围色板</span>
        <button type="button" class="tune-popover__reset-btn" @click="emit('resetPalette')">
          还原当前着色器默认色
        </button>
      </div>

      <div class="tune-popover__palette-grid">
        <label v-for="slot in paletteSlots" :key="slot.key" class="tune-popover__swatch-card">
          <span class="tune-popover__swatch-preview" :style="{ backgroundColor: palette[slot.key] }" />
          <span class="tune-popover__swatch-meta">
            <span class="tune-popover__swatch-name">{{ slot.label }}</span>
            <span class="tune-popover__swatch-hex">{{ palette[slot.key] }}</span>
          </span>
          <input
            type="color"
            class="tune-popover__color-input"
            :aria-label="`调整${slot.label}`"
            :value="normalizeHexColor(palette[slot.key])"
            @input="handleColorInput(slot.key, $event)"
          />
        </label>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import type { MusicVisualForegroundMode, ThemePalette } from '@prism-reel/shared';

import LucideIcon from '@/components/base/lucide-icon/index.vue';
import type { LucideIconName } from '@/components/base/lucide-icon/icons';

type EditablePaletteKey = 'bg' | 'c1' | 'c2' | 'accent';

interface ForegroundOption {
  value: MusicVisualForegroundMode;
  label: string;
  icon: LucideIconName;
}

interface PaletteSlot {
  key: EditablePaletteKey;
  label: string;
}

const props = defineProps<{
  /**
   * 当前前景主体模式
   */
  foregroundMode: MusicVisualForegroundMode;

  /**
   * 音频驱动响应强度（0.2~1.6）
   */
  intensity: number;

  /**
   * 背景光影流速（0.3~2.0）
   */
  speed: number;

  /**
   * 当前场景色板
   */
  palette: ThemePalette;
}>();

const emit = defineEmits<{
  'update:foregroundMode': [value: MusicVisualForegroundMode];
  'update:intensity': [value: number];
  'update:speed': [value: number];
  'update:palette': [value: ThemePalette];
  resetPalette: [];
  close: [];
}>();

const foregroundOptions: readonly ForegroundOption[] = [
  { value: 'minimal-cinema', label: '纯净电影', icon: 'Film' },
  { value: 'vinyl-disc', label: '拟物黑胶', icon: 'Disc3' },
  { value: 'sound-rail', label: '声场光轨', icon: 'Radio' },
] as const;

const paletteSlots: readonly PaletteSlot[] = [
  { key: 'bg', label: '深底色' },
  { key: 'c1', label: '中调色' },
  { key: 'c2', label: '辉光色' },
  { key: 'accent', label: '强调色' },
] as const;

/**
 * 将 3 位或带透明度十六进制颜色规整为原生 `<input type="color">` 支持的 6 位 `#rrggbb`
 */
const normalizeHexColor = (hex: string): string => {
  const cleaned = hex.trim();
  if (/^#[0-9a-f]{6}$/i.test(cleaned)) {
    return cleaned;
  }
  if (/^#[0-9a-f]{3}$/i.test(cleaned)) {
    const r = cleaned[1];
    const g = cleaned[2];
    const b = cleaned[3];
    return `#${r}${r}${g}${g}${b}${b}`;
  }
  return '#42b883';
};

/**
 * 分发滑块数值变化
 */
const handleRangeInput = (field: 'intensity' | 'speed', event: Event): void => {
  const raw = Number((event.target as HTMLInputElement | null)?.value);
  if (!Number.isFinite(raw)) {
    return;
  }
  if (field === 'intensity') {
    emit('update:intensity', raw);
  } else {
    emit('update:speed', raw);
  }
};

/**
 * 分发单个色板通道的实时取色变更
 */
const handleColorInput = (key: EditablePaletteKey, event: Event): void => {
  const value = (event.target as HTMLInputElement | null)?.value;
  if (!value) {
    return;
  }
  emit('update:palette', {
    ...props.palette,
    [key]: value,
  });
};
</script>

<style lang="scss" src="./tune-popover.scss" scoped></style>
