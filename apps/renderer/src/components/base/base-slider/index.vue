<template>
  <span class="base-slider">
    <span v-if="props.label" class="base-slider__header">
      <label :for="inputId">{{ props.label }}</label>
      <span class="base-slider__meta">
        <span v-if="props.readout !== undefined" class="base-slider__value">{{ props.readout }}</span>
        <base-button
          v-if="props.resetValue !== undefined"
          variant="ghost"
          size="xs"
          :aria-label="`重置${props.label}`"
          :disabled="props.disabled || model === props.resetValue"
          @click="model = props.resetValue"
        >
          重置
        </base-button>
      </span>
    </span>
    <input
      :id="inputId"
      class="base-slider__input"
      :style="{ '--slider-progress': progress }"
      type="range"
      :min="props.min"
      :max="props.max"
      :step="props.step"
      :value="model"
      :aria-label="props.ariaLabel"
      :aria-valuetext="props.readout"
      :disabled="props.disabled || props.max <= props.min"
      @input="handleInput"
    />
  </span>
</template>

<script setup lang="ts">
import { computed, useId } from 'vue';

import BaseButton from '@/components/base/base-button/index.vue';

const model = defineModel<number>({ required: true });

interface Props {
  /**
   * 数值范围的起点。
   */
  min: number;

  /**
   * 数值范围的终点。
   */
  max: number;

  /**
   * 键盘和指针调节共用的步长。
   */
  step?: number;

  /**
   * 外部标签关联的输入框 ID，省略时生成唯一值。
   */
  inputId?: string;

  /**
   * 单独使用时在滑块上方显示的标题。
   */
  label?: string;

  /**
   * 没有可见标题时提供的无障碍名称。
   */
  ariaLabel?: string;

  /**
   * 由业务格式化的数值读数，可包含单位。
   */
  readout?: string;

  /**
   * 提供时在标题栏显示重置操作。
   */
  resetValue?: number;

  /**
   * 是否禁用输入和重置。
   */
  disabled?: boolean;
}

const props = withDefaults(defineProps<Props>(), { step: 1 });
const generatedId = useId();
const inputId = computed(() => props.inputId ?? `${generatedId}-slider`);
const progress = computed(() => {
  const span = props.max - props.min;
  return `${span <= 0 ? 0 : Math.min(100, Math.max(0, ((model.value - props.min) / span) * 100))}%`;
});

/**
 * 原生范围输入负责步进和边界约束，组件统一回传数字。
 */
const handleInput = (event: Event): void => {
  const value = (event.currentTarget as HTMLInputElement).valueAsNumber;
  if (Number.isFinite(value)) model.value = value;
};
</script>

<style lang="scss" src="./index.scss" scoped></style>
