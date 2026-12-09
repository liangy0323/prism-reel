<template>
  <base-dialog
    v-model="visible"
    :title="dialogTitle"
    :width="520"
    :show-close="!isExporting"
    :close-on-click-modal="!isExporting"
    :close-on-press-escape="!isExporting"
  >
    <div class="export-dialog">
      <template v-if="status === 'idle' || status === 'error'">
        <div class="export-dialog__summary">
          <div class="export-dialog__summary-row">
            <span class="export-dialog__summary-label">导出规格</span>
            <span class="export-dialog__summary-value">
              {{ aspectRatio }} · {{ resolvedDims.width }}×{{ resolvedDims.height }} · {{ selectedFps }}fps ·
              {{ estimatedSizeLabel }}
            </span>
          </div>
          <div class="export-dialog__summary-row">
            <span class="export-dialog__summary-label">导出片段</span>
            <span class="export-dialog__summary-value">{{ clipRangeLabel }}</span>
          </div>
          <div class="export-dialog__summary-row">
            <span class="export-dialog__summary-label">音轨混流</span>
            <span class="export-dialog__summary-value">{{ audioSummaryLabel }}</span>
          </div>
        </div>

        <p class="export-dialog__hint">
          <lucide-icon icon="ShieldCheck" :size="13" aria-hidden="true" />
          <span>GPU 一步合成直出 YUV420p + 智能 VBR 控码硬件编码（H.264 + AAC），自动隐藏平台安全区，零水印。</span>
        </p>

        <div class="export-dialog__group">
          <span class="export-dialog__label">输出分辨率</span>
          <div class="export-dialog__segments" role="radiogroup" aria-label="输出分辨率">
            <button
              v-for="opt in resolutionOptions"
              :key="opt.value"
              type="button"
              class="export-dialog__seg-btn"
              :class="{ 'export-dialog__seg-btn--active': selectedResolution === opt.value }"
              @click="selectedResolution = opt.value"
            >
              <span class="export-dialog__seg-title">{{ opt.label }}</span>
              <span class="export-dialog__seg-sub">{{ opt.desc }}</span>
            </button>
          </div>
        </div>

        <div class="export-dialog__row-grid">
          <div class="export-dialog__group">
            <span class="export-dialog__label">帧率</span>
            <div class="export-dialog__segments" role="radiogroup" aria-label="帧率">
              <button
                v-for="fpsOpt in fpsOptions"
                :key="fpsOpt.value"
                type="button"
                class="export-dialog__seg-btn"
                :class="{ 'export-dialog__seg-btn--active': selectedFps === fpsOpt.value }"
                @click="selectedFps = fpsOpt.value"
              >
                <span class="export-dialog__seg-title">{{ fpsOpt.label }}</span>
                <span class="export-dialog__seg-sub">{{ fpsOpt.desc }}</span>
              </button>
            </div>
          </div>

          <div class="export-dialog__group">
            <span class="export-dialog__label">画质编码</span>
            <div class="export-dialog__segments" role="radiogroup" aria-label="画质编码">
              <button
                v-for="qOpt in qualityOptions"
                :key="qOpt.value"
                type="button"
                class="export-dialog__seg-btn"
                :class="{ 'export-dialog__seg-btn--active': selectedQuality === qOpt.value }"
                @click="selectedQuality = qOpt.value"
              >
                <span class="export-dialog__seg-title">{{ qOpt.label }}</span>
              </button>
            </div>
          </div>
        </div>

        <div class="export-dialog__accel-row">
          <div class="export-dialog__accel-info">
            <circle-loading v-if="isProbingCapabilities" :size="12" />
            <lucide-icon
              v-else
              icon="Zap"
              :size="13"
              class="export-dialog__accel-icon"
              :class="{ 'export-dialog__accel-icon--active': effectiveHardwareAccel }"
              aria-hidden="true"
            />
            <span class="export-dialog__accel-text">{{ accelStatusLabel }}</span>
          </div>
          <button
            v-if="hasHardwareEncoder"
            type="button"
            class="export-dialog__accel-toggle"
            :class="{ 'export-dialog__accel-toggle--active': preferHardwareEncoder }"
            :aria-pressed="preferHardwareEncoder"
            @click="preferHardwareEncoder = !preferHardwareEncoder"
          >
            {{ preferHardwareEncoder ? '硬件加速已开启' : '改用 CPU 编码' }}
          </button>
        </div>

        <div v-if="!hasAudioTrack" class="export-dialog__group">
          <span class="export-dialog__label">纯视觉导出时长（尚未导入音频）</span>
          <div class="export-dialog__segments" role="radiogroup" aria-label="纯视觉导出时长">
            <button
              v-for="sec in noAudioDurationOptions"
              :key="sec"
              type="button"
              class="export-dialog__seg-btn"
              :class="{ 'export-dialog__seg-btn--active': noAudioDurationSec === sec }"
              @click="noAudioDurationSec = sec"
            >
              <span class="export-dialog__seg-title">{{ sec }} 秒</span>
            </button>
          </div>
        </div>

        <div class="export-dialog__group">
          <div class="export-dialog__label-row">
            <label class="export-dialog__label" for="export-output-path">保存位置</label>
            <button type="button" class="export-dialog__dir-setting-btn" @click="handleOpenExportSettings">
              修改默认目录
            </button>
          </div>
          <div class="export-dialog__path-box">
            <input
              id="export-output-path"
              v-model="selectedOutputPath"
              type="text"
              readonly
              class="export-dialog__path-input"
              :placeholder="defaultSavePathPlaceholder"
              :title="selectedOutputPath || defaultSavePathPlaceholder"
              @click="handlePickPath"
            />
            <button type="button" class="export-dialog__path-btn" @click="handlePickPath">
              <lucide-icon icon="FolderOpen" :size="13" aria-hidden="true" />
              <span>另选位置</span>
            </button>
          </div>
        </div>

        <div v-if="errorMessage" class="export-dialog__error" role="alert">
          <lucide-icon icon="CircleAlert" :size="14" aria-hidden="true" />
          <span>{{ errorMessage }}</span>
        </div>
      </template>

      <template v-else-if="status === 'exporting'">
        <div class="export-dialog__progress-head">
          <div class="export-dialog__phase">
            <circle-loading :size="15" />
            <span>{{ phaseStatusText }}</span>
          </div>
          <span class="export-dialog__percent">{{ formattedPercent }}</span>
        </div>

        <div class="export-dialog__bar-track" role="progressbar" :aria-valuenow="Math.round(progressPercent)">
          <div class="export-dialog__bar-fill" :style="{ width: `${Math.min(100, Math.max(2, progressPercent))}%` }" />
        </div>

        <div class="export-dialog__metrics">
          <div class="export-dialog__metric">
            <span class="export-dialog__metric-label">编码进度</span>
            <span class="export-dialog__metric-value">
              {{ progress?.encodedFrames ?? 0 }} / {{ progress?.totalFrames ?? estimatedTotalFrames }} 帧
            </span>
          </div>
          <div class="export-dialog__metric">
            <span class="export-dialog__metric-label">编码速度</span>
            <span class="export-dialog__metric-value">
              {{ progress && progress.fpsAchieved > 0 ? `${progress.fpsAchieved.toFixed(1)} fps` : '测速中…' }}
            </span>
          </div>
          <div class="export-dialog__metric">
            <span class="export-dialog__metric-label">预计剩余</span>
            <span class="export-dialog__metric-value">{{ etaLabel }}</span>
          </div>
        </div>

        <p class="export-dialog__sub-note">
          {{ activePipelineSummary }}
        </p>

        <p v-if="progress?.audioNotice" class="export-dialog__sub-note" role="status">
          {{ progress.audioNotice }}
        </p>
      </template>

      <template v-else-if="status === 'done' && result">
        <div class="export-dialog__done-hero">
          <span class="export-dialog__done-badge">
            <lucide-icon icon="Check" :size="18" aria-hidden="true" />
          </span>
          <div class="export-dialog__done-copy">
            <p class="export-dialog__done-title">高清 MP4 导出完成</p>
            <p class="export-dialog__done-sub">
              {{ result.width }}×{{ result.height }} · {{ result.fps }}fps · {{ formatBytes(result.fileSizeBytes) }} ·
              用时 {{ (result.durationMs / 1000).toFixed(1) }}s
              <template v-if="result.encoder"> · {{ result.encoder.label }}</template>
            </p>
          </div>
        </div>

        <p v-if="result.audioNotice" class="export-dialog__sub-note" role="status">
          {{ result.audioNotice }}
        </p>

        <div class="export-dialog__result-path" :title="result.outputPath">
          <lucide-icon icon="Film" :size="14" aria-hidden="true" />
          <span>{{ result.outputPath }}</span>
        </div>
      </template>
    </div>

    <template #footer>
      <template v-if="status === 'idle' || status === 'error'">
        <button type="button" class="export-dialog__btn export-dialog__btn--ghost" @click="visible = false">
          取消
        </button>
        <button
          type="button"
          class="export-dialog__btn export-dialog__btn--primary"
          :disabled="isPickingPath"
          @click="handleConfirmStart"
        >
          <lucide-icon icon="Download" :size="14" aria-hidden="true" />
          <span>开始导出 MP4</span>
        </button>
      </template>

      <template v-else-if="status === 'exporting'">
        <button type="button" class="export-dialog__btn export-dialog__btn--danger" @click="emits('cancel')">
          取消导出
        </button>
      </template>

      <template v-else-if="status === 'done'">
        <button type="button" class="export-dialog__btn export-dialog__btn--ghost" @click="emits('reset')">
          再次导出
        </button>
        <button type="button" class="export-dialog__btn export-dialog__btn--ghost" @click="visible = false">
          完成
        </button>
        <button
          v-if="result"
          type="button"
          class="export-dialog__btn export-dialog__btn--primary"
          @click="emits('reveal', result.outputPath)"
        >
          <lucide-icon icon="FolderOpen" :size="14" aria-hidden="true" />
          <span>在文件夹中查看</span>
        </button>
      </template>
    </template>
  </base-dialog>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type {
  AspectRatio,
  ExportCapabilities,
  ExportQualityPreset,
  ExportResolutionPreset,
  MusicAudioFxPreset,
} from '@prism-reel/shared';

