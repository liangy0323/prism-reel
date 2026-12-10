<template>
  <section class="dashboard-page__card glass-card hero-banner" aria-labelledby="dashboard-banner-title">
    <canvas ref="canvasRef" class="hero-banner__canvas" aria-hidden="true" />

    <div class="hero-banner__inner">
      <h1 id="dashboard-banner-title" class="hero-banner__title">
        实时着色器与 AI 导演，把创意渲染成 60fps 电影级成片
      </h1>
      <p class="hero-banner__desc">开源、本地优先的动效视频工坊，零水印直出 1080p60 MP4。</p>
      <button type="button" class="hero-banner__cta" @click="emit('enter-music-visual')">
        <span>进入音乐视效</span>
        <lucide-icon icon="ArrowRight" :size="15" aria-hidden="true" />
      </button>
    </div>
  </section>
</template>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, useTemplateRef } from 'vue';

import LucideIcon from '@/components/base/lucide-icon/index.vue';
import { useTheme } from '@/composables/use-theme';
import { mountAuroraBanner } from '@/engine';
import type { AuroraBannerHandle } from '@/types';

const emit = defineEmits<{
  'enter-music-visual': [];
}>();

const { mode, primaryColor, onThemeChange } = useTheme();
const canvasRef = useTemplateRef<HTMLCanvasElement>('canvasRef');
let aurora: AuroraBannerHandle | null = null;

// 订阅全局主题与品牌强调色统一下发事件，自动随组件卸载解绑。
onThemeChange(({ mode: nextMode, primaryColor: nextColor }) => {
  aurora?.setTheme(nextMode);
  aurora?.setColor(nextColor);
});

onMounted(() => {
  const canvas = canvasRef.value;
  if (!canvas) return;
  try {
    aurora = mountAuroraBanner(canvas, {
      theme: mode.value,
      color: primaryColor.value,
    });
  } catch {
    aurora = null;
  }
});

onBeforeUnmount(() => {
  aurora?.dispose();
  aurora = null;
});
</script>

<style lang="scss" src="./hero-banner.scss" scoped></style>
