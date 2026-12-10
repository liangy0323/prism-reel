<template>
  <div class="app-layout" :class="{ 'app-layout--immersive': isImmersive }">
    <layout-header />
    <div ref="mainRef" class="app-layout__main">
      <layout-side v-if="!isImmersive" class="app-layout__sidebar" />
      <div class="app-layout__content">
        <router-view />
      </div>
    </div>

    <aside v-if="!isImmersive && shouldShowBanner" class="app-layout__update-banner" role="status" aria-live="polite">
      <base-icon icon="Sparkles" :size="16" class="app-layout__update-icon" aria-hidden="true" />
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
          <base-icon icon="X" :size="14" aria-hidden="true" />
        </button>
      </div>
    </aside>

    <settings-dialog />
  </div>
</template>

<script setup lang="ts">
import SettingsDialog from '@/components/business/settings-dialog/index.vue';
import LayoutHeader from '@/components/layouts/layout-header/index.vue';
import LayoutSide from '@/components/layouts/layout-side/index.vue';
import { useGlassSpotlight } from '@/composables/use-glass-spotlight';
import { useLayoutStore, useSettingsStore, useUpdateStore } from '@/stores';

const route = useRoute();
const layoutStore = useLayoutStore();
const { isImmersive } = storeToRefs(layoutStore);
const { exitImmersive } = layoutStore;

const settingsStore = useSettingsStore();
const { openSettings } = settingsStore;

const updateStore = useUpdateStore();
const { snapshot, shouldShowBanner } = storeToRefs(updateStore);
const { initUpdateBridge, disposeUpdateBridge, dismissBanner } = updateStore;

const mainRef = useTemplateRef<HTMLDivElement>('mainRef');
const isGlassSpotlightEnabled = computed<boolean>(() => !isImmersive.value);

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

watch(() => route.name, exitImmersive, { flush: 'sync' });

onMounted(() => {
  void initUpdateBridge();
});

onBeforeUnmount(() => {
  disposeUpdateBridge();
});
</script>

<style lang="scss" src="./index.scss" scoped></style>