import BaseDialog from '@/components/base/base-dialog/index.vue';
import CircleLoading from '@/components/base/circle-loading/index.vue';
import LucideIcon from '@/components/base/lucide-icon/index.vue';
import { resolveExportDimensions, resolveExportedClipDurationSec } from '@/engine';
import { useSettingsStore } from '@/stores';
import type { ExportDialogStartPayload } from '@/types';
import type { ExportProgressSnapshot, ExportRunResult } from '@/utils';

import { formatTimecode, getAudioFxPresetMeta } from '../../../utils/format-helpers';

/**
 * 导出弹窗组件输入参数
 */
interface Props {
  aspectRatio: AspectRatio;
  defaultFps: 30 | 60;
  hasAudioTrack: boolean;
  audioFxPreset: MusicAudioFxPreset;
  playbackRate: number;
  trimStartSec: number;
  trimEndSec: number;
  fadeInSec: number;
  fadeOutSec: number;
  suggestedFileName: string;
  status: 'idle' | 'exporting' | 'done' | 'error';
  progress: ExportProgressSnapshot | null;
  result: ExportRunResult | null;
  errorMessage: string;
}

/**
 * 导出弹窗组件事件声明
 */
interface Emits {
  start: [payload: ExportDialogStartPayload];
  cancel: [];
  reveal: [outputPath: string];
  reset: [];
}

