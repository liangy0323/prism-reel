<template>
  <details v-if="current" class="director-progress">
    <summary class="director-progress__summary">
      <base-spark-loading :size="18" :duration="1600" color="currentColor" label="" />
      <span class="director-progress__label" role="status">{{ activeLabel }}</span>
      <span class="director-progress__dots" aria-hidden="true">
        <i
          v-for="(step, index) in props.steps"
          :key="index"
          :class="{ 'director-progress__done': step.status === 'done' }"
        ></i>
      </span>
      <base-icon icon="ChevronDown" class="director-progress__chevron" :size="12" aria-hidden="true" />
    </summary>
    <ol class="director-progress__list">
      <li v-for="(step, index) in props.steps" :key="index" :class="`director-progress__item--${step.status}`">
        <span>{{ step.label }}</span>
        <small v-if="step.detail">{{ step.detail }}</small>
      </li>
    </ol>
  </details>
</template>

<script setup lang="ts">
import type { DirectorProgressStepItem } from '@prism-reel/shared';

/**
 * 只展示本轮实际发生的工作阶段，耗时等诊断由执行端提供。
 */
interface Props {
  /**
   * 按发生顺序排列的回合事件。
   */
  steps: readonly DirectorProgressStepItem[];
}
const props = defineProps<Props>();
const activeSteps = computed(() => props.steps.filter((step) => step.status === 'active'));
const current = computed(() => activeSteps.value[0] ?? props.steps.at(-1));
const activeLabel = computed(() =>
  activeSteps.value.length > 1 ? '正在编排整曲分镜并检索配图…' : current.value?.label
);
</script>

<style lang="scss" src="./index.scss" scoped></style>
