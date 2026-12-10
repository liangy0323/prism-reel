import { toast } from '@/composables/use-toast';
import type { AudioTrimRange } from '@prism-reel/shared';
import { resolveExportedClipDurationSec } from '@/engine';

import type {
  ExportDialogAudioSummary,
  ExportDialogStartPayload,
  ExportProgressSnapshot,
  ExportRunResult,
  ExportTaskHandle,
  UseStudioExportDeps,
} from '@/types';
import { ExportCanceledError, runMusicVisualExport } from '@/utils';

import { formatTimecode, getAudioFxPresetMeta } from '../../../utils/format-helpers';

/**
 * 封装制作页高清 MP4 离线导出的弹窗状态、进度节流同步、取消与异常收口逻辑
 */
export const useStudioExport = (deps: UseStudioExportDeps) => {
  const isExportDialogOpen = ref(false);
  const exportStatus = ref<'idle' | 'exporting' | 'done' | 'error'>('idle');
  const exportProgress = ref<ExportProgressSnapshot | null>(null);
  const exportResult = ref<ExportRunResult | null>(null);
  const exportErrorMessage = ref('');
  let activeExportHandle: ExportTaskHandle | null = null;
  let activeExportSeq = 0;

  const exportSuggestedFileName = computed<string>(() => {
    const base = (
      deps.liveTrackTitle.value ||
      deps.editableTitle.value ||
      deps.activeProject.value?.name ||
      'PrismReel-MusicVisual'
    )
      .replace(/[<>:"/\\|?*]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    return `${base || 'PrismReel-MusicVisual'}.mp4`;
  });

  /**
   * 打开导出 MP4 弹窗，先暂停实时预览与落盘草稿，避免 GPU 与音频争抢
   */
  const handleOpenExportDialog = (): void => {
    deps.pausePreviewBeforeExport();
    void deps.flushPendingSave();
    if (exportStatus.value !== 'exporting') {
      exportErrorMessage.value = '';
      if (exportStatus.value === 'done' || exportStatus.value === 'error') {
        exportStatus.value = 'idle';
        exportProgress.value = null;
        exportResult.value = null;
      }
    }
    isExportDialogOpen.value = true;
  };

  /**
   * 重置已完成态回到参数配置页以便再次导出不同规格
   */
  const handleResetExportState = (): void => {
    if (exportStatus.value === 'exporting') {
      return;
    }
    exportStatus.value = 'idle';
    exportProgress.value = null;
    exportResult.value = null;
    exportErrorMessage.value = '';
  };

  /**
   * 启动高清 MP4 离线确定性渲染与 FFmpeg 本地编码导出
   */
  const handleStartExport = async (payload: ExportDialogStartPayload): Promise<void> => {
    if (exportStatus.value === 'exporting') {
      return;
    }

    const project = deps.activeProject.value;
    if (!project) {
      return;
    }

    const hasRealAudio = deps.hasRealAudioTrack.value;
    const trimStartSec = hasRealAudio ? deps.clipBounds.value.trimStartSec : 0;
    const trimEndSec = hasRealAudio ? deps.clipBounds.value.trimEndSec : payload.noAudioDurationSec;
    const exportTrim: AudioTrimRange = hasRealAudio
      ? { ...deps.liveTrim.value }
      : { startSec: 0, endSec: payload.noAudioDurationSec, fadeInSec: 0, fadeOutSec: 0 };

    exportStatus.value = 'exporting';
    exportErrorMessage.value = '';
    exportResult.value = null;
    exportProgress.value = null;

    const sceneSnapshot = deps.cloneSceneDraft(deps.liveScene.value);
    const overlaySnapshot = deps.buildForegroundOverlay(sceneSnapshot);
    const seq = ++activeExportSeq;

    const handle = runMusicVisualExport({
      projectId: project.id,
      scene: sceneSnapshot,
      overlay: overlaySnapshot,
      resolution: payload.resolution,
      fps: payload.fps,
      quality: payload.quality,
      preferHardwareEncoder: payload.preferHardwareEncoder,
      trimStartSec,
      trimEndSec,
      trim: exportTrim,
      enable8D: deps.liveEnable8D.value,
      fxPreset: deps.liveAudioFxPreset.value,
      fxIntensity: deps.liveAudioFxIntensity.value,
      playbackRate: deps.liveEffectivePlaybackRate.value,
      panSpeedHz: project.audio?.panSpeedHz ?? 0.16,
      reverbMix: project.audio?.reverbMix ?? 0.28,
      audioDurationSec: hasRealAudio ? deps.clipBounds.value.durationSec : payload.noAudioDurationSec,
      analyzedTrack: deps.audioPlayer.track,
      decodedAudioBuffer: deps.audioPlayer.decodedBuffer,
      localAudioPath: project.audio?.localPath ?? null,
      outputPath: payload.outputPath,
      suggestedFileName: exportSuggestedFileName.value,
      onProgress: (snapshot) => {
        if (seq === activeExportSeq) {
          exportProgress.value = snapshot;
        }
      },
    });

    activeExportHandle = handle;
    try {
      const done = await handle.promise;
      if (seq === activeExportSeq) {
        exportResult.value = done;
        toast.success('MP4 已导出');
        exportStatus.value = 'done';
      }
    } catch (error) {
      if (seq !== activeExportSeq) {
        return;
      }
      if (error instanceof ExportCanceledError) {
        exportStatus.value = 'idle';
        exportProgress.value = null;
        exportErrorMessage.value = '';
        return;
      }
      exportStatus.value = 'error';
      exportErrorMessage.value = error instanceof Error ? error.message : '视频导出失败，请重试。';
    } finally {
      if (seq === activeExportSeq) {
        activeExportHandle = null;
      }
    }
  };

  /**
   * 取消正在进行的高清 MP4 导出任务并安全清理临时文件
   */
  const handleCancelExport = async (): Promise<void> => {
    const handle = activeExportHandle;
    if (!handle) {
      return;
    }
    await handle.cancel();
  };

  /**
   * 页面卸载或返回大厅前中止在途导出任务
   */
  const disposeExportTask = (): void => {
    if (activeExportHandle) {
      void activeExportHandle.cancel();
      activeExportHandle = null;
    }
  };

  /**
   * 把音乐视效的裁剪、速度与音效转换为通用导出弹窗的预估摘要。
   */
  const exportAudioSummary = computed<ExportDialogAudioSummary | undefined>(() => {
    if (!deps.hasRealAudioTrack.value) return undefined;
    const { trimStartSec: start, trimEndSec: end } = deps.clipBounds.value;
    const { fadeInSec, fadeOutSec } = deps.liveTrim.value;
    const preset = deps.liveAudioFxPreset.value;
    const playbackRate = deps.liveEffectivePlaybackRate.value;
    const durationSec = resolveExportedClipDurationSec(start, end, preset, playbackRate);
    const sourceDuration = Math.max(0.5, end - start);
    const isSlowed = preset === 'slowed-reverb';
    const range = `${formatTimecode(start)} - ${formatTimecode(end)}`;
    const label = getAudioFxPresetMeta(preset).label;
    const rate = isSlowed ? ` (${playbackRate.toFixed(2)}x)` : '';
    const fade =
      fadeInSec > 0.05 || fadeOutSec > 0.05 ? ` · 首尾淡入淡出 ${fadeInSec.toFixed(0)}s/${fadeOutSec.toFixed(0)}s` : '';
    return {
      durationSec,
      rangeLabel:
        isSlowed && Math.abs(durationSec - sourceDuration) > 0.05
          ? `${range}（原 ${sourceDuration.toFixed(1)}s → 慢放 ${durationSec.toFixed(1)}s）`
          : `${range}（共 ${sourceDuration.toFixed(1)}s）`,
      summaryLabel: label + rate + fade,
      preparingLabel:
        preset === 'off' ? '正在离线准备裁剪与淡入淡出立体声音轨…' : `正在离线渲染「${label}」与淡入淡出音轨…`,
    };
  });

  /**
   * 在系统文件管理器中定位并高亮刚导出的 MP4 文件
   */
  const handleRevealExportedFile = (outputPath: string): void => {
    void window.electronAPI?.export.revealFile(outputPath);
  };

  return {
    exportAudioSummary,
    handleRevealExportedFile,
    isExportDialogOpen,
    exportStatus,
    exportProgress,
    exportResult,
    exportErrorMessage,
    exportSuggestedFileName,
    handleOpenExportDialog,
    handleResetExportState,
    handleStartExport,
    handleCancelExport,
    disposeExportTask,
  };
};
