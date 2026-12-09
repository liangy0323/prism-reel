<template>
  <div class="storyboard-ribbon" role="region" aria-label="整曲情绪分镜时间轴">
    <button
      type="button"
      class="storyboard-ribbon__badge"
      title="打开「AI 增强」整曲分镜编排控制台"
      @click="emits('openControl')"
    >
      <lucide-icon icon="Clapperboard" :size="12" aria-hidden="true" />
      <span>当前分镜</span>
    </button>

    <div class="storyboard-ribbon__track">
      <button
        v-for="item in renderedSegments"
        :key="item.section.id"
        type="button"
        class="storyboard-ribbon__seg"
        :class="{ 'storyboard-ribbon__seg--active': item.section.id === activeSectionId }"
        :style="{ flexGrow: item.weight, '--seg-color': item.color }"
        :title="item.tooltip"
        @click="emits('seek', item.section)"
      >
        <span class="storyboard-ribbon__dot" aria-hidden="true" />
        <span class="storyboard-ribbon__label">{{ item.shortLabel }}</span>
      </button>

      <span class="storyboard-ribbon__playhead" :style="{ left: `${playheadPercent}%` }" aria-hidden="true" />
    </div>

    <span v-if="activeSegmentSummary" class="storyboard-ribbon__summary">
      {{ activeSegmentSummary }}
    </span>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { MUSIC_SECTION_KIND_META } from '@prism-reel/shared';
import type { MusicStoryboardSection } from '@prism-reel/shared';

import LucideIcon from '@/components/base/lucide-icon/index.vue';

import { formatTimecode, getShaderDisplayName } from '../../../utils/format-helpers';

/**
 * 底部极简分镜条输入参数
 */
interface Props {
  /**
   * 整曲情绪分镜段落列表
   */
  sections: readonly MusicStoryboardSection[];

  /**
   * 当前裁剪起点（秒）
   */
  trimStartSec: number;

  /**
   * 当前裁剪终点（秒）
   */
  trimEndSec: number;

  /**
   * 当前节流同步后的预览播放时间点（秒）
   */
  currentTimeSec: number;

  /**
   * 当前命中分镜段落 ID
   */
  activeSectionId: string | null;
}

/**
 * 底部极简分镜条事件声明
 */
interface Emits {
  seek: [section: MusicStoryboardSection];
  openControl: [];
}

const props = defineProps<Props>();
const emits = defineEmits<Emits>();

const renderedSegments = computed(() =>
  props.sections.map((section) => {
    const meta = MUSIC_SECTION_KIND_META[section.kind];
    const shaderName = section.scenePatch.shaderId ? getShaderDisplayName(section.scenePatch.shaderId) : '延续项目基准';
    const weight = Math.max(0.5, section.endSec - section.startSec);
    return {
      section,
      weight,
      color: meta.color,
      shortLabel: meta.shortLabel,
      tooltip: `${section.label} (${formatTimecode(section.startSec)}–${formatTimecode(section.endSec)}) · ${shaderName}`,
    };
  })
);

const playheadPercent = computed<number>(() => {
  const span = Math.max(0.5, props.trimEndSec - props.trimStartSec);
  const ratio = (props.currentTimeSec - props.trimStartSec) / span;
  return Math.round(Math.min(100, Math.max(0, ratio * 100)) * 10) / 10;
});

const activeSegmentSummary = computed<string>(() => {
  const current = props.sections.find((sec) => sec.id === props.activeSectionId) ?? props.sections[0];
  if (!current) {
    return '';
  }
  const shaderName = current.scenePatch.shaderId ? getShaderDisplayName(current.scenePatch.shaderId) : '延续项目基准';
  return `${current.label} · ${shaderName}`;
});
</script>

<style lang="scss" src="./storyboard-ribbon.scss" scoped></style>
