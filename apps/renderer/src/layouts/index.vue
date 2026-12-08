<template>
  <div class="app-layout">
    <layout-header />
    <div class="app-layout__main">
      <layout-side class="app-layout__sidebar" />
      <div class="app-layout__content">
        <router-view />
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import LayoutHeader from '@/components/layouts/layout-header/index.vue';
import LayoutSide from '@/components/layouts/layout-side/index.vue';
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
    flex: 0 0 212px;
    min-height: 0;
  }

  &__content {
    flex: 1;
    min-width: 0;
    min-height: 0;
    padding: 0 12px 12px 0;
  }
}
</style>
