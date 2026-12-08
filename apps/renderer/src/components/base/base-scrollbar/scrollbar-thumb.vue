<template>
  <transition name="base-scrollbar-fade">
    <div
      v-show="shouldShowBar"
      ref="trackRef"
      class="base-scrollbar__bar"
      :class="`base-scrollbar__bar--${bar.key}`"
      @mousedown="handleTrackMousedown"
      @click.stop
    >
      <div ref="thumbRef" class="base-scrollbar__thumb" :style="thumbStyle" @mousedown="handleThumbMousedown" />
    </div>
  </transition>
</template>

<script setup lang="ts">
import { computed, inject, onBeforeUnmount, ref, useTemplateRef, watch } from 'vue';

import { BAR_MAP, renderThumbStyle, SCROLLBAR_CONTEXT_KEY } from './scrollbar-context';

/**
 * 滚动滑块组件输入参数
 */
interface Props {
  /**
   * 是否为垂直滚动条，false 时为水平滚动条
   */
  vertical?: boolean;

  /**
   * 滑块像素尺寸字符串，空值表示内容未溢出无需显示
   */
  size: string;

  /**
   * 滑块相对自身尺寸的位移百分比
   */
  move: number;

  /**
   * 最小滑块尺寸修正后的滚动映射比例
   */
  ratio: number;

  /**
   * 是否常驻显示滚动条，false 时仅在鼠标移入或拖拽期间显示
   */
  always?: boolean;
}

const props = withDefaults(defineProps<Props>(), {
  vertical: false,
  always: false,
});

const scrollbar = inject(SCROLLBAR_CONTEXT_KEY, null);
const trackRef = useTemplateRef<HTMLDivElement>('trackRef');
const thumbRef = useTemplateRef<HTMLDivElement>('thumbRef');

const isVisible = ref(false);
const dragAnchor: Partial<Record<'X' | 'Y', number>> = {};

let isCursorDown = false;
let isCursorOutside = false;
let baseScrollHeight = 0;
let baseScrollWidth = 0;
let originalOnSelectStart: typeof document.onselectstart = null;

const bar = computed(() => BAR_MAP[props.vertical ? 'vertical' : 'horizontal']);
const thumbStyle = computed(() => renderThumbStyle(props.size, props.move, bar.value));
const shouldShowBar = computed(() => Boolean(props.size) && (props.always || isVisible.value));

/**
 * 计算滑块拖拽像素到真实内容滚动距离的换算系数
 */
const getOffsetRatio = (): number => {
  const track = trackRef.value;
  const thumb = thumbRef.value;
  const wrap = scrollbar?.wrapElement.value;
  if (!track || !thumb || !wrap) {
    return 1;
  }

  const trackSize = track[bar.value.offset];
  const thumbSize = thumb[bar.value.offset];
  const scrollSize = wrap[bar.value.scrollSize];
  if (trackSize <= 0 || thumbSize <= 0 || scrollSize <= 0 || props.ratio <= 0) {
    return 1;
  }

  return trackSize ** 2 / scrollSize / props.ratio / thumbSize;
};

/**
 * 恢复拖拽前文档的选区回调
 */
const restoreSelectStart = (): void => {
  if (typeof document !== 'undefined' && document.onselectstart !== originalOnSelectStart) {
    document.onselectstart = originalOnSelectStart;
  }
};

/**
 * 响应拖拽过程中的文档鼠标移动事件
 */
const handleDocumentMousemove = (event: MouseEvent): void => {
  const track = trackRef.value;
  const thumb = thumbRef.value;
  const wrap = scrollbar?.wrapElement.value;
  if (!isCursorDown || !track || !thumb || !wrap) {
    return;
  }

  const prevAnchor = dragAnchor[bar.value.axis];
  if (!prevAnchor) {
    return;
  }

  const trackSize = track[bar.value.offset];
  if (trackSize <= 0) {
    return;
  }

  const offset = event[bar.value.client] - track.getBoundingClientRect()[bar.value.direction];
  const thumbClickPosition = thumb[bar.value.offset] - prevAnchor;
  const positionPercent = ((offset - thumbClickPosition) * 100 * getOffsetRatio()) / trackSize;

  if (bar.value.scroll === 'scrollLeft') {
    wrap.scrollLeft = (positionPercent * baseScrollWidth) / 100;
  } else {
    wrap.scrollTop = (positionPercent * baseScrollHeight) / 100;
  }
};

