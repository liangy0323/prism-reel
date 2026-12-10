<template>
  <input :checked="checked" class="base-switch" type="checkbox" role="switch" @change="handleChange" />
</template>

<script setup lang="ts">
const checked = defineModel<boolean>({ required: true });

/**
 * 提交用户选择并恢复当前已确认值，等待调用方完成异步保存后同步开关状态。
 *
 * @param event 原生复选框的变更事件。
 */
const handleChange = (event: Event): void => {
  const input = event.currentTarget as HTMLInputElement;
  checked.value = input.checked;
  input.checked = checked.value;
};
</script>

<style lang="scss" scoped>
.base-switch {
  appearance: none;
  display: inline-grid;
  align-items: center;
  flex: none;
  width: 30px;
  height: 18px;
  margin: 0;
  padding: 2px;
  border: 1px solid var(--border-strong);
  border-radius: 999px;
  background: var(--surface-subtle);
  cursor: pointer;

  &::before {
    content: '';
    width: 12px;
    height: 12px;
    border-radius: 50%;
    background: var(--text-muted);
    transition: transform var(--transition-fast);
  }

  &:checked {
    border-color: var(--color-primary);
    background: var(--color-primary);

    &::before {
      background: var(--color-primary-contrast);
      transform: translateX(12px);
    }
  }

  &:focus-visible {
    outline: 2px solid var(--focus-ring-color);
    outline-offset: 2px;
  }
  &:disabled {
    opacity: 0.55;
    cursor: not-allowed;
  }
}
</style>
