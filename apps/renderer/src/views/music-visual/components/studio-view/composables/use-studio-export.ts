import { computed, ref } from 'vue';
import type { ComputedRef, Ref } from 'vue';
import type { AudioTrimRange, MusicAudioFxPreset, MusicVisualProject, MusicVisualScene } from '@prism-reel/shared';

import type { WebAudioMusicPlayer } from '@/engine';
import type { ExportDialogStartPayload, ForegroundOverlayContext } from '@/types';
import { ExportCanceledError, runMusicVisualExport } from '@/utils';
import type { ExportProgressSnapshot, ExportRunResult, ExportTaskHandle } from '@/utils';

/**
 * 音乐视效制作页离线导出流程依赖集合
 */
export interface UseStudioExportDeps {
  activeProject: Ref<MusicVisualProject | null>;
  audioPlayer: WebAudioMusicPlayer;
  liveScene: Ref<MusicVisualScene>;
  liveTrackTitle: Ref<string>;
  editableTitle: Ref<string>;
  liveTrim: Ref<AudioTrimRange>;
  liveEnable8D: Ref<boolean>;
  liveAudioFxPreset: Ref<MusicAudioFxPreset>;
  liveAudioFxIntensity: Ref<number>;
  liveEffectivePlaybackRate: Ref<number>;
  hasRealAudioTrack: Ref<boolean>;
  analyzedDurationSec: Ref<number>;
  clipBounds: ComputedRef<{ durationSec: number; trimStartSec: number; trimEndSec: number }>;
  isPlaying: Ref<boolean>;
  pausePreviewBeforeExport: () => void;
  buildForegroundOverlay: () => ForegroundOverlayContext;
  cloneSceneDraft: (scene: MusicVisualScene) => MusicVisualScene;
  flushPendingSave: () => Promise<void>;
}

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
    const overlaySnapshot = deps.buildForegroundOverlay();
    const seq = ++activeExportSeq;

    const handle = runMusicVisualExport({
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

  return {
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