/**
 * 结束滑块拖拽并清理全局鼠标监听
 */
const handleDocumentMouseup = (): void => {
  isCursorDown = false;
  dragAnchor[bar.value.axis] = 0;
  document.removeEventListener('mousemove', handleDocumentMousemove);
  document.removeEventListener('mouseup', handleDocumentMouseup);
  restoreSelectStart();
  if (isCursorOutside) {
    isVisible.value = false;
  }
};

/**
 * 开始拖拽滑块，拦截文本选中并缓存基准滚动尺寸
 */
const startDrag = (event: MouseEvent): void => {
  const wrap = scrollbar?.wrapElement.value;
  if (!wrap) {
    return;
  }

  event.stopImmediatePropagation();
  isCursorDown = true;
  baseScrollHeight = wrap.scrollHeight;
  baseScrollWidth = wrap.scrollWidth;
  document.addEventListener('mousemove', handleDocumentMousemove);
  document.addEventListener('mouseup', handleDocumentMouseup);
  originalOnSelectStart = document.onselectstart;
  document.onselectstart = () => false;
};

/**
 * 按下滑块开始拖动，忽略中键、右键与 Ctrl 组合点击
 */
const handleThumbMousedown = (event: MouseEvent): void => {
  event.stopPropagation();
  if (event.ctrlKey || event.button === 1 || event.button === 2) {
    return;
  }

  window.getSelection()?.removeAllRanges();
  startDrag(event);

  const target = event.currentTarget;
  if (!(target instanceof HTMLDivElement)) {
    return;
  }

  dragAnchor[bar.value.axis] =
    target[bar.value.offset] - (event[bar.value.client] - target.getBoundingClientRect()[bar.value.direction]);
};

/**
 * 点击轨道空白处，将内容直接滚动到对应位置
 */
const handleTrackMousedown = (event: MouseEvent): void => {
  const track = trackRef.value;
  const thumb = thumbRef.value;
  const wrap = scrollbar?.wrapElement.value;
  if (!track || !thumb || !wrap) {
    return;
  }

  const trackSize = track[bar.value.offset];
  if (trackSize <= 0) {
    return;
  }

  const offset = Math.abs(track.getBoundingClientRect()[bar.value.direction] - event[bar.value.client]);
  const thumbHalf = thumb[bar.value.offset] / 2;
  const positionPercent = ((offset - thumbHalf) * 100 * getOffsetRatio()) / trackSize;
  wrap[bar.value.scroll] = (positionPercent * wrap[bar.value.scrollSize]) / 100;
};

/**
 * 鼠标位于滚动容器内部时展示有效滑块
 */
const handleContainerMousemove = (): void => {
  isCursorOutside = false;
  isVisible.value = Boolean(props.size);
};

/**
 * 鼠标移出滚动容器后隐藏滑块，拖拽中保持可见
 */
const handleContainerMouseleave = (): void => {
  isCursorOutside = true;
  isVisible.value = isCursorDown;
};

watch(
  () => scrollbar?.scrollbarElement.value,
  (nextElement, prevElement) => {
    prevElement?.removeEventListener('mousemove', handleContainerMousemove);
    prevElement?.removeEventListener('mouseleave', handleContainerMouseleave);
    nextElement?.addEventListener('mousemove', handleContainerMousemove);
    nextElement?.addEventListener('mouseleave', handleContainerMouseleave);
  },
  { immediate: true }
);

onBeforeUnmount(() => {
  const container = scrollbar?.scrollbarElement.value;
  container?.removeEventListener('mousemove', handleContainerMousemove);
  container?.removeEventListener('mouseleave', handleContainerMouseleave);
  document.removeEventListener('mousemove', handleDocumentMousemove);
  document.removeEventListener('mouseup', handleDocumentMouseup);
  restoreSelectStart();
});
</script>

<style lang="scss" src="./scrollbar-thumb.scss" scoped></style>
