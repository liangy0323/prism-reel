<template>
  <div
    ref="triggerWrapRef"
    class="base-select"
    :class="[
      `base-select--${props.size}`,
      `base-select--${props.variant}`,
      {
        'base-select--open': isOpen,
        'base-select--disabled': props.disabled,
      },
    ]"
  >
    <button
      ref="triggerButtonRef"
      type="button"
      class="base-select__trigger"
      role="combobox"
      :aria-expanded="isOpen"
      :aria-controls="listboxId"
      :aria-disabled="props.disabled"
      :disabled="props.disabled"
      @click="handleToggle"
      @keydown="handleTriggerKeydown"
    >
      <span class="base-select__value" :class="{ 'base-select__value--placeholder': !selectedOption }">
        <slot v-if="selectedOption" name="selected" :option="selectedOption">
          {{ selectedOption.label }}
        </slot>
        <template v-else>{{ props.placeholder }}</template>
      </span>

      <span class="base-select__suffix">
        <span
          v-if="showClearButton"
          class="base-select__clear"
          role="button"
          tabindex="-1"
          aria-label="清空已选项"
          @click.stop="handleClear"
        >
          <lucide-icon icon="X" :size="13" aria-hidden="true" />
        </span>
        <lucide-icon
          v-else
          icon="ChevronDown"
          :size="14"
          class="base-select__arrow"
          :class="{ 'base-select__arrow--open': isOpen }"
          aria-hidden="true"
        />
      </span>
    </button>

    <teleport to="body">
      <transition name="base-select-fade">
        <div
          v-if="isOpen"
          :id="listboxId"
          ref="dropdownRef"
          class="base-select-dropdown"
          :class="{ 'base-select-dropdown--upward': isOpenUpward }"
          role="listbox"
          :style="dropdownStyle"
        >
          <div v-if="props.filterable" class="base-select-dropdown__search">
            <lucide-icon icon="Search" :size="13" class="base-select-dropdown__search-icon" aria-hidden="true" />
            <input
              ref="searchInputRef"
              v-model="keyword"
              type="text"
              class="base-select-dropdown__search-input"
              :placeholder="props.filterPlaceholder"
              @keydown="handleTriggerKeydown"
            />
          </div>

          <base-scrollbar ref="scrollbarRef" :max-height="props.maxHeight">
            <div class="base-select-dropdown__list">
              <template v-if="filteredOptions.length > 0">
                <button
                  v-for="(option, index) in filteredOptions"
                  :key="String(option.value)"
                  type="button"
                  role="option"
                  class="base-select-dropdown__option"
                  :aria-selected="isSelected(option)"
                  :disabled="option.disabled"
                  :class="{
                    'base-select-dropdown__option--selected': isSelected(option),
                    'base-select-dropdown__option--hovered': index === activeIndex,
                    'base-select-dropdown__option--disabled': option.disabled,
                  }"
                  @mouseenter="activeIndex = index"
                  @click="handleSelect(option)"
                >
                  <span class="base-select-dropdown__option-main">
                    <slot name="option" :option="option" :selected="isSelected(option)">
                      <span class="base-select-dropdown__option-label">{{ option.label }}</span>
                      <span v-if="option.description" class="base-select-dropdown__option-desc">
                        {{ option.description }}
                      </span>
                    </slot>
                  </span>
                  <lucide-icon
                    v-if="isSelected(option)"
                    icon="Check"
                    :size="14"
                    class="base-select-dropdown__check"
                    aria-hidden="true"
                  />
                </button>
              </template>
              <div v-else class="base-select-dropdown__empty">
                <slot name="empty">{{ props.emptyText }}</slot>
              </div>
            </div>
          </base-scrollbar>

          <div v-if="$slots.footer" class="base-select-dropdown__footer">
            <slot name="footer" :close="closeDropdown" />
          </div>
        </div>
      </transition>
    </teleport>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, useId, useTemplateRef, watch } from 'vue';
import type { CSSProperties } from 'vue';

import BaseScrollbar from '@/components/base/base-scrollbar/index.vue';
import LucideIcon from '@/components/base/lucide-icon/index.vue';
import { useClickOutside } from '@/composables/use-click-outside';
import { useEscapeStack } from '@/composables/use-escape-stack';
import { useZIndex } from '@/composables/use-z-index';
import type { SelectOption, SelectValue } from '@/types';

const modelValue = defineModel<SelectValue>({ default: null });

/**
 * 基础下拉选择组件输入参数
 */
interface Props {
  /**
   * 可选项列表
   */
  options: SelectOption[];

  /**
   * 未选中时的占位文案
   */
  placeholder?: string;

