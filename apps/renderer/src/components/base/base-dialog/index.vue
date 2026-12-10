<template>
  <teleport to="body">
    <transition
      name="base-dialog-fade"
      @after-enter="handleAfterEnter"
      @before-leave="handleBeforeLeave"
      @after-leave="handleAfterLeave"
    >
      <div
        v-if="visible"
        class="base-dialog__overlay"
        :class="{ 'base-dialog__overlay--center': props.alignCenter }"
        :style="{ zIndex: `calc(var(--z-dialog) + ${overlayZIndex})` }"
        @click="sameTargetEvents.onClick"
        @mousedown="sameTargetEvents.onMousedown"
        @mouseup="sameTargetEvents.onMouseup"
      >
        <div
          v-bind="$attrs"
          class="base-dialog"
          role="dialog"
          aria-modal="true"
          :aria-labelledby="hasHeader ? titleId : undefined"
          :aria-label="!hasHeader && props.title ? props.title : undefined"
          :style="dialogStyle"
          @click.stop
        >
          <header v-if="hasHeader" class="base-dialog__header">
            <slot name="header" :title-id="titleId" :close="requestClose">
              <h3 :id="titleId" class="base-dialog__title">{{ props.title }}</h3>
            </slot>
            <base-button
              variant="icon"
              size="sm"
              v-if="props.showClose"
              class="base-dialog__close"
              aria-label="关闭弹窗"
              @click="requestClose"
            >
              <lucide-icon icon="X" :size="16" aria-hidden="true" />
            </base-button>
          </header>

          <base-button
            variant="icon"
            size="sm"
            v-else-if="props.showClose"
            class="base-dialog__close base-dialog__close--floating"
            aria-label="关闭弹窗"
            @click="requestClose"
          >
            <lucide-icon icon="X" :size="16" aria-hidden="true" />
          </base-button>

          <div v-if="isRendered" class="base-dialog__body" :class="{ 'base-dialog__body--flush': !props.bodyPadding }">
            <base-scrollbar v-if="props.bodyPadding">
              <div class="base-dialog__content">
                <slot :close="requestClose" />
              </div>
            </base-scrollbar>
            <slot v-else :close="requestClose" />
          </div>

          <footer v-if="$slots.footer" class="base-dialog__footer">
            <slot name="footer" :close="requestClose" />
          </footer>
        </div>
      </div>
    </transition>
  </teleport>
</template>

<script setup lang="ts">
import { computed, ref, useId, useSlots, watch } from 'vue';
import type { CSSProperties } from 'vue';

import BaseButton from '@/components/base/base-button/index.vue';
import BaseScrollbar from '@/components/base/base-scrollbar/index.vue';
import LucideIcon from '@/components/base/lucide-icon/index.vue';
import { useEscapeStack } from '@/composables/use-escape-stack';
import { useSameTarget } from '@/composables/use-same-target';
import { useScrollLock } from '@/composables/use-scroll-lock';
import { useZIndex } from '@/composables/use-z-index';

defineOptions({ inheritAttrs: false });

const visible = defineModel<boolean>({ default: false });

/**
 * 基础弹窗组件输入参数
 */
interface Props {
  /**
   * 弹窗标题文案；在无标题栏模式下同步作为无障碍 aria-label
   */
  title?: string;

  /**
   * 弹窗宽度（数字按 px 处理，也可传百分比或任意 CSS 长度）
   */
  width?: string | number;

  /**
   * 可选固定高度（用于左右分栏等需要内部独立滚动的弹窗）
   */
  height?: string | number;

  /**
   * 是否在视口内垂直居中显示
   */
  alignCenter?: boolean;

  /**
   * 是否渲染顶部标题栏，关闭后适合左右双栏等自定义外壳布局
   */
  showHeader?: boolean;

  /**
   * 是否展示右上角关闭按钮
   */
  showClose?: boolean;

  /**
   * 是否保留默认内容区内边距与内置滚动条；设为 false 时由内部布局自行管理滚动
   */
  bodyPadding?: boolean;

  /**
   * 是否允许点击遮罩层关闭弹窗
   */
  closeOnClickModal?: boolean;

  /**
   * 是否允许按 Escape 键关闭弹窗
   */
  closeOnPressEscape?: boolean;

  /**
   * 离场过渡结束后是否卸载弹窗内部节点
   */
  destroyOnClose?: boolean;

  /**
   * 弹窗打开期间是否锁定文档滚动
   */
  lockScroll?: boolean;

  /**
   * 关闭前拦截钩子，调用 done() 放行，传 true 取消关闭
   */
  beforeClose?: (done: (shouldCancel?: boolean) => void) => void;
}

const props = withDefaults(defineProps<Props>(), {
  title: '',
  width: 560,
  height: undefined,
  alignCenter: true,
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
 * 基础弹窗组件事件声明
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

const titleId = `base-dialog-title-${useId()}`;
const overlayZIndex = ref(0);
const isRendered = ref(false);

const hasHeader = computed<boolean>(() => {
  return props.showHeader && Boolean(props.title || slots.header || props.showClose);
});

const dialogStyle = computed<CSSProperties>(() => {
  const style: CSSProperties = {
    width: typeof props.width === 'number' ? `${props.width}px` : props.width,
  };
  if (props.height !== undefined && props.height !== '') {
    style.height = typeof props.height === 'number' ? `${props.height}px` : props.height;
  }
  return style;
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
  if (props.closeOnClickModal) {
    requestClose();
  }
});

/**
 * 进场过渡完成通知
 */
const handleAfterEnter = (): void => {
  emits('opened');
};

/**
 * 离场过渡开始通知
 */
const handleBeforeLeave = (): void => {
  emits('close');
};

/**
 * 离场过渡结束通知并按需销毁内容区
 */
const handleAfterLeave = (): void => {
  if (props.destroyOnClose) {
    isRendered.value = false;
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

useScrollLock(() => visible.value && props.lockScroll);
useEscapeStack(() => visible.value && props.closeOnPressEscape, requestClose);

defineExpose({
  close: requestClose,
});
</script>

<style lang="scss" src="./index.scss" scoped></style>
