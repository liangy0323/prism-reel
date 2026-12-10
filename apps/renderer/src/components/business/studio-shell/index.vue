<template>
  <div class="studio-shell">
    <header class="studio-shell__topbar glass-card">
      <slot name="topbar" />
    </header>
    <div class="studio-shell__workspace" :class="{ 'studio-shell__workspace--collapsed': props.directorCollapsed }">
      <slot name="director" panel-class="glass-card studio-shell__director" />
      <slot name="stage" panel-class="glass-card studio-shell__stage" />
    </div>
    <slot name="layers" />
  </div>
</template>

<script setup lang="ts">
interface Props {
  /**
   * 左侧导演栏折叠时归零主工作区的栏间距。
   */
  directorCollapsed?: boolean;
}

const props = withDefaults(defineProps<Props>(), { directorCollapsed: false });
</script>

<style lang="scss" src="./index.scss" scoped />
