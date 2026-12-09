<template>
  <section class="dashboard-page__card device-bar" aria-labelledby="dashboard-device-title">
    <header class="device-bar__head">
      <div class="device-bar__head-left">
        <span class="device-bar__live-dot" aria-hidden="true" />
        <h2 id="dashboard-device-title" class="device-bar__title">本机工作站</h2>
      </div>

      <div class="device-bar__head-actions">
        <button
          v-if="isDesktop"
          type="button"
          class="device-bar__action"
          :title="exportDir?.directory || '默认导出目录'"
          @click="handleExportDirClick"
        >
          <lucide-icon icon="FolderOpen" :size="13" aria-hidden="true" />
          <span>导出目录</span>
        </button>

        <button
          type="button"
          class="device-bar__action"
          :class="{ 'device-bar__action--accent': hasUnreadUpdate }"
          @click="emit('open-settings', 'about')"
        >
          <span>{{ hasUnreadUpdate ? '有新版本' : `v${appVersion}` }}</span>
          <lucide-icon icon="ChevronRight" :size="13" aria-hidden="true" />
        </button>
      </div>
    </header>

    <div class="device-bar__grid">
      <div class="device-bar__cell">
        <span class="device-bar__label">图形显卡</span>
        <strong class="device-bar__value" :title="webglDevice.gpuRenderer">{{ webglDevice.gpuRenderer }}</strong>
        <span class="device-bar__meta">
          <span v-if="webglDevice.webgl2Supported" class="device-bar__dot" aria-hidden="true" />
          <span>{{ webglMetaText }}</span>
        </span>
      </div>

      <button
        type="button"
        class="device-bar__cell device-bar__cell--interactive"
        title="查看导出与编码设置"
        @click="emit('open-settings', 'export')"
      >
        <span class="device-bar__label">视频编码</span>
        <strong class="device-bar__value">{{ encoderValue }}</strong>
        <span class="device-bar__meta">
          <span v-if="capabilities?.preferredEncoder.isHardware" class="device-bar__dot" aria-hidden="true" />
          <span>{{ encoderMeta }}</span>
        </span>
      </button>

      <div class="device-bar__cell">
        <span class="device-bar__label">处理器与内存</span>
        <strong class="device-bar__value">{{ hardwareHeadline }}</strong>
        <span class="device-bar__meta" :title="cpuModelText">{{ hardwareSubline }}</span>
      </div>

      <button
        type="button"
        class="device-bar__cell device-bar__cell--interactive"
        title="配置或切换 AI 视觉导演模型"
        @click="emit('open-settings', 'models')"
      >
        <span class="device-bar__label">AI 视觉导演</span>
        <strong class="device-bar__value">{{ modelValue }}</strong>
        <span class="device-bar__meta device-bar__meta--link">
          <span>{{ defaultModel ? '管理模型' : '前往配置' }}</span>
          <lucide-icon icon="ChevronRight" :size="12" aria-hidden="true" />
        </span>
      </button>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import type { AppRuntimeInfo, ExportCapabilities, ExportDirectoryInfo, ModelProfile } from '@prism-reel/shared';

import LucideIcon from '@/components/base/lucide-icon/index.vue';
import type { WebGLDeviceInfo } from '@/engine';
import type { SettingsSectionId } from '@/types';

interface Props {
  /**
   * 当前是否运行于 Electron 桌面端环境
   */
  isDesktop: boolean;

  /**
   * 主进程返回的系统与处理器摘要
   */
  runtimeInfo: AppRuntimeInfo | null;

  /**
   * 离屏探针获取的 WebGL2 显卡设备信息
   */
  webglDevice: WebGLDeviceInfo;

  /**
   * 本机 FFmpeg 硬件编码探测结果
   */
  capabilities: ExportCapabilities | null;

  /**
   * 本机默认导出目录
   */
  exportDir: ExportDirectoryInfo | null;

  /**
   * 当前默认 AI 模型配置
   */
  defaultModel: ModelProfile | null;

  /**
   * 客户端版本号
   */
  appVersion: string;

  /**
   * 是否存在可用新版本或已就绪更新包
   */
  hasUnreadUpdate: boolean;
}

const props = defineProps<Props>();

const emit = defineEmits<{
  'open-settings': [section: SettingsSectionId];
  'open-export-dir': [];
}>();

const webglMetaText = computed(() => {
  if (!props.webglDevice.webgl2Supported) return '未启用 WebGL2';
  return props.webglDevice.maxTextureSize >= 16384 ? 'WebGL2 · 16K 纹理' : 'WebGL2 已就绪';
});

const encoderValue = computed(() => {
  if (!props.isDesktop) return '桌面端可用';
  if (!props.capabilities) return '探测中…';
  return props.capabilities.preferredEncoder.label;
});

const encoderMeta = computed(() => {
  if (!props.isDesktop) return '本地 FFmpeg 管道';
  if (!props.capabilities) return '检测 GPU 加速支持';
  return props.capabilities.preferredEncoder.isHardware ? 'GPU 硬件加速' : 'CPU 软件编码';
});

const cpuModelText = computed(() => props.runtimeInfo?.cpuModel || '');

const hardwareHeadline = computed(() => {
  const cores = props.runtimeInfo?.cpuCores || (typeof navigator !== 'undefined' ? navigator.hardwareConcurrency : 0);
  const mem = props.runtimeInfo?.totalMemoryGb;
  if (cores && mem) return `${cores} 核 · ${mem} GB`;
  if (cores) return `${cores} 逻辑核心`;
  return '本机环境';
});

const hardwareSubline = computed(() => {
  if (props.runtimeInfo?.cpuModel) {
    return props.runtimeInfo.cpuModel;
  }
  const platform = props.runtimeInfo?.platform;
  if (platform === 'win32') return 'Windows 工作站';
  if (platform === 'darwin') return 'macOS 工作站';
  if (platform === 'linux') return 'Linux 工作站';
  return '浏览器沙箱模式';
});

const modelValue = computed(() => {
  return props.defaultModel ? props.defaultModel.name : '未配置';
});

const handleExportDirClick = (): void => {
  if (props.exportDir) {
    emit('open-export-dir');
  } else {
    emit('open-settings', 'export');
  }
};
</script>

<style lang="scss" src="./device-status-card.scss" scoped></style>