const visible = defineModel<boolean>({ default: false });
const props = defineProps<Props>();
const emits = defineEmits<Emits>();

const settingsStore = useSettingsStore();

const selectedResolution = ref<ExportResolutionPreset>('1080p');
const selectedFps = ref<30 | 60>(30);
const selectedQuality = ref<ExportQualityPreset>('high');
const preferHardwareEncoder = ref<boolean>(true);
const exportCapabilities = ref<ExportCapabilities | null>(null);
const isProbingCapabilities = ref<boolean>(false);
const defaultExportDir = ref<string>('');
const noAudioDurationSec = ref<number>(15);
const selectedOutputPath = ref<string>('');
const isPickingPath = ref(false);

const resolutionOptions: readonly { value: ExportResolutionPreset; label: string; desc: string }[] = [
  { value: '1080p', label: '1080p 高清', desc: '推荐发布画质' },
  { value: '720p', label: '720p 极速', desc: '预览与轻量出片' },
];

const fpsOptions: readonly { value: 30 | 60; label: string; desc: string }[] = [
  { value: 30, label: '30 fps', desc: '推荐 · 速度 2×' },
  { value: 60, label: '60 fps', desc: '丝滑高刷' },
];

const qualityOptions: readonly { value: ExportQualityPreset; label: string }[] = [
  { value: 'standard', label: '标准' },
  { value: 'high', label: '高画质' },
  { value: 'master', label: '母带级' },
];

const noAudioDurationOptions = [5, 15, 30] as const;

const isExporting = computed<boolean>(() => props.status === 'exporting');

