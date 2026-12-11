<template>
  <div class="director-trace">
    <button
      v-if="props.items.length > 3"
      type="button"
      class="director-trace__toggle"
      :aria-expanded="expanded"
      @click="expanded = !expanded"
    >
      {{ props.items.length }} 项操作 · {{ expanded ? '收起详情' : '展开详情' }}
      <base-icon :icon="expanded ? 'ChevronDown' : 'ChevronRight'" :size="12" aria-hidden="true" />
    </button>
    <ul v-if="props.items.length <= 3 || expanded" class="director-trace__items" aria-label="导演执行结果">
      <li
        v-for="(item, index) in props.items"
        :key="index"
        class="director-trace__item"
        :class="`director-trace__item--${item.status}`"
      >
        <base-loading v-if="item.status === 'running'" :size="12" aria-hidden="true" />
        <base-icon v-else :icon="statusIcons[item.status]" :size="12" aria-hidden="true" />
        <span
          >{{ statusLabels[item.status] }} · {{ item.label
          }}<template v-if="item.detail">（{{ item.detail }}）</template></span
        >
      </li>
    </ul>
  </div>
</template>

<script setup lang="ts">
import type { DirectorActionTraceItem } from '@prism-reel/shared';

/**
 * 呈现已记录的宿主结果，长列表默认折叠以便阅读对话。
 */
interface Props {
  /**
   * 与本条回复绑定的有序执行轨迹。
   */
  items: readonly DirectorActionTraceItem[];
}
const props = defineProps<Props>();
const expanded = ref(false);
const statusIcons = { applied: 'Check', skipped: 'Info', rejected: 'CircleAlert', failed: 'CircleAlert' } as const;
const statusLabels = {
  running: '执行中',
  applied: '已完成',
  skipped: '已跳过',
  rejected: '未通过',
  failed: '失败',
} as const;
</script>

<style lang="scss" scoped>
.director-trace {
  font-size: var(--text-xs);
  &__items {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
    padding: 0;
    margin: 0;
    list-style: none;
  }
  &__item {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 3px 6px;
    border: 1px solid var(--border-subtle);
    border-radius: var(--radius-sm);
    background: var(--surface-subtle);
    color: var(--text-secondary);
    overflow-wrap: anywhere;
  }
  &__item--applied svg {
    color: var(--color-primary);
  }
  &__item--skipped svg {
    color: var(--color-warning);
  }
  &__item--failed svg,
  &__item--rejected svg {
    color: var(--color-danger);
  }
  &__toggle {
    display: inline-flex;
    gap: 4px;
    align-items: center;
    min-height: 26px;
    border: 0;
    background: transparent;
    color: var(--text-secondary);
    font-size: var(--text-sm);
    cursor: pointer;
  }
  &__toggle:hover {
    color: var(--text-color);
  }
  &__toggle:focus-visible {
    outline: 2px solid var(--focus-ring-color);
  }
}
</style>
