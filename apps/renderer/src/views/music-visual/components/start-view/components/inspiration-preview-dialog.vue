<template>
  <base-dialog
    v-model="visible"
    :title="activeInspiration?.title || '场景灵感预览'"
    :width="820"
    align-center
    :body-padding="false"
  >
    <template #header="{ titleId }">
      <div v-if="activeInspiration" class="inspiration-preview__header">
        <div class="inspiration-preview__title-row">
          <h3 :id="titleId" class="inspiration-preview__title">{{ activeInspiration.title }}</h3>
          <span class="inspiration-preview__tag">
            <span
              class="inspiration-preview__tag-dot"
              :style="{ backgroundColor: activeInspiration.scene.palette.accent }"
              aria-hidden="true"
            />
            <span>{{ activeInspiration.tag }}</span>
          </span>
          <span class="inspiration-preview__counter">{{ activeIndex + 1 }} / {{ props.inspirations.length }}</span>
        </div>
        <p class="inspiration-preview__subtitle">{{ activeInspiration.subtitle }}</p>
      </div>
    </template>

    <div v-if="activeInspiration" class="inspiration-preview__body">
      <div class="inspiration-preview__stage-well">
        <button
          v-if="props.inspirations.length > 1"
          type="button"
          class="inspiration-preview__nav-btn inspiration-preview__nav-btn--prev"
          title="上一个灵感（←）"
          aria-label="上一个灵感"
          @click="handleStep(-1)"
        >
          <lucide-icon icon="ChevronLeft" :size="18" aria-hidden="true" />
        </button>

        <div
          class="inspiration-preview__frame"
          :class="stageFrameClass"
          :style="!isWebGLReady ? buildAmbientPreviewStyle(activeInspiration.scene.palette) : undefined"
        >
          <canvas ref="canvasRef" class="inspiration-preview__canvas" aria-label="场景背景实时预览" />
        </div>

        <button
          v-if="props.inspirations.length > 1"
          type="button"
          class="inspiration-preview__nav-btn inspiration-preview__nav-btn--next"
          title="下一个灵感（→）"
          aria-label="下一个灵感"
          @click="handleStep(1)"
        >
          <lucide-icon icon="ChevronRight" :size="18" aria-hidden="true" />
        </button>
      </div>
    </div>

    <template #footer>
      <div v-if="activeInspiration" class="inspiration-preview__footer">
        <div class="inspiration-preview__footer-left">
          <base-segmented
            v-model="previewAspectRatio"
            class="inspiration-preview__ratio-switch"
            label="预览画幅切换"
            :options="aspectRatioOptions"
          />
          <span class="inspiration-preview__spec">{{ specLabel }}</span>
        </div>

        <div class="inspiration-preview__footer-right">
          <span v-if="props.inspirations.length > 1" class="inspiration-preview__shortcut-hint">← / → 切换灵感</span>
          <base-button variant="primary" class="inspiration-preview__create-btn" @click="handleStartCreating">
            <span>立即去创作</span>
            <lucide-icon icon="ArrowRight" :size="14" aria-hidden="true" />
          </base-button>
        </div>
      </div>
    </template>
  </base-dialog>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, useTemplateRef, watch } from 'vue';
import type { AspectRatio, MusicVisualInspiration, MusicVisualScene } from '@prism-reel/shared';

import BaseButton from '@/components/base/base-button/index.vue';
import BaseDialog from '@/components/base/base-dialog/index.vue';
import BaseSegmented from '@/components/base/base-segmented/index.vue';
import LucideIcon from '@/components/base/lucide-icon/index.vue';
import {
  DEFAULT_PREVIEW_DURATION_SEC,
  resolveExportDimensions,
  resolveStageResolution,
  sampleSyntheticAudioFrame,
  WebGLShaderRenderer,
} from '@/engine';
import type { SegmentedOption } from '@/types';

import { buildAmbientPreviewStyle } from '../../../utils/format-helpers';

interface Props {
  /**
   * 全部内置场景灵感列表，用于弹框内左右快速切换预览
   */
  inspirations: readonly MusicVisualInspiration[];

  /**
   * 弹框打开时的初始画幅比例
   */
  initialAspectRatio?: AspectRatio;
}

const props = withDefaults(defineProps<Props>(), {
  initialAspectRatio: '16:9',
});

const visible = defineModel<boolean>({ default: false });
const activeIndex = defineModel<number>('activeIndex', { default: 0 });

const emit = defineEmits<{
  create: [payload: { inspiration: MusicVisualInspiration; aspectRatio: AspectRatio }];
}>();

const aspectRatioOptions: readonly SegmentedOption<AspectRatio>[] = [
  { value: '16:9', label: '16:9' },
  { value: '9:16', label: '9:16' },
  { value: '1:1', label: '1:1' },
];

const canvasRef = useTemplateRef<HTMLCanvasElement>('canvasRef');
const previewAspectRatio = ref<AspectRatio>(props.initialAspectRatio);
const isWebGLReady = ref(false);

