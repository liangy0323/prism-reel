<template>
  <section class="studios-strip" aria-label="创作工坊">
    <button
      type="button"
      class="dashboard-page__card glass-card studios-strip__card studios-strip__card--ready"
      @click="emit('enter-music-visual')"
    >
      <div class="studios-strip__top">
        <span class="studios-strip__icon studios-strip__icon--ready">
          <lucide-icon icon="Disc3" :size="18" aria-hidden="true" />
        </span>
        <span class="studios-strip__badge studios-strip__badge--ready">已就绪</span>
      </div>

      <div class="studios-strip__body">
        <strong class="studios-strip__title">音乐视效</strong>
        <span class="studios-strip__sub">WebGL2 着色器 · 8D 声场 · 动态歌词</span>
      </div>

      <span class="studios-strip__footer studios-strip__footer--ready">
        <span>开始创作</span>
        <lucide-icon icon="ArrowRight" :size="14" class="studios-strip__arrow" aria-hidden="true" />
      </span>
    </button>

    <article class="dashboard-page__card glass-card studios-strip__card studios-strip__card--soon">
      <div class="studios-strip__top">
        <span class="studios-strip__icon">
          <lucide-icon icon="Zap" :size="18" aria-hidden="true" />
        </span>
        <span class="studios-strip__badge">规划中</span>
      </div>

      <div class="studios-strip__body">
        <strong class="studios-strip__title">卡点宣发</strong>
        <span class="studios-strip__sub">鼓点节拍 · 发布会大字报快闪</span>
      </div>

      <span class="studios-strip__footer">即将推出</span>
    </article>

    <article class="dashboard-page__card glass-card studios-strip__card studios-strip__card--soon">
      <div class="studios-strip__top">
        <span class="studios-strip__icon">
          <lucide-icon icon="ChartNoAxesCombined" :size="18" aria-hidden="true" />
        </span>
        <span class="studios-strip__badge">规划中</span>
      </div>

      <div class="studios-strip__body">
        <strong class="studios-strip__title">数据动效</strong>
        <span class="studios-strip__sub">动态排行竞赛 · 图表生长视频</span>
      </div>

      <span class="studios-strip__footer">即将推出</span>
    </article>
  </section>
</template>

<script setup lang="ts">
import LucideIcon from '@/components/base/lucide-icon/index.vue';

const emit = defineEmits<{
  'enter-music-visual': [];
}>();
</script>

<style lang="scss" src="./studios-strip.scss" scoped></style>