  /**
   * 控件尺寸规格，sm 适用于工具栏紧凑场景，md 适用于常规表单
   */
  size?: 'sm' | 'md';

  /**
   * 触发器视觉变体：default 为带边框常规控件，ghost 为适合嵌入工具栏的轻底色按钮
   */
  variant?: 'default' | 'ghost';

  /**
   * 是否禁用选择交互
   */
  disabled?: boolean;

  /**
   * 是否允许清空当前选中值
   */
  clearable?: boolean;

  /**
   * 是否在浮层顶部展示关键词搜索框
   */
  filterable?: boolean;

  /**
   * 搜索框占位文案
   */
  filterPlaceholder?: string;

  /**
   * 选项为空或无搜索命中时的提示文案
   */
  emptyText?: string;

  /**
   * 下拉列表最大高度（px）
   */
  maxHeight?: number;

  /**
   * 浮层最小宽度（px），不传时至少与触发器等宽
   */
  dropdownMinWidth?: number;

  /**
   * 下拉面板展开方向偏好：auto 根据视口剩余空间自动上下翻转
   */
  placement?: 'auto' | 'top' | 'bottom';
}

const props = withDefaults(defineProps<Props>(), {
  placeholder: '请选择',
  size: 'md',
  variant: 'default',
  disabled: false,
  clearable: false,
  filterable: false,
  filterPlaceholder: '搜索选项...',
  emptyText: '暂无可选项',
  maxHeight: 240,
  dropdownMinWidth: undefined,
  placement: 'auto',
});

/**
 * 基础下拉选择组件事件声明
 */
interface Emits {
  change: [value: SelectValue, option: SelectOption | null];
  clear: [];
  visibleChange: [visible: boolean];
}

const emits = defineEmits<Emits>();

const { nextZIndex } = useZIndex();

const listboxId = `base-select-listbox-${useId()}`;
const triggerWrapRef = useTemplateRef<HTMLDivElement>('triggerWrapRef');
const triggerButtonRef = useTemplateRef<HTMLButtonElement>('triggerButtonRef');
const dropdownRef = useTemplateRef<HTMLDivElement>('dropdownRef');
const searchInputRef = useTemplateRef<HTMLInputElement>('searchInputRef');
const scrollbarRef = useTemplateRef<InstanceType<typeof BaseScrollbar>>('scrollbarRef');

const isOpen = ref(false);
const isOpenUpward = ref(false);
const keyword = ref('');
const activeIndex = ref(-1);
const dropdownZIndex = ref(0);
const dropdownStyle = ref<CSSProperties>({});

const selectedOption = computed<SelectOption | null>(() => {
  return props.options.find((option) => option.value === modelValue.value) ?? null;
});

const filteredOptions = computed<SelectOption[]>(() => {
  const query = keyword.value.trim().toLowerCase();
  if (!props.filterable || !query) {
    return props.options;
  }

  return props.options.filter(
    (option) =>
      option.label.toLowerCase().includes(query) ||
      Boolean(option.description?.toLowerCase().includes(query)) ||
      Boolean(option.group?.toLowerCase().includes(query))
  );
});

const showClearButton = computed<boolean>(() => {
  return Boolean(props.clearable && !props.disabled && selectedOption.value);
});

/**
 * 判断传入选项是否与当前绑定值一致
 */
const isSelected = (option: SelectOption): boolean => option.value === modelValue.value;

/**
 * 根据触发器视口坐标计算 Teleport 浮层位置，空间不足时自动翻转方向
 */
const updateDropdownPosition = (): void => {
  const triggerEl = triggerWrapRef.value;
  if (!triggerEl) {
    return;
  }

  const rect = triggerEl.getBoundingClientRect();
  const estimatedHeight = Math.min(props.maxHeight + (props.filterable ? 48 : 16), 320);
  const spaceBelow = window.innerHeight - rect.bottom;
  const openUpward =
    props.placement === 'top' || (props.placement === 'auto' && spaceBelow < estimatedHeight && rect.top > spaceBelow);

  isOpenUpward.value = openUpward;
  const minWidth = Math.max(rect.width, props.dropdownMinWidth ?? 0);
  const clampedLeft = Math.min(rect.left, Math.max(8, window.innerWidth - minWidth - 8));

  dropdownStyle.value = {
    position: 'fixed',
    left: `${clampedLeft}px`,
    minWidth: `${minWidth}px`,
    maxWidth: `${Math.max(minWidth, window.innerWidth - 16)}px`,
    zIndex: `calc(var(--z-overlay-stack) + ${dropdownZIndex.value})`,
    ...(openUpward ? { bottom: `${window.innerHeight - rect.top + 6}px` } : { top: `${rect.bottom + 6}px` }),
  };
};