const hasHardwareEncoder = computed<boolean>(() => Boolean(exportCapabilities.value?.preferredEncoder.isHardware));

const effectiveHardwareAccel = computed<boolean>(() => hasHardwareEncoder.value && preferHardwareEncoder.value);

const accelStatusLabel = computed<string>(() => {
  if (isProbingCapabilities.value) {
    return '正在探测本机 GPU 硬件编码器…';
  }
  const preferred = exportCapabilities.value?.preferredEncoder;
  if (!preferred) {
    return '自动匹配最佳本地 H.264 编码器（GPU 优先）';
  }
  if (!preferred.isHardware) {
    return `${preferred.label}（已启用 GPU 直出 YUV420p 加速）`;
  }
  return preferHardwareEncoder.value ? `${preferred.label} · GPU 直出 YUV420p` : '已切换为 CPU 软件编码 · x264';
});

const activePipelineSummary = computed<string>(() => {
  const encLabel = props.progress?.encoder?.label ?? '本地 FFmpeg H.264';
  const fmtLabel = props.progress?.pixelFormat === 'yuv420p' ? 'GPU 一步合成直出 YUV420p' : 'RGBA 兼容通道';
  return `${encLabel} · ${fmtLabel}（6 帧背压稳控内存）`;
});

const dialogTitle = computed<string>(() => {
  if (props.status === 'exporting') {
    return '正在导出高清 MP4';
  }
  if (props.status === 'done') {
    return '导出成功';
  }
  return '导出高清 MP4';
});

const resolvedDims = computed(() => resolveExportDimensions(props.aspectRatio, selectedResolution.value));

const effectiveDurationSec = computed<number>(() => {
  if (props.hasAudioTrack) {
    return resolveExportedClipDurationSec(
      props.trimStartSec,
      props.trimEndSec,
      props.audioFxPreset,
      props.playbackRate
    );
  }
  return noAudioDurationSec.value;
});

const estimatedTotalFrames = computed<number>(() =>
  Math.max(1, Math.round(effectiveDurationSec.value * selectedFps.value))
);

const estimatedSizeLabel = computed<string>(() => {
  const is60 = selectedFps.value > 36;
  const videoKbps =
    selectedQuality.value === 'master'
      ? is60
        ? 18_000
        : 14_000
      : selectedQuality.value === 'standard'
        ? is60
          ? 6_000
          : 4_500
        : is60
          ? 11_000
          : 8_000;
  const totalKbps = videoKbps + (props.hasAudioTrack ? 192 : 0);
  const estMb = Math.max(1, (totalKbps * effectiveDurationSec.value) / 8 / 1024);
  return `预计约 ${estMb >= 10 ? Math.round(estMb) : estMb.toFixed(1)} MB`;
});

const defaultSavePathPlaceholder = computed<string>(() => {
  if (defaultExportDir.value) {
    return `默认保存至 ${defaultExportDir.value} / ${props.suggestedFileName}`;
  }
  return `默认自动保存至默认导出目录 / ${props.suggestedFileName}`;
});

const clipRangeLabel = computed<string>(() => {
  if (!props.hasAudioTrack) {
    return `00:00 - ${formatTimecode(noAudioDurationSec.value)}（共 ${noAudioDurationSec.value}s）`;
  }
  const sourceDur = Math.max(0.5, props.trimEndSec - props.trimStartSec);
  const outputDur = effectiveDurationSec.value;
  if (props.audioFxPreset === 'slowed-reverb' && Math.abs(outputDur - sourceDur) > 0.05) {
    return `${formatTimecode(props.trimStartSec)} - ${formatTimecode(props.trimEndSec)}（原 ${sourceDur.toFixed(1)}s → 慢放 ${outputDur.toFixed(1)}s）`;
  }
  return `${formatTimecode(props.trimStartSec)} - ${formatTimecode(props.trimEndSec)}（共 ${sourceDur.toFixed(1)}s）`;
});

const audioSummaryLabel = computed<string>(() => {
  if (!props.hasAudioTrack) {
    return '无音频（纯动态画面）';
  }
  const meta = getAudioFxPresetMeta(props.audioFxPreset);
  const rateHint = props.audioFxPreset === 'slowed-reverb' ? ` (${props.playbackRate.toFixed(2)}x)` : '';
  const fadeHint =
    props.fadeInSec > 0.05 || props.fadeOutSec > 0.05
      ? ` · 首尾淡入淡出 ${props.fadeInSec.toFixed(0)}s/${props.fadeOutSec.toFixed(0)}s`
      : '';
  return `${meta.label}${rateHint}${fadeHint}`;
});

