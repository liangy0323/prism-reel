<template>
  <div class="app-layout" :class="{ 'app-layout--immersive': isImmersiveStudio }">
    <layout-header />
    <div class="app-layout__main">
      <layout-side v-if="!isImmersiveStudio" class="app-layout__sidebar" />
      <div class="app-layout__content">
        <router-view />
      </div>
    </div>
    <settings-dialog />
  </div>
</template>

<script setup lang="ts">
import { computed, watch } from 'vue';
import { storeToRefs } from 'pinia';
import { useRoute } from 'vue-router';

import SettingsDialog from '@/components/business/settings-dialog/index.vue';
import LayoutHeader from '@/components/layouts/layout-header/index.vue';
import LayoutSide from '@/components/layouts/layout-side/index.vue';
import { useMusicVisualStore } from '@/stores';

const route = useRoute();
const musicVisualStore = useMusicVisualStore();
const { isInStudio } = storeToRefs(musicVisualStore);
const { exitStudio } = musicVisualStore;

const isImmersiveStudio = computed<boolean>(() => route.name === 'music-visual' && isInStudio.value);

watch(
  () => route.name,
  (nextName) => {
    if (nextName !== 'music-visual' && isInStudio.value) {
      exitStudio();
    }
  }
);
</script>

<style lang="scss" scoped>
.app-layout {
  position: relative;
  width: 100%;
  height: 100%;
  display: flex;
  flex-direction: column;

  &__main {
    display: flex;
    flex: 1;
    min-height: 0;
  }

  &__sidebar {
    display: flex;
    flex: 0 0 212px;
    flex-direction: column;
    min-height: 0;
  }

  &__content {
    flex: 1;
    min-width: 0;
    min-height: 0;
    padding: 0 12px 12px 0;
  }

  &--immersive &__content {
    padding: 0 12px 12px;
  }
}
</style>
