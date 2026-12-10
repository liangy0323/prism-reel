<template>
  <teleport to="body">
    <transition
      name="base-drawer-slide"
      @enter="handleEnter"
      @after-enter="handleAfterEnter"
      @before-leave="handleBeforeLeave"
      @after-leave="handleAfterLeave"
    >
      <div
        v-if="visible"
        class="base-drawer__overlay"
        :class="[`base-drawer__overlay--${props.direction}`, { 'base-drawer__overlay--modeless': !props.modal }]"
        :style="{ zIndex: `calc(var(--z-drawer) + ${overlayZIndex})` }"
        @click="sameTargetEvents.onClick"
        @mousedown="sameTargetEvents.onMousedown"
        @mouseup="sameTargetEvents.onMouseup"
      >
        <aside
          v-bind="$attrs"
          class="base-drawer"
          :class="`base-drawer--${props.direction}`"
          role="dialog"
          :aria-modal="props.modal ? 'true' : 'false'"
          :aria-labelledby="hasHeader ? titleId : undefined"
          :aria-label="!hasHeader && props.title ? props.title : undefined"
          :style="drawerStyle"
          @click.stop
        >
          <header v-if="hasHeader" class="base-drawer__header">
            <div class="base-drawer__header-main">
              <slot name="header" :title-id="titleId" :close="requestClose">
                <h3 :id="titleId" class="base-drawer__title">{{ props.title }}</h3>
              </slot>
            </div>
            <base-button
              variant="icon"
              size="sm"
              v-if="props.showClose"
              class="base-drawer__close"
              aria-label="关闭抽屉"
              @click="requestClose"
            >
              <lucide-icon icon="X" :size="16" aria-hidden="true" />
            </base-button>
          </header>

          <base-button
            variant="icon"
            size="sm"
            v-else-if="props.showClose"
            class="base-drawer__close base-drawer__close--floating"
            aria-label="关闭抽屉"
            @click="requestClose"
          >
            <lucide-icon icon="X" :size="16" aria-hidden="true" />
          </base-button>

          <div v-if="isRendered" class="base-drawer__body" :class="{ 'base-drawer__body--flush': !props.bodyPadding }">
            <base-scrollbar v-if="props.bodyPadding" ref="scrollbarRef">
              <div class="base-drawer__content">
                <slot :close="requestClose" />
              </div>
            </base-scrollbar>
            <slot v-else :close="requestClose" />
          </div>

          <footer v-if="$slots.footer" class="base-drawer__footer">
            <slot name="footer" :close="requestClose" />
          </footer>
        </aside>
      </div>
    </transition>
  </teleport>
</template>

<script setup lang="ts">
import { computed, nextTick, ref, useId, useSlots, useTemplateRef, watch } from 'vue';
import type { CSSProperties } from 'vue';

import BaseButton from '@/components/base/base-button/index.vue';
import BaseScrollbar from '@/components/base/base-scrollbar/index.vue';
import LucideIcon from '@/components/base/lucide-icon/index.vue';
import { useEscapeStack } from '@/composables/use-escape-stack';
import { useSameTarget } from '@/composables/use-same-target';
import { useScrollLock } from '@/composables/use-scroll-lock';
import { useZIndex } from '@/composables/use-z-index';

export type BaseDrawerDirection = 'rtl' | 'ltr' | 'ttb' | 'btt';

defineOptions({ inheritAttrs: false });

const visible = defineModel<boolean>({ default: false });

/**
 * 通用抽屉组件输入参数（参考 el-drawer 设计，与 BaseDialog 保持统一交互与主题契约）
 */
interface Props {
  /**
   * 抽屉标题文案；在无标题栏模式下同步作为无障碍 aria-label
   */
  title?: string;

  /**
   * 抽屉滑出方向（右侧 rtl / 左侧 ltr / 顶部 ttb / 底部 btt）
   */
  direction?: BaseDrawerDirection;

  /**
   * 抽屉尺寸（左右方向为宽度，上下方向为高度；数字按 px 处理，也可传百分比或任意 CSS 长度）
   */
  size?: string | number;

  /**
   * 顶部避让偏移量（例如非模态模式下避开桌面自定义标题栏，默认 0）
   */
  offsetTop?: string | number;

  /**
   * 是否显示半透明遮罩层；设为 false 时进入无遮罩非模态模式，支持边调节参数边操作画布
   */
  modal?: boolean;

  /**
   * 是否渲染顶部标题栏
   */
  showHeader?: boolean;

  /**
   * 是否展示右上角关闭按钮
   */
  showClose?: boolean;

  /**
   * 是否保留默认内容区内边距与内置滚动条；设为 false 时由内部自行管理布局与滚动
   */
  bodyPadding?: boolean;

