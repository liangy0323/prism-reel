<template>
  <section class="export-panel" aria-labelledby="settings-export-title">
    <header class="export-panel__header">
      <h2 id="settings-export-title" class="export-panel__title">导出与存储</h2>
      <p class="export-panel__subtitle">
        自定义高清 MP4 成片的默认落盘位置，避免占用系统盘空间；单次导出时仍可临时另选保存路径。
      </p>
    </header>

    <div class="export-panel__group">
      <h3 class="export-panel__group-title">视频保存位置</h3>

      <div class="export-panel__card">
        <div class="export-panel__card-head">
          <div class="export-panel__card-meta">
            <span class="export-panel__label">默认导出目录</span>
            <span class="export-panel__badge" :class="{ 'export-panel__badge--custom': dirInfo?.isCustom }">
              {{ dirInfo?.isCustom ? '已自定义' : '系统推荐默认' }}
            </span>
          </div>

          <button
            type="button"
            class="export-panel__link-btn"
            :disabled="isBusy || !dirInfo"
            @click="handleOpenDirectory"
          >
            <lucide-icon icon="FolderOpen" :size="13" aria-hidden="true" />
            <span>打开文件夹</span>
          </button>
        </div>

        <div class="export-panel__path-bar" :title="dirInfo?.directory || ''">
          <circle-loading v-if="isLoading" :size="14" />
          <lucide-icon v-else icon="Film" :size="14" class="export-panel__path-icon" aria-hidden="true" />
          <span class="export-panel__path-text">
            {{ isLoading ? '正在读取本地导出目录…' : dirInfo?.directory || '仅在桌面端支持自定义导出目录' }}
          </span>
        </div>

        <div class="export-panel__actions">
          <base-button
            :loading="isPicking"
            variant="primary"
            class="export-panel__btn export-panel__btn--primary"
            :disabled="isBusy || isLoading"
            @click="handlePickDirectory"
          >
            <lucide-icon v-if="!isPicking" icon="FolderOpen" :size="13" aria-hidden="true" />
            <span>{{ isPicking ? '正在校验目录…' : '更改目录' }}</span>
          </base-button>

          <base-button
            variant="secondary"
            v-if="dirInfo?.isCustom"
            class="export-panel__btn export-panel__btn--ghost"
            :disabled="isBusy || isLoading"
            @click="handleResetDirectory"
          >
            <lucide-icon icon="RotateCw" :size="13" aria-hidden="true" />
            <span>恢复默认</span>
          </base-button>
        </div>

        <div v-if="errorMessage" class="export-panel__error" role="alert">
          <lucide-icon icon="CircleAlert" :size="14" aria-hidden="true" />
          <span>{{ errorMessage }}</span>
        </div>

        <div v-if="statusNotice" class="export-panel__notice" role="status">
          <lucide-icon icon="Check" :size="13" aria-hidden="true" />
          <span>{{ statusNotice }}</span>
        </div>
      </div>

      <div class="export-panel__row">
        <div class="export-panel__row-meta">
          <span class="export-panel__row-label">跨平台默认规则</span>
          <span class="export-panel__row-desc">
            Windows 首次启动优先探测 D 盘并自动创建 <code>D:\prism-reel-download</code>（无 D
            盘时平滑降级至系统视频目录）；macOS 自动创建 <code>~/Downloads/prism-reel-download</code>。
          </span>
        </div>
      </div>

      <div class="export-panel__row export-panel__row--last">
        <div class="export-panel__row-meta">
          <span class="export-panel__row-label">智能 VBR 控码编码</span>
          <span class="export-panel__row-desc">
            默认开启 2 秒 GOP 与平台友好峰值控码（高清档 30fps 约 8 Mbps，2 分钟成片约 120 MB），兼顾肉眼无损画质与抖音
            / B 站快速直传。
          </span>
        </div>
        <span class="export-panel__tag">H.264 VBR</span>
      </div>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import type { ExportDirectoryInfo } from '@prism-reel/shared';

import BaseButton from '@/components/base/base-button/index.vue';
import CircleLoading from '@/components/base/circle-loading/index.vue';
import LucideIcon from '@/components/base/lucide-icon/index.vue';

const dirInfo = ref<ExportDirectoryInfo | null>(null);
const isLoading = ref(false);
const isPicking = ref(false);
const isResetting = ref(false);
const errorMessage = ref('');
const statusNotice = ref('');

const isBusy = computed(() => isPicking.value || isResetting.value);

/**
 * 读取当前桌面端生效的默认视频导出目录信息
 */
const loadExportDirectory = async (): Promise<void> => {
  const api = window.electronAPI?.export;
  if (!api?.getDirectory) {
    return;
  }
  isLoading.value = true;
  errorMessage.value = '';
  try {
    dirInfo.value = await api.getDirectory();
  } catch {
    errorMessage.value = '无法读取默认导出目录配置，请重试。';
  } finally {
    isLoading.value = false;
  }
};

/**
 * 唤起系统原生文件夹选择器更改默认导出目录
 */
const handlePickDirectory = async (): Promise<void> => {
  const api = window.electronAPI?.export;
  if (!api?.pickDirectory || isBusy.value) {
    return;
  }
  isPicking.value = true;
  errorMessage.value = '';
  statusNotice.value = '';
  try {
    const result = await api.pickDirectory();
    if (result.canceled) {
      return;
    }
    if (result.error) {
      errorMessage.value = result.error;
      return;
    }
    dirInfo.value = {
      directory: result.directory,
      defaultDirectory: result.defaultDirectory,
      isCustom: result.isCustom,
    };
    statusNotice.value = '已更新并保存默认导出目录，后续导出将自动默认存入此文件夹。';
  } catch {
    errorMessage.value = '选择导出目录失败，请确认目标磁盘具备写入权限。';
  } finally {
    isPicking.value = false;
  }
};

/**
 * 恢复当前操作系统的推荐默认导出目录
 */
const handleResetDirectory = async (): Promise<void> => {
  const api = window.electronAPI?.export;
  if (!api?.resetDirectory || isBusy.value) {
    return;
  }
  isResetting.value = true;
  errorMessage.value = '';
  statusNotice.value = '';
  try {
    dirInfo.value = await api.resetDirectory();
    statusNotice.value = '已恢复为当前系统推荐默认目录。';
  } catch {
    errorMessage.value = '恢复默认导出目录失败，请重试。';
  } finally {
    isResetting.value = false;
  }
};

/**
 * 在系统文件管理器中打开当前默认导出目录
 */
const handleOpenDirectory = async (): Promise<void> => {
  const api = window.electronAPI?.export;
  if (!api?.openDirectory) {
    return;
  }
  errorMessage.value = '';
  const opened = await api.openDirectory().catch(() => false);
  if (!opened) {
    errorMessage.value = '无法打开该目录，请检查文件夹是否存在。';
  }
};

onMounted(() => {
  void loadExportDirectory();
});
</script>

<style lang="scss" src="./export-panel.scss" scoped></style>
