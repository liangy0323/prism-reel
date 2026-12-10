<template>
  <div class="app-layout" :class="{ 'app-layout--immersive': isImmersiveStudio }">
    <layout-header />
    <div ref="mainRef" class="app-layout__main">
      <layout-side v-if="!isImmersiveStudio" class="app-layout__sidebar" />
      <div class="app-layout__content">
        <router-view />
      </div>
    </div>

    <aside
      v-if="!isImmersiveStudio && shouldShowBanner"
      class="app-layout__update-banner"
      role="status"
      aria-live="polite"
    >
      <lucide-icon icon="Sparkles" :size="16" class="app-layout__update-icon" aria-hidden="true" />
      <span class="app-layout__update-text">{{ updateBannerText }}</span>
      <div class="app-layout__update-actions">
        <button type="button" class="app-layout__update-btn app-layout__update-btn--primary" @click="handleOpenAbout">
          查看更新
        </button>
        <button
          type="button"
          class="app-layout__update-btn app-layout__update-btn--ghost"
          title="稍后提醒"
          aria-label="稍后提醒"
          @click="dismissBanner"
        >
          <lucide-icon icon="X" :size="14" aria-hidden="true" />
        </button>
      </div>
    </aside>

    <settings-dialog />
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, useTemplateRef, watch } from 'vue';
import { storeToRefs } from 'pinia';
import { useRoute } from 'vue-router';

import LucideIcon from '@/components/base/lucide-icon/index.vue';
import SettingsDialog from '@/components/business/settings-dialog/index.vue';
import LayoutHeader from '@/components/layouts/layout-header/index.vue';
import LayoutSide from '@/components/layouts/layout-side/index.vue';
import { useGlassSpotlight } from '@/composables/use-glass-spotlight';
import { useMusicVisualStore, useSettingsStore, useUpdateStore } from '@/stores';

const route = useRoute();
const musicVisualStore = useMusicVisualStore();
const { isInStudio } = storeToRefs(musicVisualStore);
const { exitStudio } = musicVisualStore;

const settingsStore = useSettingsStore();
const { openSettings } = settingsStore;

const updateStore = useUpdateStore();
const { snapshot, shouldShowBanner } = storeToRefs(updateStore);
const { initUpdateBridge, disposeUpdateBridge, dismissBanner } = updateStore;

const mainRef = useTemplateRef<HTMLDivElement>('mainRef');
const isImmersiveStudio = computed<boolean>(() => route.name === 'music-visual' && isInStudio.value);
const isGlassSpotlightEnabled = computed<boolean>(() => !isImmersiveStudio.value);

useGlassSpotlight(mainRef, isGlassSpotlightEnabled);

const updateBannerText = computed<string>(() => {
  const current = snapshot.value;
  if (!current) return '';
  if (current.status === 'ready') {
    return current.release?.version
      ? `新版本 v${current.release.version} 已校验就绪，可随时安装。`
      : '本地更新安装包已校验就绪，可随时安装。';
  }
  if (current.release?.version) {
    return `发现新版本 PrismReel v${current.release.version}。`;
  }
  return '发现可用的新版本更新。';
});

/**
 * 打开设置弹窗并直接定位至「关于与更新」分区
 */
const handleOpenAbout = (): void => {
  dismissBanner();
  openSettings('about');
};

watch(
  () => route.name,
  (nextName) => {
    if (nextName !== 'music-visual' && isInStudio.value) {
      exitStudio();
    }
  }
);

onMounted(() => {
  void initUpdateBridge();
});

onBeforeUnmount(() => {
  disposeUpdateBridge();
});
</script>

<style lang="scss" src="./index.scss" scoped></style>