  /**
   * 是否允许点击遮罩层关闭抽屉（仅 modal 为 true 时生效）
   */
  closeOnClickModal?: boolean;

  /**
   * 是否允许按 Escape 键关闭抽屉
   */
  closeOnPressEscape?: boolean;

  /**
   * 离场过渡结束后是否卸载抽屉内部节点
   */
  destroyOnClose?: boolean;

  /**
   * 抽屉打开期间是否锁定文档滚动（非模态模式下自动不锁滚动）
   */
  lockScroll?: boolean;

  /**
   * 关闭前拦截钩子，调用 done() 放行，传 true 取消关闭
   */
  beforeClose?: (done: (shouldCancel?: boolean) => void) => void;
}

const props = withDefaults(defineProps<Props>(), {
  title: '',
  direction: 'rtl',
  size: 420,
  offsetTop: 0,
  modal: true,
  showHeader: true,
  showClose: true,
  bodyPadding: true,
  closeOnClickModal: true,
  closeOnPressEscape: true,
  destroyOnClose: false,
  lockScroll: true,
  beforeClose: undefined,
});

/**
 * 抽屉生命周期事件声明
 */
interface Emits {
  open: [];
  opened: [];
  close: [];
  closed: [];
}

const emits = defineEmits<Emits>();

const slots = useSlots();
const { nextZIndex } = useZIndex();

const titleId = `base-drawer-title-${useId()}`;
const scrollbarRef = useTemplateRef<InstanceType<typeof BaseScrollbar>>('scrollbarRef');
const overlayZIndex = ref(0);
const isRendered = ref(false);
let savedScrollTop = 0;

const hasHeader = computed<boolean>(() => {
  return props.showHeader && Boolean(props.title || slots.header || props.showClose);
});

const isHorizontal = computed<boolean>(() => props.direction === 'rtl' || props.direction === 'ltr');

const drawerStyle = computed<CSSProperties>(() => {
  const formattedSize = typeof props.size === 'number' ? `${props.size}px` : props.size;
  const formattedOffsetTop =
    typeof props.offsetTop === 'number' ? (props.offsetTop > 0 ? `${props.offsetTop}px` : '0px') : props.offsetTop;

  if (isHorizontal.value) {
    return {
      width: formattedSize,
      marginTop: formattedOffsetTop,
      height: formattedOffsetTop !== '0px' ? `calc(100% - ${formattedOffsetTop})` : '100%',
    };
  }
  return {
    height: formattedSize,
    width: '100%',
  };
});

/**
 * 执行最终关闭状态切换
 */
const doClose = (shouldCancel?: boolean): void => {
  if (shouldCancel) {
    return;
  }
  visible.value = false;
};

/**
 * 统一关闭入口，存在 beforeClose 时交由外部决定是否放行
 */
const requestClose = (): void => {
  if (props.beforeClose) {
    props.beforeClose(doClose);
    return;
  }
  doClose();
};

const sameTargetEvents = useSameTarget(() => {
  if (props.modal && props.closeOnClickModal) {
    requestClose();
  }
});

/**
 * 进场过渡开始时恢复上一次滚动位置（当未启用 destroyOnClose 时，支持暂隐预览后无缝回到原调节处）
 */
const handleEnter = (): void => {
  if (props.destroyOnClose || savedScrollTop <= 0) {
    return;
  }
  void nextTick(() => {
    const wrap = scrollbarRef.value?.wrapRef;
    if (wrap) {
      wrap.scrollTop = savedScrollTop;
    }
  });
};

/**
 * 进场过渡完成通知
 */
const handleAfterEnter = (): void => {
  emits('opened');
};

/**
 * 离场过渡开始通知并记录当前内容区滚动位置
 */
const handleBeforeLeave = (): void => {
  savedScrollTop = scrollbarRef.value?.wrapRef?.scrollTop ?? 0;
  emits('close');
};

/**
 * 离场过渡结束通知并按需销毁内容区
 */
const handleAfterLeave = (): void => {
  if (props.destroyOnClose) {
    isRendered.value = false;
    savedScrollTop = 0;
  }
  emits('closed');
};

watch(
  visible,
  (isVisible) => {
    if (isVisible) {
      isRendered.value = true;
      overlayZIndex.value = nextZIndex();
      emits('open');
    }
  },
  { immediate: true }
);

useScrollLock(() => visible.value && props.modal && props.lockScroll);
useEscapeStack(() => visible.value && props.closeOnPressEscape, requestClose);

defineExpose({
  close: requestClose,
});
</script>

<style lang="scss" src="./index.scss" scoped></style>
