<template>
  <header class="layout-header" :class="{ 'layout-header--desktop': electronAPI }">
    <strong class="layout-header__title">PrismReel</strong>
    <div class="layout-header__actions">
      <span v-if="actionError" class="layout-header__status" role="status">{{ actionError }}</span>
      <button
        type="button"
        class="layout-header__action"
        :title="themeActionLabel"
        :aria-label="themeActionLabel"
        :disabled="themePending"
        @click="handleToggleTheme"
      >
        <lucide-icon :icon="mode === 'dark' ? 'Sun' : 'Moon'" :size="17" aria-hidden="true" />
      </button>

      <div v-if="electronAPI" class="layout-header__window-actions" role="group" aria-label="窗口控制">
        <button
          type="button"
          class="layout-header__action"
          title="最小化"
          aria-label="最小化"
          @click="handleWindowAction(electronAPI.window.minimize)"
        >
          <lucide-icon icon="Minus" :size="16" aria-hidden="true" />
        </button>
        <button
          type="button"
          class="layout-header__action"
          :title="windowState?.isMaximized ? '还原' : '最大化'"
          :aria-label="windowState?.isMaximized ? '还原' : '最大化'"
          @click="handleWindowAction(electronAPI.window.maximize)"
        >
          <lucide-icon :icon="windowState?.isMaximized ? 'Copy' : 'Square'" :size="14" aria-hidden="true" />
        </button>
        <button
          type="button"
          class="layout-header__action"
          :title="windowState?.isAlwaysOnTop ? '取消置顶' : '固定窗口（置顶）'"
          aria-label="固定窗口（置顶）"
          :aria-pressed="windowState?.isAlwaysOnTop ?? false"
          @click="handleWindowAction(electronAPI.window.toggleAlwaysOnTop)"
        >
          <lucide-icon :icon="windowState?.isAlwaysOnTop ? 'PinOff' : 'Pin'" :size="16" aria-hidden="true" />
        </button>
        <button
          type="button"
          class="layout-header__action layout-header__action--close"
          title="关闭"
          aria-label="关闭"
          @click="handleWindowAction(electronAPI.window.close)"
        >
          <lucide-icon icon="X" :size="16" aria-hidden="true" />
        </button>
      </div>
    </div>
  </header>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';

import LucideIcon from '@/components/base/lucide-icon/index.vue';
import { useTheme } from '@/composables/use-theme';
import { IPC_CHANNELS } from '@prism-reel/shared';
import type { WindowState } from '@prism-reel/shared';

const { mode, toggleTheme } = useTheme();

const electronAPI = window.electronAPI;
const windowState = ref<WindowState | null>(null);
const themePending = ref(false);
const actionError = ref('');

const themeActionLabel = computed(() => (mode.value === 'dark' ? '切换到浅色主题' : '切换到深色主题'));

/**
 * 主题写入期间禁用切换按钮，避免连续点击提交相互覆盖的偏好。
 */
const handleToggleTheme = async (): Promise<void> => {
  themePending.value = true;
  actionError.value = '';
  try {
    await toggleTheme();
  } catch {
    actionError.value = '主题切换失败，请重试';
  } finally {
    themePending.value = false;
  }
};

/**
 * 执行窗口 IPC 请求，失败时在标题栏显示可重试的反馈。
 *
 * @param action 当前按钮对应的 Preload 方法。
 */
const handleWindowAction = async (action: () => Promise<void>): Promise<void> => {
  actionError.value = '';
  try {
    await action();
  } catch {
    actionError.value = '窗口操作失败，请重试';
  }
};

/**
 * 接收 Electron 推送的状态，系统快捷键触发的最大化也会更新标题栏。
 *
 * @param state 所属窗口当前的最大化和置顶状态。
 */
const handleWindowState = (state: WindowState): void => {
  windowState.value = state;
};

onMounted(async () => {
  if (!electronAPI) return;
  electronAPI.on(IPC_CHANNELS.WINDOW_STATE_CHANGED, handleWindowState);
  try {
    const state = await electronAPI.window.getState();
    windowState.value ??= state;
  } catch {
    actionError.value = '无法读取窗口状态';
  }
});

onBeforeUnmount(() => {
  electronAPI?.off(IPC_CHANNELS.WINDOW_STATE_CHANGED, handleWindowState);
});
</script>

<style lang="scss" src="./index.scss" scoped />
