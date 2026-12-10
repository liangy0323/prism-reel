<template>
  <aside class="layout-side glass-card" aria-label="工作台导航">
    <nav class="layout-side__nav">
      <router-link to="/dashboard" class="layout-side__item" active-class="layout-side__item--active">
        <lucide-icon icon="LayoutDashboard" :size="16" aria-hidden="true" />
        <span class="layout-side__label">工作台</span>
      </router-link>
      <router-link to="/music-visual" class="layout-side__item" active-class="layout-side__item--active">
        <lucide-icon icon="Disc3" :size="16" aria-hidden="true" />
        <span class="layout-side__label">音乐视效</span>
      </router-link>
    </nav>

    <div class="layout-side__footer">
      <button
        type="button"
        class="layout-side__item"
        :title="hasUnreadUpdate ? '设置（有可用新版本）' : '设置'"
        @click="handleOpenSettings"
      >
        <lucide-icon icon="Settings" :size="16" aria-hidden="true" />
        <span class="layout-side__label">设置</span>
        <span v-if="hasUnreadUpdate" class="layout-side__update-dot" aria-label="发现新版本" />
      </button>
    </div>
  </aside>
</template>

<script setup lang="ts">
/**
 * 导入组件
 */
import { storeToRefs } from 'pinia';

import LucideIcon from '@/components/base/lucide-icon/index.vue';
import { useSettingsStore, useUpdateStore } from '@/stores';

const { openSettings } = useSettingsStore();
const updateStore = useUpdateStore();
const { hasUnreadUpdate } = storeToRefs(updateStore);

/**
 * 打开工作台设置弹窗
 */
const handleOpenSettings = (): void => {
  openSettings();
};
</script>

<style lang="scss" src="./index.scss" scoped />
