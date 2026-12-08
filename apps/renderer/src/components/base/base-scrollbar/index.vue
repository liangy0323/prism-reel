<template>
  <div ref="scrollbarRef" class="base-scrollbar">
    <div
      ref="wrapRef"
      class="base-scrollbar__wrap"
      :class="[props.wrapClass, { 'base-scrollbar__wrap--hidden-default': !props.native }]"
      :style="computedWrapStyle"
      :tabindex="props.tabindex"
      @scroll="handleScroll"
      @transitionend="scheduleUpdate"
      @animationend="scheduleUpdate"
    >
      <component
        :is="props.tag"
        ref="viewRef"
        class="base-scrollbar__view"
        :class="props.viewClass"
        :style="props.viewStyle"
      >
        <slot />
      </component>
    </div>

    <template v-if="!props.native">
      <scrollbar-thumb :move="moveX" :ratio="ratioX" :size="sizeWidth" :always="props.always" />
      <scrollbar-thumb :move="moveY" :ratio="ratioY" :size="sizeHeight" :always="props.always" vertical />
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, onUpdated, provide, ref, useTemplateRef, watch } from 'vue';
import type { CSSProperties, StyleValue } from 'vue';

import type { ScrollbarDirection, ScrollbarScrollPayload } from '@/types';

import { formatCssUnit, SCROLLBAR_CONTEXT_KEY, SCROLLBAR_GAP } from './scrollbar-context';
import ScrollbarThumb from './scrollbar-thumb.vue';

/**
 * 基础滚动条组件输入参数
 */
interface Props {
  /**
   * 固定高度，支持数字（px）或合法 CSS 尺寸字符串
   */
  height?: string | number;

  /**
   * 最大高度，支持数字（px）或合法 CSS 尺寸字符串
   */
  maxHeight?: string | number;

  /**
   * 是否保留浏览器原生滚动条
   */
  native?: boolean;

  /**
   * 是否常驻显示自定义滚动条
   */
  always?: boolean;

  /**
   * 内容尺寸固定不变时设为 true，跳过 ResizeObserver 以节省监听开销
   */
  noresize?: boolean;

  /**
   * 滑块最小像素长度，避免内容极长时滑块过小难以抓取
   */
  minSize?: number;

  /**
   * 内容包裹元素的 HTML 标签名
   */
  tag?: string;

  /**
   * 追加到滚动包裹层上的自定义类名
   */
  wrapClass?: string;

  /**
   * 追加到滚动包裹层上的自定义样式
   */
  wrapStyle?: StyleValue;

  /**
   * 追加到内容视图层上的自定义类名
   */
  viewClass?: string;

  /**
   * 追加到内容视图层上的自定义样式
   */
  viewStyle?: StyleValue;

  /**
   * 触发触边事件的提前距离阈值（px）
   */
  distance?: number;

  /**
   * 滚动包裹容器的 tabindex，用于支持键盘聚焦滚动
   */
  tabindex?: string | number;
}

const props = withDefaults(defineProps<Props>(), {
  height: '',
  maxHeight: '',
  native: false,
  always: false,
  noresize: false,
  minSize: 20,
  tag: 'div',
  wrapClass: '',
  wrapStyle: '',
  viewClass: '',
  viewStyle: '',
  distance: 0,
  tabindex: undefined,
});

/**
 * 基础滚动条组件事件声明
 */
interface Emits {
  scroll: [payload: ScrollbarScrollPayload];
  endReach: [direction: ScrollbarDirection];
}

const emits = defineEmits<Emits>();

const scrollbarRef = useTemplateRef<HTMLDivElement>('scrollbarRef');
const wrapRef = useTemplateRef<HTMLDivElement>('wrapRef');
const viewRef = useTemplateRef<HTMLElement>('viewRef');

const moveX = ref(0);
const moveY = ref(0);
const sizeWidth = ref('');
const sizeHeight = ref('');
const ratioX = ref(1);
const ratioY = ref(1);

let resizeObserver: ResizeObserver | null = null;
let rafId = 0;
let lastScrollTop = 0;
let lastScrollLeft = 0;
let activeDirection: ScrollbarDirection | '' = '';
const reachedEdges: Record<ScrollbarDirection, boolean> = {
  top: false,
  bottom: false,
  left: false,
  right: false,
};

