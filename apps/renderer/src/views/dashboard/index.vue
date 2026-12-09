<template>
  <main class="dashboard-page" aria-label="工作台">
    <base-scrollbar>
      <div class="dashboard-page__shell">
        <hero-banner @enter-music-visual="handleEnterMusicVisual" />

        <studios-strip @enter-music-visual="handleEnterMusicVisual" />

        <device-status-card
          :is-desktop="isDesktop"
          :runtime-info="runtimeInfo"
          :webgl-device="webglDevice"
          :capabilities="exportCapabilities"
          :export-dir="exportDirInfo"
          :default-model="defaultModel"
          :app-version="appVersion"
          :has-unread-update="hasUnreadUpdate"
          @open-settings="handleOpenSettings"
          @open-export-dir="handleOpenExportDir"
        />
      </div>
    </base-scrollbar>
  </main>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { storeToRefs } from 'pinia';
import { useRouter } from 'vue-router';
import type { ExportCapabilities, ExportDirectoryInfo } from '@prism-reel/shared';

import BaseScrollbar from '@/components/base/base-scrollbar/index.vue';
import { probeWebGLDeviceInfo } from '@/engine';
import type { WebGLDeviceInfo } from '@/engine';
import { useModelStore, useSettingsStore, useUpdateStore } from '@/stores';
import type { SettingsSectionId } from '@/types';

import DeviceStatusCard from './components/device-status-card.vue';
import HeroBanner from './components/hero-banner.vue';
import StudiosStrip from './components/studios-strip.vue';

const router = useRouter();

const modelStore = useModelStore();
const { defaultModel } = storeToRefs(modelStore);
const { loadModels } = modelStore;

const settingsStore = useSettingsStore();
const { openSettings } = settingsStore;

const updateStore = useUpdateStore();
const { isDesktop, runtimeInfo, snapshot: updateSnapshot, hasUnreadUpdate } = storeToRefs(updateStore);

const exportCapabilities = ref<ExportCapabilities | null>(null);
const exportDirInfo = ref<ExportDirectoryInfo | null>(null);
const webglDevice = ref<WebGLDeviceInfo>({
  webgl2Supported: false,
  gpuRenderer: '检测中…',
  maxTextureSize: 0,
});

const appVersion = computed(() => updateSnapshot.value?.currentVersion || runtimeInfo.value?.version || '0.1.1');

/**
 * 进入音乐视效工作台
 */
const handleEnterMusicVisual = (): void => {
  void router.push('/music-visual');
};

/**
 * 打开设置弹窗并定位至指定分区
 */
const handleOpenSettings = (section: SettingsSectionId): void => {
  openSettings(section);
};

/**
 * 打开系统文件管理器定位默认导出目录
 */
const handleOpenExportDir = async (): Promise<void> => {
  const api = window.electronAPI?.export;
  if (!api?.openDirectory) return;
  await api.openDirectory().catch(() => false);
};

/**
 * 异步探测本机图形设备、硬件编码器、导出目录与模型就绪态
 */
const hydrateDeviceOverview = async (): Promise<void> => {
  webglDevice.value = probeWebGLDeviceInfo();

  const tasks: Promise<unknown>[] = [loadModels().catch(() => undefined)];
  const exportApi = window.electronAPI?.export;

  if (exportApi) {
    tasks.push(
      exportApi
        .getCapabilities()
        .then((caps) => {
          exportCapabilities.value = caps;
        })
        .catch(() => undefined),
      exportApi
        .getDirectory()
        .then((info) => {
          exportDirInfo.value = info;
        })
        .catch(() => undefined)
    );
  }

  await Promise.allSettled(tasks);
};

onMounted(() => {
  void hydrateDeviceOverview();
});
</script>

<style lang="scss" src="./index.scss" scoped />