const progressPercent = computed<number>(() => props.progress?.percent ?? 0);

const formattedPercent = computed<string>(() => `${progressPercent.value.toFixed(1)}%`);

const phaseStatusText = computed<string>(() => {
  const phase = props.progress?.phase;
  if (phase === 'preparing-audio') {
    const meta = getAudioFxPresetMeta(props.audioFxPreset);
    return props.audioFxPreset === 'off'
      ? '正在离线准备裁剪与淡入淡出立体声音轨…'
      : `正在离线渲染「${meta.label}」与淡入淡出音轨…`;
  }
  if (phase === 'finalizing') {
    return '正在封装 MP4 与写入快启索引（faststart）…';
  }
  return '正在逐帧零拷贝写入本地 FFmpeg 编码…';
});

const etaLabel = computed<string>(() => {
  const eta = props.progress?.etaSec;
  if (eta === null || eta === undefined || !Number.isFinite(eta)) {
    return '计算中…';
  }
  if (eta < 1) {
    return '即将完成';
  }
  if (eta < 60) {
    return `约 ${Math.ceil(eta)} 秒`;
  }
  const mins = Math.floor(eta / 60);
  const secs = Math.ceil(eta % 60);
  return `约 ${mins} 分 ${secs} 秒`;
});

/**
 * 格式化输出文件体积为可读 KB / MB 文本
 */
const formatBytes = (bytes: number): string => {
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return '0 KB';
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
};

/**
 * 唤起系统保存对话框让用户自定义 MP4 保存路径
 */
const handlePickPath = async (): Promise<void> => {
  const api = window.electronAPI?.export;
  if (!api?.pickSavePath || isPickingPath.value) {
    return;
  }
  isPickingPath.value = true;
  try {
    const picked = await api.pickSavePath({
      suggestedFileName: props.suggestedFileName,
    });
    if (!picked.canceled && picked.filePath) {
      selectedOutputPath.value = picked.filePath;
    }
  } finally {
    isPickingPath.value = false;
  }
};

/**
 * 一键启动导出（留空时主进程自动落盘至系统视频目录的唯一文件名，已选路径时写入目标位置）
 */
const handleConfirmStart = (): void => {
  const targetPath = selectedOutputPath.value.trim();
  emits('start', {
    resolution: selectedResolution.value,
    fps: selectedFps.value,
    quality: selectedQuality.value,
    preferHardwareEncoder: preferHardwareEncoder.value,
    outputPath: targetPath || undefined,
    noAudioDurationSec: noAudioDurationSec.value,
  });
};

/**
 * 打开系统设置弹窗的「导出与存储」分区，供用户永久自定义默认导出文件夹
 */
const handleOpenExportSettings = (): void => {
  settingsStore.openSettings('export');
};

/**
 * 读取主进程当前生效的默认视频导出目录（Windows 优先 D:\prism-reel-download，macOS 为 ~/Downloads/prism-reel-download）
 */
const loadDefaultExportDirectory = async (): Promise<void> => {
  const api = window.electronAPI?.export;
  if (!api?.getDirectory) {
    return;
  }
  try {
    const info = await api.getDirectory();
    defaultExportDir.value = info.directory;
  } catch {
    // 忽略 Web 预览态读取异常。
  }
};

/**
 * 首次打开导出弹窗时探测并缓存本机可用 GPU 硬件编码器（NVENC / AMD AMF / Intel QSV / MediaFoundation）
 */
const loadExportCapabilities = async (): Promise<void> => {
  if (exportCapabilities.value || isProbingCapabilities.value) {
    return;
  }
  const api = window.electronAPI?.export;
  if (!api?.getCapabilities) {
    return;
  }
  isProbingCapabilities.value = true;
  try {
    exportCapabilities.value = await api.getCapabilities();
  } catch {
    // 探测失败时静默回退默认编码策略。
  } finally {
    isProbingCapabilities.value = false;
  }
};

watch(
  () => visible.value,
  (open) => {
    if (open) {
      void loadExportCapabilities();
      void loadDefaultExportDirectory();
    }
  }
);

watch(
  () => settingsStore.isOpen,
  (open) => {
    if (!open && visible.value) {
      void loadDefaultExportDirectory();
    }
  }
);
</script>

<style lang="scss" src="./export-dialog.scss" scoped></style>
