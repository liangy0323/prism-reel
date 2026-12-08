import { defineStore } from 'pinia';
import { ref } from 'vue';

import type { SettingsSectionId } from '@/types';

/**
 * 工作台设置弹窗状态 Store
 *
 * 供左侧边栏「设置」入口与通用输入框「管理模型」快捷入口统一唤起并定位到目标分区。
 */
export const useSettingsStore = defineStore('settings', () => {
  const isOpen = ref(false);
  const activeSection = ref<SettingsSectionId>('appearance');

  /**
   * 打开设置弹窗，并可选切换到指定左侧导航分区
   *
   * @param section 目标分区标识，未传入时沿用上次停留分区
   */
  const openSettings = (section?: SettingsSectionId): void => {
    if (section) {
      activeSection.value = section;
    }
    isOpen.value = true;
  };

  /**
   * 关闭设置弹窗
   */
  const closeSettings = (): void => {
    isOpen.value = false;
  };

  /**
   * 切换当前展示的设置分区
   *
   * @param section 目标分区标识
   */
  const setActiveSection = (section: SettingsSectionId): void => {
    activeSection.value = section;
  };

  return {
    isOpen,
    activeSection,
    openSettings,
    closeSettings,
    setActiveSection,
  };
});
