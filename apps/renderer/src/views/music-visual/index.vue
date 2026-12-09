<template>
  <main class="workspace-page music-visual-page" aria-label="音乐视效">
    <studio-view v-if="isInStudio" />
    <start-view v-else />
  </main>
</template>

<script setup lang="ts">
import { onMounted } from 'vue';
import { storeToRefs } from 'pinia';

import { useMusicVisualStore } from '@/stores';

import StartView from './components/start-view/index.vue';
import StudioView from './components/studio-view/index.vue';

const musicVisualStore = useMusicVisualStore();
const { isInStudio } = storeToRefs(musicVisualStore);
const { loadWorkspace } = musicVisualStore;

onMounted(() => {
  void loadWorkspace(true).catch(() => undefined);
});
</script>

<style lang="scss" scoped>
.music-visual-page {
  display: flex;
  flex-direction: column;
  overflow: hidden;
}
</style>
