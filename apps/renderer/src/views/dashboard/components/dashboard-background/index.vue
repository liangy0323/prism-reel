<template>
  <div ref="background" class="dashboard-background">
    <div class="dashboard-background__art" aria-hidden="true">
      <gradient-waves
        v-if="palette"
        :horizon-color="palette.horizon"
        :wave-color="palette.wave"
        :crest-color="palette.crest"
        :light-mode="mode === 'light'"
        :dpr="1"
      />
    </div>
    <div class="dashboard-background__content">
      <slot />
    </div>
  </div>
</template>

<script setup lang="ts">
import { shallowRef, useTemplateRef, watch } from 'vue';

import { useTheme } from '@/composables/use-theme';

import GradientWaves from './gradient-waves.vue';

const { mode } = useTheme();
const background = useTemplateRef<HTMLDivElement>('background');
const palette = shallowRef<{ horizon: string; wave: string; crest: string }>();

// WebGL 需要实际颜色值，主题提交到根节点后再从 CSS 读取颜色。
watch(
  [background, mode],
  ([element]) => {
    if (!element) return;
    const styles = getComputedStyle(element);
    palette.value = {
      horizon: styles.getPropertyValue('--dashboard-wave-horizon').trim(),
      wave: styles.getPropertyValue('--dashboard-wave-body').trim(),
      crest: styles.getPropertyValue('--dashboard-wave-crest').trim(),
    };
  },
  { flush: 'post' }
);
</script>

<style lang="scss" scoped>
.dashboard-background {
  position: relative;
  isolation: isolate;
  height: 100%;
  border-radius: inherit;

  &__art {
    position: absolute;
    inset: 1px 0 0;
    overflow: hidden;
    border-radius: inherit;
    background: radial-gradient(ellipse at 54% 100%, var(--dashboard-wave-fallback), transparent 68%);
    pointer-events: none;
  }

  &__content {
    position: relative;
    height: 100%;
  }
}
</style>
