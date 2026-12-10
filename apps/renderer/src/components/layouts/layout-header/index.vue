<template>
  <header class="layout-header" :class="{ 'layout-header--desktop': electronAPI }">
    <strong class="layout-header__title">
      <img class="layout-header__logo" src="@/assets/images/prism-reel.svg" alt="" width="24" height="24" />
      PrismReel
    </strong>
    <div v-if="electronAPI" class="layout-header__actions">
      <span v-if="actionError" class="layout-header__status" role="status">{{ actionError }}</span>
      <div class="layout-header__window-actions" role="group" aria-label="窗口控制">
        <button
          type="button"
          class="layout-header__action"
          tabindex="-1"
          title="最小化"
          aria-label="最小化"
          @mousedown.prevent
          @click="handleWindowAction(electronAPI.window.minimize, $event)"
        >
          <lucide-icon icon="Minus" :size="16" aria-hidden="true" />
        </button>
        <button
          type="button"
          class="layout-header__action"
          tabindex="-1"
          :title="windowState?.isMaximized ? '还原' : '最大化'"
          :aria-label="windowState?.isMaximized ? '还原' : '最大化'"
          @mousedown.prevent
          @click="handleWindowAction(electronAPI.window.maximize, $event)"
        >
          <lucide-icon :icon="windowState?.isMaximized ? 'Copy' : 'Square'" :size="14" aria-hidden="true" />
        </button>
        <button
          type="button"
          class="layout-header__action"
          tabindex="-1"
          :title="windowState?.isAlwaysOnTop ? '取消置顶' : '固定窗口（置顶）'"
          aria-label="固定窗口（置顶）"
          :aria-pressed="windowState?.isAlwaysOnTop ?? false"
          @mousedown.prevent
          @click="handleWindowAction(electronAPI.window.toggleAlwaysOnTop, $event)"
        >
          <lucide-icon :icon="windowState?.isAlwaysOnTop ? 'PinOff' : 'Pin'" :size="16" aria-hidden="true" />
        </button>
        <button
          type="button"
          class="layout-header__action layout-header__action--close"
          tabindex="-1"
          title="关闭"
          aria-label="关闭"
          @mousedown.prevent
          @click="handleWindowAction(electronAPI.window.close, $event)"
        >
          <lucide-icon icon="X" :size="16" aria-hidden="true" />
        </button>
      </div>
    </div>
  </header>
</template>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue';

import LucideIcon from '@/components/base/lucide-icon/index.vue';
import type { WindowState } from '@prism-reel/shared';

const electronAPI = window.electronAPI;
const windowState = ref<WindowState | null>(null);
const actionError = ref('');
let unsubscribeWindowState: (() => void) | undefined;

/**
 * 执行窗口 IPC 请求，失败时在标题栏显示可重试的反馈。
 * 窗口控制按钮属于系统壳层控件，操作后主动释放焦点以避免失焦再激活时残留焦点外框。
 *
 * @param action 当前按钮对应的 Preload 方法。
 * @param event 触发本次操作的点击事件。
 */
const handleWindowAction = async (action: () => Promise<void>, event?: MouseEvent): Promise<void> => {
  if (event?.currentTarget instanceof HTMLElement) {
    event.currentTarget.blur();
  }
  actionError.value = '';
  try {
    await action();
  } catch {
    actionError.value = '窗口操作失败，请重试';
  }
};

onMounted(async () => {
  if (!electronAPI) return;
  unsubscribeWindowState = electronAPI.window.onStateChanged((state) => {
    windowState.value = state;
  });
  try {
    const state = await electronAPI.window.getState();
    windowState.value ??= state;
  } catch {
    actionError.value = '无法读取窗口状态';
  }
});

onBeforeUnmount(() => {
  unsubscribeWindowState?.();
});
</script>

<style lang="scss" src="./index.scss" scoped />