const OPPOSITE_DIRECTION: Record<ScrollbarDirection, ScrollbarDirection> = {
  top: 'bottom',
  bottom: 'top',
  left: 'right',
  right: 'left',
};

const computedWrapStyle = computed<StyleValue>(() => {
  const inlineStyle: CSSProperties = {};
  const height = formatCssUnit(props.height);
  const maxHeight = formatCssUnit(props.maxHeight);
  if (height) {
    inlineStyle.height = height;
  }
  if (maxHeight) {
    inlineStyle.maxHeight = maxHeight;
  }
  return [props.wrapStyle, inlineStyle];
});

/**
 * 同步当前滚动位置到垂直与水平滑块位移百分比
 */
const syncThumbPosition = (wrap: HTMLDivElement): void => {
  const offsetHeight = wrap.offsetHeight - SCROLLBAR_GAP;
  const offsetWidth = wrap.offsetWidth - SCROLLBAR_GAP;

  moveY.value = offsetHeight > 0 ? ((wrap.scrollTop * 100) / offsetHeight) * ratioY.value : 0;
  moveX.value = offsetWidth > 0 ? ((wrap.scrollLeft * 100) / offsetWidth) * ratioX.value : 0;
};

/**
 * 重新测量滚动容器与内容尺寸，更新滑块长度、换算比例与当前位置
 */
const update = (): void => {
  const wrap = wrapRef.value;
  if (!wrap) {
    return;
  }

  const offsetHeight = wrap.offsetHeight - SCROLLBAR_GAP;
  const offsetWidth = wrap.offsetWidth - SCROLLBAR_GAP;

  if (offsetHeight > 0 && wrap.scrollHeight > wrap.clientHeight) {
    const originalHeight = offsetHeight ** 2 / wrap.scrollHeight;
    const clampedHeight = Math.min(Math.max(originalHeight, props.minSize), offsetHeight);
    const originalTrack = offsetHeight - originalHeight;
    const clampedTrack = offsetHeight - clampedHeight;
    ratioY.value =
      originalTrack > 0 && clampedTrack > 0 && clampedHeight > 0
        ? originalHeight / originalTrack / (clampedHeight / clampedTrack)
        : 1;
    sizeHeight.value = clampedHeight + SCROLLBAR_GAP < offsetHeight ? `${clampedHeight}px` : '';
  } else {
    ratioY.value = 1;
    sizeHeight.value = '';
  }

  if (offsetWidth > 0 && wrap.scrollWidth > wrap.clientWidth) {
    const originalWidth = offsetWidth ** 2 / wrap.scrollWidth;
    const clampedWidth = Math.min(Math.max(originalWidth, props.minSize), offsetWidth);
    const originalTrack = offsetWidth - originalWidth;
    const clampedTrack = offsetWidth - clampedWidth;
    ratioX.value =
      originalTrack > 0 && clampedTrack > 0 && clampedWidth > 0
        ? originalWidth / originalTrack / (clampedWidth / clampedTrack)
        : 1;
    sizeWidth.value = clampedWidth + SCROLLBAR_GAP < offsetWidth ? `${clampedWidth}px` : '';
  } else {
    ratioX.value = 1;
    sizeWidth.value = '';
  }

  if (activeDirection) {
    reachedEdges[activeDirection] = false;
  }
  syncThumbPosition(wrap);
};

/**
 * 在动画或过渡结束后合并到下一帧刷新滑块，避免布局抖动期间重复计算
 */
const scheduleUpdate = (): void => {
  if (rafId !== 0) {
    return;
  }

  rafId = requestAnimationFrame(() => {
    rafId = 0;
    update();
  });
};

/**
 * 监听滚动容器原生 scroll 事件并派发滚动与触边通知
 */
