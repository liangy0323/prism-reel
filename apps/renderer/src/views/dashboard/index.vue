<template>
  <main class="workspace-page workspace-page--dashboard dashboard-page">
    <dashboard-background>
      <section class="dashboard-page__home" aria-labelledby="dashboard-title">
        <div class="dashboard-page__intro">
          <h1 id="dashboard-title" class="dashboard-page__title">
            让声音<br />
            <span class="dashboard-page__accent">有画面</span>
          </h1>
          <p class="dashboard-page__description">把音乐、歌词和节奏做成动效短片。</p>

          <fieldset class="dashboard-page__formats">
            <legend class="dashboard-page__format-title">选择画幅</legend>
            <div class="dashboard-page__format-options">
              <label v-for="(format, ratio) in frameFormats" :key="ratio" class="dashboard-page__format">
                <input
                  v-model="aspectRatio"
                  type="radio"
                  name="dashboard-aspect-ratio"
                  :value="ratio"
                  class="dashboard-page__format-input"
                />
                <span class="dashboard-page__format-body">
                  <span>{{ format.label }}</span>
                  <span class="dashboard-page__ratio">{{ ratio }}</span>
                </span>
              </label>
            </div>
          </fieldset>
        </div>

        <figure class="dashboard-page__preview">
          <div class="dashboard-page__preview-stage" aria-hidden="true">
            <div class="dashboard-page__frame" :style="{ '--dashboard-frame-ratio': frameRatio }">
              <span class="dashboard-page__guides" />
            </div>
          </div>
          <figcaption class="dashboard-page__preview-caption">
            <span>画幅预览</span>
            <span aria-live="polite">{{ currentFormat.width }} × {{ currentFormat.height }}</span>
          </figcaption>
        </figure>
      </section>
    </dashboard-background>
  </main>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { DEFAULT_SCENE_SPEC } from '@prism-reel/shared';

import DashboardBackground from './components/dashboard-background/index.vue';

import type { AspectRatio } from '@prism-reel/shared';

/**
 * 首页画幅预览使用工作台支持的三种比例。尺寸用于构图参考，选择只影响首页取景框。
 */
const frameFormats = {
  '16:9': { label: '横屏', width: 1920, height: 1080 },
  '9:16': { label: '竖屏', width: 1080, height: 1920 },
  '1:1': { label: '方形', width: 1080, height: 1080 },
} satisfies Record<AspectRatio, { label: string; width: number; height: number }>;

const aspectRatio = ref<AspectRatio>(DEFAULT_SCENE_SPEC.aspectRatio);
const currentFormat = computed(() => frameFormats[aspectRatio.value]);
const frameRatio = computed(() => currentFormat.value.width / currentFormat.value.height);
</script>

<style lang="scss" src="./index.scss" scoped />
