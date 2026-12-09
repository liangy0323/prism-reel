<template>
  <div v-if="preset !== 'none'" class="safe-area-overlay" :class="`safe-area-overlay--${preset}`" aria-hidden="true">
    <div class="safe-area-overlay__top">
      <span class="safe-area-overlay__badge">{{ presetMeta.label }} · 导出自动隐藏</span>
    </div>

    <div v-if="presetMeta.hasRightRail" class="safe-area-overlay__right">
      <span class="safe-area-overlay__dot safe-area-overlay__dot--avatar" />
      <span class="safe-area-overlay__dot" />
      <span class="safe-area-overlay__dot" />
      <span class="safe-area-overlay__dot" />
    </div>

    <div class="safe-area-overlay__bottom">
      <span class="safe-area-overlay__hint">{{ presetMeta.bottomHint }}</span>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import type { MusicVisualSafeAreaPreset } from '@prism-reel/shared';

interface SafeAreaPresetMeta {
  /**
   * 顶部提示徽章文案
   */
  label: string;

  /**
   * 底部避让区域说明
   */
  bottomHint: string;

  /**
   * 是否存在右侧点赞/头像交互遮挡栏
   */
  hasRightRail: boolean;
}

const props = defineProps<{
  /**
   * 当前激活的平台安全区预设
   */
  preset: MusicVisualSafeAreaPreset;
}>();

const PRESET_META_MAP: Record<Exclude<MusicVisualSafeAreaPreset, 'none'>, SafeAreaPresetMeta> = {
  douyin: {
    label: '抖音信息流安全区',
    bottomHint: '底部文案 / 音乐条避让区',
    hasRightRail: true,
  },
  bilibili: {
    label: 'B 站播放页安全区',
    bottomHint: '底部进度条 / 控制栏避让区',
    hasRightRail: false,
  },
  xiaohongshu: {
    label: '小红书卡片安全区',
    bottomHint: '底部正文 / 互动栏避让区',
    hasRightRail: true,
  },
};

const presetMeta = computed<SafeAreaPresetMeta>(() => {
  if (props.preset === 'none') {
    return PRESET_META_MAP.douyin;
  }
  return PRESET_META_MAP[props.preset];
});
</script>

<style lang="scss" src="./safe-area-overlay.scss" scoped></style>