const handleScroll = (): void => {
  const wrap = wrapRef.value;
  if (!wrap) {
    return;
  }

  syncThumbPosition(wrap);
  const prevTop = lastScrollTop;
  const prevLeft = lastScrollLeft;
  lastScrollTop = wrap.scrollTop;
  lastScrollLeft = wrap.scrollLeft;

  emits('scroll', {
    scrollTop: lastScrollTop,
    scrollLeft: lastScrollLeft,
  });

  if (prevTop !== lastScrollTop) {
    activeDirection = lastScrollTop > prevTop ? 'bottom' : 'top';
  } else if (prevLeft !== lastScrollLeft) {
    activeDirection = lastScrollLeft > prevLeft ? 'right' : 'left';
  }

  if (!activeDirection) {
    return;
  }

  const arrivedStates: Record<ScrollbarDirection, boolean> = {
    bottom: wrap.clientHeight + lastScrollTop >= wrap.scrollHeight - props.distance - 0.5,
    top: lastScrollTop <= props.distance && prevTop !== 0,
    right: wrap.clientWidth + lastScrollLeft >= wrap.scrollWidth - props.distance - 0.5 && prevLeft !== lastScrollLeft,
    left: lastScrollLeft <= props.distance && prevLeft !== 0,
  };

  if (props.distance > 0) {
    const opposite = OPPOSITE_DIRECTION[activeDirection];
    if (!arrivedStates[opposite] && reachedEdges[opposite]) {
      reachedEdges[opposite] = false;
    }
    if (reachedEdges[activeDirection]) {
      return;
    }
    if (arrivedStates[activeDirection]) {
      reachedEdges[activeDirection] = true;
    }
  }

  if (arrivedStates[activeDirection]) {
    emits('endReach', activeDirection);
  }
};

/**
 * 命令式滚动到指定坐标或配置项
 *
 * @param optionsOrX ScrollToOptions 配置项或目标横向滚动坐标
 * @param yCoord 当首个参数为数字时表示目标纵向滚动坐标
 */
const scrollTo = (optionsOrX: ScrollToOptions | number, yCoord?: number): void => {
  const wrap = wrapRef.value;
  if (!wrap) {
    return;
  }

  if (typeof optionsOrX === 'object') {
    wrap.scrollTo(optionsOrX);
    return;
  }

  wrap.scrollTo(optionsOrX, yCoord ?? 0);
};

/**
 * 直接设置垂直滚动距离
 *
 * @param value 目标 scrollTop 像素值
 */
const setScrollTop = (value: number): void => {
  if (!Number.isFinite(value) || !wrapRef.value) {
    return;
  }
  wrapRef.value.scrollTop = value;
};

/**
 * 直接设置水平滚动距离
 *
 * @param value 目标 scrollLeft 像素值
 */
const setScrollLeft = (value: number): void => {
  if (!Number.isFinite(value) || !wrapRef.value) {
    return;
  }
  wrapRef.value.scrollLeft = value;
};

/**
 * 清理尺寸观察器与窗口缩放监听
 */
const stopObservers = (): void => {
  resizeObserver?.disconnect();
  resizeObserver = null;
  if (typeof window !== 'undefined') {
    window.removeEventListener('resize', update);
  }
};

/**
 * 启动包裹层与内容层的尺寸监听，自动刷新滑块比例
 */
const startObservers = (): void => {
  stopObservers();
  if (props.noresize || props.native) {
    return;
  }

  if (typeof ResizeObserver !== 'undefined') {
    resizeObserver = new ResizeObserver(update);
    if (wrapRef.value) {
      resizeObserver.observe(wrapRef.value);
    }
    if (viewRef.value) {
      resizeObserver.observe(viewRef.value);
    }
  }

  if (typeof window !== 'undefined') {
    window.addEventListener('resize', update);
  }
};

provide(SCROLLBAR_CONTEXT_KEY, {
  scrollbarElement: scrollbarRef,
  wrapElement: wrapRef,
});

watch(
  () => [props.noresize, props.native],
  () => {
    void nextTick(() => {
      startObservers();
      update();
    });
  }
);

watch(
  () => [props.height, props.maxHeight],
  () => {
    if (!props.native) {
      void nextTick(update);
    }
  }
);

onMounted(() => {
  startObservers();
  if (!props.native) {
    void nextTick(update);
  }
});

onUpdated(() => {
  if (!props.native) {
    update();
  }
});

onBeforeUnmount(() => {
  stopObservers();
  if (rafId !== 0) {
    cancelAnimationFrame(rafId);
    rafId = 0;
  }
});

defineExpose({
  wrapRef,
  update,
  scrollTo,
  setScrollTop,
  setScrollLeft,
});
</script>

<style lang="scss" src="./index.scss" scoped></style>
