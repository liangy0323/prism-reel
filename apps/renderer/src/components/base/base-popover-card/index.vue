<template>
  <transition name="base-popover-card">
    <section
      v-if="props.open"
      ref="panelRef"
      class="base-popover-card"
      :style="{ '--popover-width': `${props.width}px` }"
      role="dialog"
      :aria-labelledby="titleId"
      :aria-describedby="props.subtitle ? `${titleId}-description` : undefined"
    >
      <header class="base-popover-card__header">
        <div class="base-popover-card__heading">
          <h2 :id="titleId" class="base-popover-card__title">{{ props.title }}</h2>
          <p v-if="props.subtitle" :id="`${titleId}-description`" class="base-popover-card__subtitle">
            {{ props.subtitle }}
          </p>
        </div>
        <base-button
          class="base-popover-card__close"
          variant="icon"
          size="xs"
          :aria-label="`关闭${props.title}面板`"
          @click="handleClose(true)"
        >
          <lucide-icon icon="X" :size="14" aria-hidden="true" />
        </base-button>
      </header>
      <div class="base-popover-card__body">
        <slot />
      </div>
    </section>
  </transition>
</template>

<script setup lang="ts">
import { nextTick, useId, useTemplateRef, watch } from 'vue';

import BaseButton from '@/components/base/base-button/index.vue';
import LucideIcon from '@/components/base/lucide-icon/index.vue';
import { useClickOutside } from '@/composables/use-click-outside';
import { useEscapeStack } from '@/composables/use-escape-stack';
import type { ClickOutsideTarget } from '@/types';

interface Props {
  /**
   * 工具面板是否展开。
   */
  open: boolean;

  /**
   * 面板标题，同时用作无障碍名称。
   */
  title: string;

  /**
   * 辅助说明。
   */
  subtitle?: string;

  /**
   * 面板的首选宽度，窄窗口自动收缩。
   */
  width?: number;

  /**
   * 点击这些关联控件时保留面板状态，由关联控件决定是否切换面板。
   */
  outsideExceptions?: ClickOutsideTarget[];
}

interface Emits {
  close: [];
}

const props = withDefaults(defineProps<Props>(), { width: 412 });
const emit = defineEmits<Emits>();
const panelRef = useTemplateRef<HTMLElement>('panelRef');
const titleId = useId();
let previouslyFocused: HTMLElement | null = null;

/**
 * 键盘或关闭按钮收起面板时归还焦点，外部鼠标点击保留浏览器原有行为。
 */
const handleClose = (restoreFocus: boolean): void => {
  emit('close');
  if (restoreFocus && previouslyFocused?.isConnected) previouslyFocused.focus();
};

useClickOutside(
  () => [panelRef.value, ...(props.outsideExceptions ?? [])],
  () => props.open,
  () => handleClose(false)
);
useEscapeStack(
  () => props.open,
  () => handleClose(true)
);

watch(
  () => props.open,
  async (open) => {
    if (!open) return;
    const active = document.activeElement;
    previouslyFocused = active instanceof HTMLElement && active !== document.body ? active : null;
    if (!previouslyFocused?.matches(':focus-visible')) return;

    await nextTick();
    if (props.open) panelRef.value?.querySelector<HTMLElement>('.base-popover-card__close')?.focus();
  }
);
</script>

<style lang="scss" src="./index.scss" scoped></style>
