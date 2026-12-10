<template>
  <main class="workspace-page glass-card music-visual-page" aria-label="音乐视效">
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
.music-visual-page {
  --glass-card-backdrop: none;

  display: flex;
  flex-direction: column;
  overflow: hidden;

  /*
   * 制作页内含 60fps WebGL 舞台，去掉噪点混合层，避免整个卡片每帧重新合成。
   */
  &::after {
    display: none;
  }
}
</style>
