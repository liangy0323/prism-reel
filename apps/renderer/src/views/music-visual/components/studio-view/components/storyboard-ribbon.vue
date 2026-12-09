<template>
  <div class="storyboard-ribbon" role="region" aria-label="整曲情绪分镜时间轴">
    <button
      type="button"
      class="storyboard-ribbon__badge"
      title="打开「AI 增强」整曲分镜编排控制台"
      @click="emit('openControl')"
    >
      <lucide-icon icon="Clapperboard" :size="12" aria-hidden="true" />
      <span>分镜</span>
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
        @click="emit('seek', item.section)"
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
import { MUSIC_SECTION_KIND_META, MUSIC_VISUAL_INSPIRATIONS } from '@prism-reel/shared';
import type { MusicStoryboardSection } from '@prism-reel/shared';

import LucideIcon from '@/components/base/lucide-icon/index.vue';

import { formatTimecode } from '../../../utils/format-helpers';

const SHADER_TITLE_MAP = new Map<string, string>(
  MUSIC_VISUAL_INSPIRATIONS.map((item) => [item.scene.shaderId, item.title])
);

const props = defineProps<{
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
}>();

const emit = defineEmits<{
  seek: [section: MusicStoryboardSection];
  openControl: [];
}>();

const renderedSegments = computed(() =>
  props.sections.map((section) => {
    const meta = MUSIC_SECTION_KIND_META[section.kind];
    const shaderName = section.scenePatch.shaderId
      ? (SHADER_TITLE_MAP.get(section.scenePatch.shaderId) ?? '延续场景')
      : '延续场景';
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
  const meta = MUSIC_SECTION_KIND_META[current.kind];
  const shaderName = current.scenePatch.shaderId ? SHADER_TITLE_MAP.get(current.scenePatch.shaderId) : '';
  return shaderName ? `${meta.shortLabel} · ${shaderName}` : meta.shortLabel;
});
</script>

<style lang="scss" src="./storyboard-ribbon.scss" scoped></style>
