<template>
  <main class="dashboard-page" aria-label="工作台">
    <div class="dashboard-page__grid">
      <div v-for="slot in TOP_CARD_COUNT" :key="`top-${slot}`" class="dashboard-page__card" />
      <div
        v-for="slot in BOTTOM_CARD_COUNT"
        :key="`bottom-${slot}`"
        class="dashboard-page__card dashboard-page__card--wide"
      />
    </div>
  </main>
</template>

<script setup lang="ts">
const TOP_CARD_COUNT = 4;
const BOTTOM_CARD_COUNT = 2;
</script>

<style lang="scss" src="./index.scss" scoped />
