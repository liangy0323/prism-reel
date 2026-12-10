<template>
  <section class="appearance-panel" aria-labelledby="settings-appearance-title">
    <header class="appearance-panel__header">
      <h2 id="settings-appearance-title" class="appearance-panel__title">主题</h2>
      <p class="appearance-panel__subtitle">选择工作台界面的显示风格，已创建视频的场景色板不受工作台主题影响。</p>
    </header>

    <div class="appearance-panel__group">
      <h3 class="appearance-panel__group-title">视觉风格</h3>

      <div class="appearance-panel__row">
        <div class="appearance-panel__row-meta">
          <span class="appearance-panel__row-label">颜色模式</span>
          <span class="appearance-panel__row-desc">在浅色与深色模式之间切换，桌面端会自动持久化偏好。</span>
        </div>

        <base-segmented
          class="appearance-panel__modes"
          label="界面颜色模式"
          layout="tiles"
          :options="themeOptions"
          :model-value="mode"
          :disabled="isPending"
          @select="handleSelectMode"
        >
          <template #option="{ option }">
            <span class="appearance-panel__preview-option">
              <span
                class="appearance-panel__preview"
                :class="`appearance-panel__preview--${option.value}`"
                aria-hidden="true"
              >
                <span class="appearance-panel__preview-side">
                  <span class="appearance-panel__preview-dot" />
                  <span class="appearance-panel__preview-bar" />
                  <span class="appearance-panel__preview-bar appearance-panel__preview-bar--short" />
                </span>
                <span class="appearance-panel__preview-main">
                  <span class="appearance-panel__preview-line appearance-panel__preview-line--accent" />
                  <span class="appearance-panel__preview-line" />
                  <span class="appearance-panel__preview-line appearance-panel__preview-line--short" />
                </span>
              </span>
              <span class="appearance-panel__mode-name">{{ option.label }}</span>
            </span>
          </template>
        </base-segmented>
      </div>

      <div v-if="themeError" class="appearance-panel__error" role="status">{{ themeError }}</div>

      <div class="appearance-panel__row">
        <div class="appearance-panel__row-meta">
          <span class="appearance-panel__row-label">强调色</span>
          <span class="appearance-panel__row-desc">
            选择工作台品牌强调色，即时联动按钮、侧栏选中态、卡片高光边与工作台极光色相。
          </span>
        </div>

        <div class="appearance-panel__accent-control">
          <div class="appearance-panel__accent-list" role="radiogroup" aria-label="界面品牌强调色">
            <button
              v-for="preset in accentPresets"
              :key="preset.id"
              type="button"
              role="radio"
              class="appearance-panel__accent-dot"
              :class="{ 'appearance-panel__accent-dot--active': accent === preset.id }"
              :style="{
                '--swatch-color': mode === 'light' ? preset.light : preset.dark,
                '--swatch-contrast': mode === 'light' ? preset.lightContrast : preset.darkContrast,
              }"
              :aria-checked="accent === preset.id"
              :aria-label="preset.name"
              :title="`${preset.name}（${(mode === 'light' ? preset.light : preset.dark).toUpperCase()}）`"
              @click="handleSelectAccent(preset.id)"
            >
              <lucide-icon v-if="accent === preset.id" icon="Check" :size="12" :stroke-width="2.6" aria-hidden="true" />
            </button>
          </div>
          <span class="appearance-panel__accent-name">{{ activeAccentPreset.name }}</span>
        </div>
      </div>

      <div class="appearance-panel__row appearance-panel__row--last">
        <div class="appearance-panel__row-meta">
          <span class="appearance-panel__row-label">切换动效</span>
          <span class="appearance-panel__row-desc"
            >切换颜色模式时从触发位置圆形扩散展开，若系统开启减少动效则自动直切。</span
          >
        </div>
        <span class="appearance-panel__tag">已随系统适配</span>
      </div>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { THEME_ACCENT_MAP, THEME_ACCENT_PRESETS } from '@prism-reel/shared';
import type { ThemeAccent, ThemeMode } from '@prism-reel/shared';

import BaseSegmented from '@/components/base/base-segmented/index.vue';
import LucideIcon from '@/components/base/lucide-icon/index.vue';
import { useTheme } from '@/composables/use-theme';
import type { ThemeModeOption } from '@/types';

const themeOptions: readonly ThemeModeOption[] = [
  { value: 'light', label: '浅色' },
  { value: 'dark', label: '深色' },
];
const accentPresets = THEME_ACCENT_PRESETS;

const { mode, accent, isPending, setTheme, setAccent } = useTheme();
const themeError = ref('');

const activeAccentPreset = computed(() => THEME_ACCENT_MAP[accent.value] ?? THEME_ACCENT_PRESETS[0]!);

/**
 * 切换为指定主题，并将点击事件透传给圆形扩散动效计算圆心
 */
const handleSelectMode = async (targetMode: ThemeMode, event: MouseEvent | KeyboardEvent): Promise<void> => {
  if (isPending.value || mode.value === targetMode) {
    return;
  }

  themeError.value = '';
  try {
    await setTheme(targetMode, event);
  } catch {
    themeError.value = '主题切换失败，请重试';
  }
};

/**
 * 切换并持久化品牌强调色，即时联动全站 UI 令牌与 Canvas/WebGL 极光
 */
const handleSelectAccent = async (targetAccent: ThemeAccent): Promise<void> => {
  if (accent.value === targetAccent) {
    return;
  }

  themeError.value = '';
  try {
    await setAccent(targetAccent);
  } catch {
    themeError.value = '强调色保存失败，请重试';
  }
};
</script>

<style lang="scss" src="./appearance-panel.scss" scoped></style>
