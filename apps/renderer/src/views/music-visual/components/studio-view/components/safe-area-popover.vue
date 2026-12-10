<template>
  <div class="safe-area-popover">
    <base-segmented
      label="平台安全区预设"
      layout="tiles"
      size="md"
      :options="safeAreaOptions"
      :model-value="preset"
      @update:model-value="emit('select', $event)"
    />
  </div>
</template>

<script setup lang="ts">
import type { MusicVisualSafeAreaPreset } from '@prism-reel/shared';

import BaseSegmented from '@/components/base/base-segmented/index.vue';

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