/**
 * 关闭下拉面板并重置临时检索词与键盘焦点索引
 */
const closeDropdown = (): void => {
  if (!isOpen.value) {
    return;
  }

  isOpen.value = false;
  keyword.value = '';
  activeIndex.value = -1;
  emits('visibleChange', false);
};

/**
 * 打开下拉面板、更新弹层层级与浮层坐标
 */
const openDropdown = (): void => {
  if (props.disabled || isOpen.value) {
    return;
  }

  dropdownZIndex.value = nextZIndex();
  isOpen.value = true;
  activeIndex.value = filteredOptions.value.findIndex((item) => isSelected(item) && !item.disabled);
  updateDropdownPosition();
  emits('visibleChange', true);

  void nextTick(() => {
    scrollbarRef.value?.update();
    if (props.filterable) {
      searchInputRef.value?.focus();
    }
  });
};

/**
 * 切换下拉面板显隐状态
 */
const handleToggle = (): void => {
  if (isOpen.value) {
    closeDropdown();
  } else {
    openDropdown();
  }
};

/**
 * 确认选择某个可用选项，关闭浮层并将焦点归还触发按钮
 */
const handleSelect = (option: SelectOption): void => {
  if (option.disabled) {
    return;
  }

  const isChanged = option.value !== modelValue.value;
  modelValue.value = option.value;
  if (isChanged) {
    emits('change', option.value, option);
  }
  closeDropdown();
  triggerButtonRef.value?.focus();
};

/**
 * 清空当前选中值
 */
const handleClear = (): void => {
  if (props.disabled) {
    return;
  }

  modelValue.value = null;
  emits('change', null, null);
  emits('clear');
  closeDropdown();
};

/**
 * 按步进循环移动键盘高亮索引，自动跳过禁用项
 */
const moveActiveIndex = (step: 1 | -1): void => {
  const list = filteredOptions.value;
  if (list.length === 0) {
    activeIndex.value = -1;
    return;
  }

  let cursor = activeIndex.value;
  for (let i = 0; i < list.length; i += 1) {
    cursor = (cursor + step + list.length) % list.length;
    if (!list[cursor]?.disabled) {
      activeIndex.value = cursor;
      return;
    }
  }
};

/**
 * 响应触发器与搜索框的上下键导航与回车确认
 */
const handleTriggerKeydown = (event: KeyboardEvent): void => {
  if (props.disabled) {
    return;
  }

  if (event.key === 'ArrowDown') {
    event.preventDefault();
    if (!isOpen.value) {
      openDropdown();
      return;
    }
    moveActiveIndex(1);
    return;
  }

  if (event.key === 'ArrowUp') {
    event.preventDefault();
    if (!isOpen.value) {
      openDropdown();
      return;
    }
    moveActiveIndex(-1);
    return;
  }

  if (event.key === 'Enter' && isOpen.value) {
    const targetOption = filteredOptions.value[activeIndex.value];
    if (targetOption && !targetOption.disabled) {
      event.preventDefault();
      handleSelect(targetOption);
    }
  }
};

/**
 * 视口尺寸变化或祖先容器滚动时同步浮层坐标
 */
const handleViewportChange = (): void => {
  if (isOpen.value) {
    updateDropdownPosition();
  }
};

/**
 * 聚焦到下拉触发按钮
 */
const focus = (): void => {
  triggerButtonRef.value?.focus();
};

useEscapeStack(isOpen, closeDropdown);
useClickOutside(() => [triggerWrapRef.value, dropdownRef.value], isOpen, closeDropdown);

watch(isOpen, (opened) => {
  if (typeof window === 'undefined') {
    return;
  }

  if (opened) {
    window.addEventListener('resize', handleViewportChange);
    window.addEventListener('scroll', handleViewportChange, true);
  } else {
    window.removeEventListener('resize', handleViewportChange);
    window.removeEventListener('scroll', handleViewportChange, true);
  }
});

watch(filteredOptions, () => {
  if (!isOpen.value) {
    return;
  }
  activeIndex.value = filteredOptions.value.findIndex((item) => !item.disabled);
  void nextTick(() => {
    scrollbarRef.value?.update();
  });
});

onBeforeUnmount(() => {
  if (typeof window !== 'undefined') {
    window.removeEventListener('resize', handleViewportChange);
    window.removeEventListener('scroll', handleViewportChange, true);
  }
});

defineExpose({
  open: openDropdown,
  close: closeDropdown,
  focus,
});
</script>

<style lang="scss" src="./index.scss" scoped></style>
