<template>
  <div
    ref="groupRef"
    class="base-segmented"
    :class="[`base-segmented--${props.size}`, `base-segmented--${props.layout}`]"
    role="radiogroup"
    :aria-label="props.label"
    :aria-disabled="props.disabled || undefined"
  >
    <button
      v-for="(option, index) in props.options"
      :key="option.value"
      type="button"
      role="radio"
      class="base-segmented__option"
      :aria-checked="props.modelValue === option.value"
      :tabindex="index === tabIndex ? 0 : -1"
      :disabled="props.disabled || option.disabled"
      @click="handleSelect(option.value, $event)"
      @keydown="handleKeydown(index, $event)"
    >
      <slot name="option" :option="option">
        <lucide-icon v-if="option.icon" :icon="option.icon" :size="14" aria-hidden="true" />
        <span class="base-segmented__label">
          <span>{{ option.label }}</span>
          <span v-if="option.description" class="base-segmented__description">{{ option.description }}</span>
        </span>
      </slot>
    </button>
  </div>
</template>

<script setup lang="ts" generic="Value extends string | number">
import { computed, useTemplateRef } from 'vue';

import LucideIcon from '@/components/base/lucide-icon/index.vue';
import type { SegmentedOption } from '@/types';

interface Props {
  /**
   * 当前选项的值。
   */
  modelValue: Value;

  /**
   * 分段选项，顺序与键盘导航顺序一致。
   */
  options: readonly SegmentedOption<Value>[];

  /**
   * 读屏使用的选项组名称。
   */
  label: string;

  /**
   * 控件密度。
   */
  size?: 'sm' | 'md';

  /**
   * 组合轨道或可换行的选项网格。
   */
  layout?: 'track' | 'tiles';

  /**
   * 是否暂停整组选项的交互。
   */
  disabled?: boolean;
}

interface Emits {
  'update:modelValue': [value: Value];
  select: [value: Value, event: MouseEvent | KeyboardEvent];
}

const props = withDefaults(defineProps<Props>(), { size: 'sm', layout: 'track' });
const emit = defineEmits<Emits>();
const groupRef = useTemplateRef<HTMLDivElement>('groupRef');

const availableIndexes = computed(() => props.options.flatMap((option, index) => (option.disabled ? [] : [index])));
const tabIndex = computed(() => {
  const selected = availableIndexes.value.find((index) => props.options[index].value === props.modelValue);
  return selected ?? availableIndexes.value[0];
});

/**
 * 统一派发鼠标和键盘选择，保留触发位置供主题切换等交互使用。
 */
const handleSelect = (value: Value, event: MouseEvent | KeyboardEvent): void => {
  if (props.disabled || value === props.modelValue) return;
  emit('update:modelValue', value);
  emit('select', value, event);
};

/**
 * 方向键在可用选项间循环，Home 和 End 直达两端。
 */
const handleKeydown = (index: number, event: KeyboardEvent): void => {
  const indexes = availableIndexes.value;
  const position = indexes.indexOf(index);
  if (props.disabled || position < 0) return;

  let nextPosition: number;
  switch (event.key) {
    case 'ArrowRight':
    case 'ArrowDown':
      nextPosition = (position + 1) % indexes.length;
      break;
    case 'ArrowLeft':
    case 'ArrowUp':
      nextPosition = (position + indexes.length - 1) % indexes.length;
      break;
    case 'Home':
      nextPosition = 0;
      break;
    case 'End':
      nextPosition = indexes.length - 1;
      break;
    default:
      return;
  }

  event.preventDefault();
  event.stopPropagation();
  const nextIndex = indexes[nextPosition];
  groupRef.value?.querySelectorAll<HTMLButtonElement>('.base-segmented__option')[nextIndex]?.focus();
  handleSelect(props.options[nextIndex].value, event);
};
</script>

<style lang="scss" src="./index.scss" scoped></style>
