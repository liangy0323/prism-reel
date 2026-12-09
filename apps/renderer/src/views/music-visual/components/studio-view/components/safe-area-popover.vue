<template>
  <div class="safe-area-popover" role="dialog" aria-label="平台安全区参考线">
    <div class="safe-area-popover__head">
      <div class="safe-area-popover__title-group">
        <span class="safe-area-popover__title">平台安全区参考线</span>
        <span class="safe-area-popover__sub">仅用于预览校对排版，导出 MP4 时自动隐藏</span>
      </div>
      <button type="button" class="safe-area-popover__close" aria-label="关闭安全区面板" @click="emit('close')">
        <lucide-icon icon="X" :size="14" aria-hidden="true" />
      </button>
    </div>

    <div class="safe-area-popover__grid">
      <button
        v-for="option in safeAreaOptions"
        :key="option.value"
        type="button"
        class="safe-area-popover__option"
        :class="{ 'safe-area-popover__option--active': preset === option.value }"
        @click="emit('select', option.value)"
      >
        <span class="safe-area-popover__option-title">{{ option.label }}</span>
        <span class="safe-area-popover__option-desc">{{ option.description }}</span>
      </button>
    </div>
  </div>
</template>

<script setup lang="ts">
import type { MusicVisualSafeAreaPreset } from '@prism-reel/shared';

import LucideIcon from '@/components/base/lucide-icon/index.vue';

interface SafeAreaOption {
  value: MusicVisualSafeAreaPreset;
  label: string;
  description: string;
}

defineProps<{
  /**
   * 当前生效的安全区预设
   */
  preset: MusicVisualSafeAreaPreset;
}>();

const emit = defineEmits<{
  /**
   * 选中新的安全区预设
   */
  select: [preset: MusicVisualSafeAreaPreset];

  /**
   * 关闭弹层
   */
  close: [];
}>();

const safeAreaOptions: readonly SafeAreaOption[] = [
  {
    value: 'none',
    label: '关闭参考线',
    description: '纯净全画幅预览',
  },
  {
    value: 'douyin',
    label: '抖音信息流',
    description: '避让右侧互动栏与底部文案',
  },
  {
    value: 'bilibili',
    label: 'B 站播放页',
    description: '避让顶部弹幕带与底栏控制条',
  },
  {
    value: 'xiaohongshu',
    label: '小红书视频',
    description: '避让顶栏、右列与底部标签区',
  },
] as const;
</script>

<style lang="scss" src="./safe-area-popover.scss" scoped></style>
