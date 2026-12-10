<template>
  <base-dialog
    :model-value="Boolean(activeRequest)"
    :title="activeRequest?.title || '确认操作'"
    :width="420"
    align-center
    :show-header="false"
    :show-close="!isConfirmPending"
    :close-on-click-modal="Boolean(activeRequest?.closeOnClickModal) && !isConfirmPending"
    :close-on-press-escape="!isConfirmPending"
    :body-padding="false"
    @update:model-value="handleVisibleChange"
  >
    <div v-if="activeRequest" class="base-confirm">
      <div class="base-confirm__body">
        <span class="base-confirm__badge" :class="`base-confirm__badge--${activeRequest.type}`" aria-hidden="true">
          <lucide-icon :icon="badgeIcon" :size="18" />
        </span>

        <div class="base-confirm__copy">
          <h3 class="base-confirm__title">{{ activeRequest.title }}</h3>
          <p class="base-confirm__message">{{ activeRequest.message }}</p>
          <p v-if="confirmError" class="base-confirm__error" role="alert">{{ confirmError }}</p>
        </div>
      </div>

      <footer class="base-confirm__footer">
        <base-button
          variant="secondary"
          class="base-confirm__cancel-btn"
          :disabled="isConfirmPending"
          @click="handleCancel"
        >
          {{ activeRequest.cancelText }}
        </base-button>
        <base-button
          :variant="confirmButtonVariant"
          class="base-confirm__confirm-btn"
          :disabled="isConfirmPending"
          @click="handleConfirm"
        >
          <circle-loading v-if="isConfirmPending" :size="13" />
          <span>{{ activeRequest.confirmText }}</span>
        </base-button>
      </footer>
    </div>
  </base-dialog>
</template>

<script setup lang="ts">
import { computed } from 'vue';

import BaseButton from '@/components/base/base-button/index.vue';
import BaseDialog from '@/components/base/base-dialog/index.vue';
import CircleLoading from '@/components/base/circle-loading/index.vue';
import LucideIcon from '@/components/base/lucide-icon/index.vue';
import { useConfirmHost } from '@/composables/use-confirm';
import type { LucideIconName } from '@/types';

const { activeRequest, isConfirmPending, confirmError, handleCancel, handleConfirm } = useConfirmHost();

const badgeIcon = computed<LucideIconName>(() => {
  if (activeRequest.value?.type === 'danger') {
    return 'Trash2';
  }
  return 'CircleAlert';
});

const confirmButtonVariant = computed<'danger' | 'primary'>(() =>
  activeRequest.value?.type === 'danger' ? 'danger' : 'primary'
);

/**
 * 同步基础弹窗关闭请求（如遮罩点击、右上角关闭按钮或 Escape）
 */
const handleVisibleChange = (nextVisible: boolean): void => {
  if (!nextVisible) {
    handleCancel();
  }
};
</script>

<style lang="scss" src="./index.scss" scoped></style>
