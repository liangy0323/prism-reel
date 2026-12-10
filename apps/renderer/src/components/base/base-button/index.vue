<template>
  <button
    :type="props.type"
    class="base-button"
    :class="[`base-button--${props.variant}`, `base-button--${props.size}`]"
    :disabled="props.disabled || props.loading"
    :aria-busy="props.loading || undefined"
  >
    <circle-loading v-if="props.loading" :size="13" color="currentColor" aria-hidden="true" />
    <slot />
  </button>
</template>

<script setup lang="ts">
import CircleLoading from '@/components/base/circle-loading/index.vue';

interface Props {
  /**
   * 原生按钮类型，表单提交按钮显式传入 submit。
   */
  type?: 'button' | 'submit' | 'reset';

  /**
   * 按钮的语义和视觉优先级。
   */
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger' | 'icon';

  /**
   * 控件尺寸，与周围行高或工具栏密度匹配。
   */
  size?: 'xs' | 'sm' | 'md';

  /**
   * 是否暂停交互。
   */
  disabled?: boolean;

  /**
   * 是否显示执行中的反馈，并阻止重复提交。
   */
  loading?: boolean;
}

const props = withDefaults(defineProps<Props>(), { type: 'button', variant: 'secondary', size: 'md' });
</script>

<style lang="scss" src="./index.scss" scoped></style>
