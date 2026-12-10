<template>
  <main class="workspace-page music-visual-page" aria-label="音乐视效">
    <studio-view v-if="isInStudio" />
    <start-view v-else />
  </main>
</template>

<script setup lang="ts">
import { defineAsyncComponent, onMounted } from 'vue';
import { storeToRefs } from 'pinia';

import { useMusicVisualStore } from '@/stores';

import StartView from './components/start-view/index.vue';

const StudioView = defineAsyncComponent(() => import('./components/studio-view/index.vue'));

const musicVisualStore = useMusicVisualStore();
const { isInStudio } = storeToRefs(musicVisualStore);
const { loadWorkspace } = musicVisualStore;

onMounted(() => {
  void loadWorkspace(true).catch(() => undefined);
});
</script>

<style lang="scss" scoped>
/*
 * 起始页与制作页均由内部模块各自组织独立玻璃卡片，外层容器放开裁剪避免外投影被切边。
 */
.music-visual-page {
  display: flex;
  flex-direction: column;
  overflow: visible;
}
</style>
