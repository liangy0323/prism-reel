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
          <span class="appearance-panel__row-desc">当前主题自动匹配的高对比度品牌强调色，用于高亮与聚焦轮廓。</span>
        </div>
        <div class="appearance-panel__swatch">
          <span class="appearance-panel__swatch-dot" aria-hidden="true" />
          <span class="appearance-panel__swatch-text">{{ activePrimaryLabel }}</span>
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
import type { ThemeMode } from '@prism-reel/shared';

import BaseSegmented from '@/components/base/base-segmented/index.vue';
import { useTheme } from '@/composables/use-theme';

/**
 * 颜色模式预览项结构
 */
interface ThemeModeOption {
  /**
   * 主题模式标识
   */
  value: ThemeMode;

  /**
   * 卡片下方展示标签
   */
  label: string;
}

const themeOptions: readonly ThemeModeOption[] = [
  { value: 'light', label: '浅色' },
  { value: 'dark', label: '深色' },
];

const { mode, isPending, setTheme } = useTheme();
const themeError = ref('');

const activePrimaryLabel = computed(() => (mode.value === 'dark' ? '翠绿 · #42B883' : '森绿 · #17843A'));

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
</script>

<style lang="scss" src="./appearance-panel.scss" scoped></style>
