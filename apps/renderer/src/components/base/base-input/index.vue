<template>
  <span
    class="base-input"
    :class="[$attrs.class, `base-input--${props.size}`]"
    :style="$attrs.style as StyleValue"
    :data-invalid="props.invalid || undefined"
  >
    <span v-if="$slots.prefix" class="base-input__addon"><slot name="prefix" /></span>
    <input
      v-bind="getInputAttrs()"
      v-model="value"
      class="base-input__native"
      :class="{ 'base-input__native--mono': props.mono }"
      :type="props.showPassword && passwordVisible ? 'text' : props.type"
      :disabled="props.disabled"
      :readonly="props.readonly"
      :aria-invalid="props.invalid || undefined"
    />
    <base-button
      v-if="props.clearable && value && !props.disabled && !props.readonly"
      variant="icon"
      size="xs"
      aria-label="清空输入"
      @click="value = ''"
    >
      <base-icon icon="X" :size="14" aria-hidden="true" />
    </base-button>
    <base-button
      v-if="props.showPassword"
      variant="icon"
      size="xs"
      :disabled="props.disabled"
      :aria-label="passwordVisible ? '隐藏密码' : '显示密码'"
      @click="passwordVisible = !passwordVisible"
    >
      <base-icon :icon="passwordVisible ? 'EyeOff' : 'Eye'" :size="15" aria-hidden="true" />
    </base-button>
    <span v-if="$slots.suffix" class="base-input__addon"><slot name="suffix" /></span>
  </span>
</template>

<script setup lang="ts">
import type { StyleValue } from 'vue';

defineOptions({ inheritAttrs: false });
const value = defineModel<string>({ required: true });

interface Props {
  /**
   * sm 用于紧凑面板，md 用于常规表单。
   */
  size?: 'sm' | 'md';
  /**
   * 原生输入类型，用于控制键盘行为与浏览器填充。
   */
  type?: 'text' | 'url' | 'password' | 'search';
  /**
   * 路径或标识符是否采用等宽字体。
   */
  mono?: boolean;
  /**
   * 有可编辑内容时是否提供清空按钮。
   */
  clearable?: boolean;
  /**
   * 是否提供切换密码可见性的按钮。
   */
  showPassword?: boolean;
  /**
   * 当前值是否校验失败，并同步原生输入框的无障碍状态。
   */
  invalid?: boolean;
  /**
   * 是否禁用输入框及其操作按钮。
   */
  disabled?: boolean;
  /**
   * 是否允许选取和复制而禁止修改内容。
   */
  readonly?: boolean;
}

const props = withDefaults(defineProps<Props>(), { size: 'md', type: 'text' });

const passwordVisible = ref(false);
const attrs = useAttrs();

/**
 * 渲染时读取最新的表单属性和事件，外部类名与样式留在带边框的根节点。
 *
 * @returns 本次渲染的原生输入属性。
 */
const getInputAttrs = () =>
  Object.fromEntries(Object.entries(attrs).filter(([name]) => name !== 'class' && name !== 'style'));
</script>

<style lang="scss" scoped>
.base-input {
  display: inline-flex;
  align-items: center;
  width: 100%;
  min-width: 0;
  gap: 4px;
  height: 34px;
  padding: 0 10px;
  border: 1px solid var(--card-border-color);
  border-radius: var(--radius-md);
  background: var(--surface-subtle);
  transition: border-color var(--transition-fast);

  &--sm {
    height: 30px;
  }
  &:focus-within {
    border-color: var(--focus-ring-color);
  }
  &[data-invalid] {
    border-color: var(--color-danger);
  }
  &:has(:disabled) {
    opacity: 0.55;
  }

  &__native {
    flex: 1;
    min-width: 0;
    height: 100%;
    padding: 0;
    border: 0;
    outline: none;
    background: transparent;
    color: var(--text-color);
    font-size: var(--text-md);
    &::placeholder {
      color: var(--text-muted);
    }
    &--mono {
      font-family: var(--font-mono);
    }
  }

  &__addon {
    color: var(--text-secondary);
  }
}
</style>
