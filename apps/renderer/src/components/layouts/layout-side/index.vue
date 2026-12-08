<template>
  <aside class="layout-side" aria-label="工作台导航">
    <nav class="layout-side__nav">
      <router-link to="/dashboard" class="layout-side__item" active-class="layout-side__item--active">
        <lucide-icon icon="LayoutDashboard" :size="16" aria-hidden="true" />
        <span class="layout-side__label">工作台</span>
      </router-link>
    </nav>

    <div class="layout-side__footer">
      <div class="layout-side__spec">
        <lucide-icon icon="Film" :size="14" aria-hidden="true" />
        <span>本地渲染 · 零水印</span>
      </div>
      <span class="layout-side__meta">WebGL2 · 60fps MP4</span>
    </div>
  </aside>
</template>

<script setup lang="ts">
/**
 * 导入组件
 */
import LucideIcon from '@/components/base/lucide-icon/index.vue';
</script>

<style lang="scss" src="./index.scss" scoped />
