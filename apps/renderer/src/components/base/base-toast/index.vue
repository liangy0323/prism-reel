<template>
  <teleport to="body">
    <transition-group tag="div" name="base-toast-motion" class="base-toast" aria-label="操作通知">
      <div v-for="item in items" :key="item.id" class="base-toast__item" :data-tone="item.tone">
        <base-icon :icon="icons[item.tone]" aria-hidden="true" :size="16" />
        <span :role="item.tone === 'error' ? 'alert' : 'status'">{{ item.message }}</span>
        <base-button variant="icon" size="xs" aria-label="关闭提示" @click="dismissToast(item.id)">
          <base-icon icon="X" aria-hidden="true" :size="14" />
        </base-button>
      </div>
    </transition-group>
  </teleport>
</template>

<script setup lang="ts">
import { useToast } from '@/composables/use-toast';

const { items, dismissToast } = useToast();
const icons = { success: 'Check', info: 'Info', warning: 'CircleAlert', error: 'CircleAlert' };
</script>

<style lang="scss" scoped>
.base-toast {
  position: fixed;
  inset: calc(48px + var(--layout-gap)) var(--layout-gap) auto auto;
  z-index: calc(var(--z-overlay-stack) + 1000);
  display: grid;
  gap: 8px;
  max-width: min(360px, calc(100vw - 24px));
  pointer-events: none;

  &__item {
    display: grid;
    grid-template-columns: auto 1fr auto;
    align-items: center;
    gap: 8px;
    padding: 6px 8px 6px 12px;
    border: 1px solid var(--card-border-color);
    border-radius: var(--radius-md);
    background: var(--surface-elevated);
    color: var(--text-color);
    box-shadow: var(--shadow-popover);
    font-size: var(--text-md);
    pointer-events: auto;

    &[data-tone='success'] > svg {
      color: var(--color-primary);
    }
    &[data-tone='error'] > svg {
      color: var(--color-danger);
    }
    &[data-tone='warning'] > svg {
      color: var(--color-warning);
    }
    &[data-tone='info'] > svg {
      color: var(--color-info);
    }
  }
}

.base-toast-motion-enter-active,
.base-toast-motion-leave-active {
  transition:
    opacity var(--transition-fast),
    transform var(--transition-fast);
}

.base-toast-motion-enter-from,
.base-toast-motion-leave-to {
  opacity: 0;
  transform: translateY(-4px);
}

@media (prefers-reduced-motion: reduce) {
  .base-toast-motion-enter-active,
  .base-toast-motion-leave-active {
    transition: none;
  }
}
</style>