const activeInspiration = computed<MusicVisualInspiration | null>(() => {
  if (props.inspirations.length === 0) {
    return null;
  }
  const safeIdx =
    ((activeIndex.value % props.inspirations.length) + props.inspirations.length) % props.inspirations.length;
  return props.inspirations[safeIdx] ?? null;
});

const stageFrameClass = computed<string>(() => {
  if (previewAspectRatio.value === '9:16') {
    return 'inspiration-preview__frame--portrait';
  }
  if (previewAspectRatio.value === '1:1') {
    return 'inspiration-preview__frame--square';
  }
  return 'inspiration-preview__frame--landscape';
});

const specLabel = computed<string>(() => {
  const dims = resolveExportDimensions(previewAspectRatio.value, '1080p');
  return `${dims.width}×${dims.height} · 60fps`;
});

// 60fps 渲染循环状态严格隔离在普通变量中，不进入 Vue 响应式。
let renderer: WebGLShaderRenderer | null = null;
let rafId = 0;
let startTimestampMs = 0;
let liveSceneSnapshot: MusicVisualScene | null = null;

/**
 * 同步当前预览灵感与画幅到纯 JS 场景快照，供 rAF 循环无开销读取
 */
const syncLiveSceneSnapshot = (): void => {
  const item = activeInspiration.value;
  if (!item) {
    liveSceneSnapshot = null;
    return;
  }
  liveSceneSnapshot = {
    ...item.scene,
    palette: { ...item.scene.palette },
    aspectRatio: previewAspectRatio.value,
  };
};

/**
 * 停止 rAF 循环并彻底释放 WebGL2 上下文，防止反复预览造成 GPU 上下文泄漏
 */
const stopPreviewEngine = (): void => {
  if (rafId !== 0) {
    cancelAnimationFrame(rafId);
    rafId = 0;
  }
  if (renderer) {
    renderer.dispose();
    renderer = null;
  }
  isWebGLReady.value = false;
};

/**
 * 在当前绑定的画布上启动 60fps 纯背景实时 WebGL2 渲染循环
 */
const startPreviewEngine = (): void => {
  stopPreviewEngine();
  const canvas = canvasRef.value;
  if (!canvas) {
    return;
  }

  syncLiveSceneSnapshot();
  const nextRenderer = new WebGLShaderRenderer(canvas, false);
  if (!nextRenderer.isSupported) {
    nextRenderer.dispose();
    isWebGLReady.value = false;
    return;
  }

  renderer = nextRenderer;
  isWebGLReady.value = true;
  startTimestampMs = performance.now();

  const tick = (nowMs: number): void => {
    if (!renderer || !liveSceneSnapshot) {
      return;
    }

    const elapsedSec = Math.max(0, (nowMs - startTimestampMs) / 1000) + 4;
    const audioFrame = sampleSyntheticAudioFrame(elapsedSec, {
      durationSec: DEFAULT_PREVIEW_DURATION_SEC,
      enable8D: true,
      animated: true,
    });
    const size = resolveStageResolution(liveSceneSnapshot.aspectRatio, Math.min(window.devicePixelRatio || 1, 1.5));
    renderer.renderFrame(liveSceneSnapshot, elapsedSec, audioFrame, size.bgWidth, size.bgHeight);
    rafId = requestAnimationFrame(tick);
  };

  rafId = requestAnimationFrame(tick);
};

/**
 * 在 8 套场景灵感间循环切换上一套／下一套（复用同一 WebGL 上下文零闪烁）
 */
const handleStep = (delta: -1 | 1): void => {
  const count = props.inspirations.length;
  if (count <= 1) {
    return;
  }
  activeIndex.value = (activeIndex.value + delta + count) % count;
};

/**
 * 弹框打开期间响应键盘左右方向键快速切换灵感
 */
const handleKeydown = (event: KeyboardEvent): void => {
  if (!visible.value) {
    return;
  }
  if (event.key === 'ArrowLeft') {
    event.preventDefault();
    handleStep(-1);
  } else if (event.key === 'ArrowRight') {
    event.preventDefault();
    handleStep(1);
  }
};

/**
 * 确认以当前预览的灵感与画幅进入制作页
 */
const handleStartCreating = (): void => {
  const item = activeInspiration.value;
  if (!item) {
    return;
  }
  const chosenRatio = previewAspectRatio.value;
  visible.value = false;
  emit('create', { inspiration: item, aspectRatio: chosenRatio });
};

watch(
  visible,
  async (nextVisible) => {
    if (nextVisible) {
      previewAspectRatio.value = props.initialAspectRatio;
      window.addEventListener('keydown', handleKeydown);
      await nextTick();
      if (visible.value) {
        startPreviewEngine();
      }
    } else {
      window.removeEventListener('keydown', handleKeydown);
      stopPreviewEngine();
    }
  },
  { flush: 'post' }
);

watch([activeIndex, previewAspectRatio], () => {
  syncLiveSceneSnapshot();
});

onBeforeUnmount(() => {
  window.removeEventListener('keydown', handleKeydown);
  stopPreviewEngine();
});
</script>

<style lang="scss" src="./inspiration-preview-dialog.scss" scoped></style>
