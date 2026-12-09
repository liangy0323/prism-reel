<template>
  <base-dialog v-model="isOpen" title="设置" :width="840" :height="580" :show-header="false" :body-padding="false">
    <div class="settings-dialog">
      <aside class="settings-dialog__sidebar" aria-label="设置分类导航">
        <header class="settings-dialog__sidebar-header">
          <h2 class="settings-dialog__sidebar-title">设置</h2>
        </header>

        <base-scrollbar>
          <nav class="settings-dialog__nav">
            <span class="settings-dialog__nav-group">工作台</span>
            <button
              v-for="item in navItems"
              :key="item.id"
              type="button"
              class="settings-dialog__nav-item"
              :class="{ 'settings-dialog__nav-item--active': activeSection === item.id }"
              @click="handleSelectSection(item.id)"
            >
              <lucide-icon :icon="item.icon" :size="16" aria-hidden="true" />
              <span class="settings-dialog__nav-label">{{ item.label }}</span>
              <span v-if="item.id === 'models' && modelList.length > 0" class="settings-dialog__nav-count">
                {{ modelList.length }}
              </span>
              <span
                v-else-if="item.id === 'about' && hasUnreadUpdate"
                class="settings-dialog__nav-dot"
                aria-label="发现可用更新"
              />
            </button>
          </nav>
        </base-scrollbar>
      </aside>

      <main class="settings-dialog__content">
        <base-scrollbar>
          <div class="settings-dialog__panel">
            <appearance-panel v-if="activeSection === 'appearance'" />
            <models-panel v-else-if="activeSection === 'models'" />
            <export-panel v-else-if="activeSection === 'export'" />
            <about-panel v-else-if="activeSection === 'about'" />
          </div>
        </base-scrollbar>
      </main>
    </div>
  </base-dialog>
</template>

<script setup lang="ts">
import { watch } from 'vue';
import { storeToRefs } from 'pinia';

import BaseDialog from '@/components/base/base-dialog/index.vue';
import BaseScrollbar from '@/components/base/base-scrollbar/index.vue';
import LucideIcon from '@/components/base/lucide-icon/index.vue';
import type { LucideIconName } from '@/components/base/lucide-icon/icons';
import { useModelStore, useSettingsStore, useUpdateStore } from '@/stores';
import type { SettingsSectionId } from '@/types';

import AboutPanel from './components/about-panel.vue';
import AppearancePanel from './components/appearance-panel.vue';
import ExportPanel from './components/export-panel.vue';
import ModelsPanel from './components/models-panel.vue';

/**
 * 设置弹窗左侧导航菜单项定义
 */
interface SettingsNavItem {
  /**
   * 导航分区标识
   */
  id: SettingsSectionId;

  /**
   * 展示文案
   */
  label: string;

  /**
   * 对应 Lucide 图标名
   */
  icon: LucideIconName;
}

const navItems: readonly SettingsNavItem[] = [
  { id: 'appearance', label: '主题', icon: 'Palette' },
  { id: 'models', label: '模型', icon: 'Cpu' },
  { id: 'export', label: '导出与存储', icon: 'FolderOpen' },
  { id: 'about', label: '关于与更新', icon: 'ShieldCheck' },
];

const settingsStore = useSettingsStore();
const { isOpen, activeSection } = storeToRefs(settingsStore);
const { setActiveSection } = settingsStore;

const modelStore = useModelStore();
const { modelList } = storeToRefs(modelStore);
const { loadModels } = modelStore;

const updateStore = useUpdateStore();
const { hasUnreadUpdate } = storeToRefs(updateStore);
const { refreshPreferences } = updateStore;

/**
 * 切换设置弹窗左侧激活分区
 */
const handleSelectSection = (section: SettingsSectionId): void => {
  setActiveSection(section);
};

watch(isOpen, (opened) => {
  if (opened) {
    void loadModels().catch(() => undefined);
    void refreshPreferences().catch(() => undefined);
  }
});
</script>

<style lang="scss" src="./index.scss" scoped></style>
