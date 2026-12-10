<template>
  <aside class="layout-side glass-card" aria-label="工作台导航">
    <nav class="layout-side__nav">
      <section v-for="group in navGroups" :key="group.id" class="layout-side__group" :aria-label="group.title">
        <h2 class="layout-side__group-title">{{ group.title }}</h2>

        <template v-for="item in group.items" :key="item.id">
          <router-link v-if="item.to" :to="item.to" class="layout-side__item" active-class="layout-side__item--active">
            <lucide-icon :icon="item.icon" :size="16" class="layout-side__icon" aria-hidden="true" />
            <span class="layout-side__label">{{ item.label }}</span>
          </router-link>

          <button v-else type="button" class="layout-side__item layout-side__item--soon" disabled :title="item.tooltip">
            <lucide-icon :icon="item.icon" :size="16" class="layout-side__icon" aria-hidden="true" />
            <span class="layout-side__label">{{ item.label }}</span>
            <span v-if="item.badge" class="layout-side__badge">{{ item.badge }}</span>
          </button>
        </template>
      </section>
    </nav>

    <div class="layout-side__footer">
      <button
        type="button"
        class="layout-side__item"
        :title="hasUnreadUpdate ? '设置（有可用新版本）' : '设置'"
        @click="handleOpenSettings"
      >
        <lucide-icon icon="Settings" :size="16" class="layout-side__icon" aria-hidden="true" />
        <span class="layout-side__label">设置</span>
        <span v-if="hasUnreadUpdate" class="layout-side__update-dot" aria-label="发现新版本" />
      </button>
    </div>
  </aside>
</template>

<script setup lang="ts">
import { storeToRefs } from 'pinia';

import LucideIcon from '@/components/base/lucide-icon/index.vue';
import { useSettingsStore, useUpdateStore } from '@/stores';
import type { SidebarNavGroup } from '@/types';

const navGroups: readonly SidebarNavGroup[] = [
  {
    id: 'workspace',
    title: '工作台',
    items: [{ id: 'dashboard', label: '工作台', icon: 'LayoutDashboard', to: '/dashboard' }],
  },
  {
    id: 'studios',
    title: '场景',
    items: [
      { id: 'music-visual', label: '音乐视效', icon: 'Disc3', to: '/music-visual' },
      {
        id: 'beat-promo',
        label: '卡点宣发',
        icon: 'Zap',
        badge: '规划中',
        tooltip: '规划中 · 鼓点节拍与发布会大字报快闪',
      },
      {
        id: 'data-motion',
        label: '数据动效',
        icon: 'ChartNoAxesCombined',
        badge: '规划中',
        tooltip: '规划中 · 动态排行竞赛与图表生长视频',
      },
    ],
  },
];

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
