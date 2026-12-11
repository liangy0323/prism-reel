import { equalDirectorDraftValue, getMusicDirectorAudioSnapshot } from '@prism-reel/shared';
import { useHotkeys } from '@/composables/use-hotkeys';

import {
  DEFAULT_AUDIO_FX_INTENSITY,
  DEFAULT_AUDIO_TRIM_RANGE,
  DEFAULT_LYRIC_SCALE,
  DEFAULT_SLOWED_PLAYBACK_RATE,
  MUSIC_AUDIO_ACCEPT_RULES,
} from '@prism-reel/shared';
import type { MusicAudioFxPreset, MusicVisualProject } from '@prism-reel/shared';
import {
  disposeAudioAnalysisWorker,
  evaluateStoryboardAtTime,
  loadThreeModule,
  sceneUsesThree,
  resolveEffectiveClipBounds,
} from '@/engine';
import { useModelStore, useMusicVisualStore, useSettingsStore } from '@/stores';
import { buildAmbientPreviewStyle, formatTimecode } from '../../../utils/format-helpers';
import { useStudioAudioImport } from './use-studio-audio-import';
import { useStudioBackgroundAssets } from './use-studio-background-assets';
import { useStudioExport } from './use-studio-export';
import { useStudioDraft } from './use-studio-draft';
import { useStudioDock } from './use-studio-dock';
import { useStudioPlayback } from './use-studio-playback';
import { useStudioPersistence } from './use-studio-persistence';
import { useStudioTemplate } from './use-studio-template';
import { useStudioSceneEditing } from './use-studio-scene-editing';
import { useStudioCoverStoryboard } from './use-studio-cover-storyboard';
import { useStudioDirector } from './use-studio-director';
import { matchesRestoredDirectorScene } from './music-director-tools';

/**
 * 组装音乐视效制作会话。共享项目状态由本层管理，播放、导演、封面与分镜各自管理异步生命周期。
 *
 * @returns 制作页面模板使用的状态和操作入口。
 */
export const useMusicStudio = () => {
  const SUPPORTED_AUDIO_EXT_REGEX = /\.(mp3|wav|flac|m4a|aac|ogg)$/i;

  const musicVisualStore = useMusicVisualStore();
  const { activeProject, saveStatus, errorMessage } = storeToRefs(musicVisualStore);
  const { consumePendingAudioFile, consumePendingDirectorPrompt, exitStudio } = musicVisualStore;
  const { saveStatusLabel, flushPendingSave, scheduleDebouncedSave, commitProjectPatchNow, commitDirectorTurn } =
    useStudioPersistence();

  const modelStore = useModelStore();
  const { modelList, activeModel } = storeToRefs(modelStore);
  const { loadModels } = modelStore;

  const settingsStore = useSettingsStore();
  const { isOpen: isSettingsOpen } = storeToRefs(settingsStore);
  const { openSettings } = settingsStore;

  const bgCanvasRef = useTemplateRef<HTMLCanvasElement>('bgCanvasRef');
  const fgCanvasRef = useTemplateRef<HTMLCanvasElement>('fgCanvasRef');
  const studioAudioInputRef = useTemplateRef<HTMLInputElement>('studioAudioInputRef');
  const dockRef = useTemplateRef<HTMLDivElement>('dockRef');
  const storyboardRibbonRef = useTemplateRef<HTMLDivElement>('storyboardRibbonRef');

  const aspectRatioOptions = [
    { value: '16:9', label: '16:9' },
    { value: '9:16', label: '9:16' },
    { value: '1:1', label: '1:1' },
  ] as const;
  const audioInputAccept = MUSIC_AUDIO_ACCEPT_RULES.join(',');

  const dock = useStudioDock();
  const { activePopover, isAiEnhanceDrawerOpen, isPeekingFromDrawer, closePopover } = dock;

  const directorBaseFeedback = ref('');
  const isStageDragOver = ref(false);

  const { cloneSceneDraft, ...draft } = useStudioDraft();
  const {
    editableTitle,
    liveScene,
    livePostFx,
    liveCover,
    activeStoryboardSectionId,
    hasFirstFrameRendered,
    liveLyrics,
    liveTrackTitle,
    liveArtist,
    liveAudioFxPreset,
    liveAudioFxIntensity,
    livePlaybackRate,
    liveEnable8D,
    liveEffectivePlaybackRate,
    activeAudioFxMeta,
    liveTrim,
    hasRealAudioTrack,
    isAudioMuted,
    isAnalyzingAudio,
    audioAnalysisError,
    analyzedDurationSec,
    analyzedBpm,
    waveformPeaks,
    isResolvingLyrics,
    lyricStatusMessage,
    clipBounds,
    hasActiveLyrics,
  } = draft;

  const aiEnhanceDockTag = computed<string>(() => {
    if (liveAudioFxPreset.value === '8d-orbit') {
      return `8D ${panReadout.value}`;
    }
    if (liveAudioFxPreset.value === 'slowed-reverb') {
      return `${liveEffectivePlaybackRate.value.toFixed(2)}x`;
    }
    if (liveAudioFxPreset.value !== 'off') {
      return activeAudioFxMeta.value.shortLabel;
    }
    if (hasActiveStoryboard.value) {
      return `${liveStoryboard.value.sections.length}段分镜`;
    }
    if (liveCover.value.enabled) {
      return '封面';
    }
    if (livePostFx.value.preset === 'live-punch') {
      return '高能';
    }
    if (livePostFx.value.preset === 'cinema') {
      return '胶片';
    }
    return '';
  });
  let stageDragDepth = 0;

  const { isTemplateDialogOpen, openTemplateDialog, ...templateView } = useStudioTemplate(
    liveScene,
    liveEnable8D,
    cloneSceneDraft,
    (scene) => backgroundAssets.getBackgroundImageForScene(scene)
  );

  const playback = useStudioPlayback({
    liveTrackTitle,
    editableTitle,
    activeProject,
    liveArtist,
    liveScene,
    liveEnable8D,
    activeAudioFxMeta,
    liveLyrics,
    liveCover,
    get loadedCoverImage() {
      return coverStoryboard.loadedCoverImage;
    },
    getBackgroundImageForScene: (scene) => backgroundAssets.getBackgroundImageForScene(scene),
    liveTrim,
    activeStoryboardSectionId,
    cloneSceneDraft,
    clipBounds,
    liveEffectivePlaybackRate,
    bgCanvasRef,
    fgCanvasRef,
    hasFirstFrameRendered,
    isAnalyzingAudio,
    audioAnalysisError,
    isAudioMuted,
    commitProjectPatchNow,
    analyzedDurationSec,
    liveAudioFxPreset,
    liveAudioFxIntensity,
    livePlaybackRate,
    scheduleDebouncedSave,
  });
  const {
    isPlaying,
    isWebGLSupported,
    displayTimeSec,
    panReadout,
    audioPlayer,
    buildForegroundOverlay,
    resolveAudioFrameAt,
    stopTransitionLoop,
    renderStageAt,
    startShaderTransition,
    stopPlaybackLoop,
    tickPlayback,
    initStageEngine,
    requestStaticRedraw,
    handleTogglePlayback,
    handleToggleMute,
    handleSeekTo,
    handleLiveTrimChange,
    handleCommitTrim,
    handleSelectAudioFxPreset,
    handleUpdateAudioFxIntensity,
    handleUpdateAudioPlaybackRate,
  } = playback;

  const backgroundAssets = useStudioBackgroundAssets({
    activeProject,
    liveScene,
    requestStaticRedraw,
  });

  const coverStoryboard = useStudioCoverStoryboard({
    getBackgroundImageForScene: backgroundAssets.getBackgroundImageForScene,
    projectImageAssets: backgroundAssets.projectImageAssets,
    syncBackgroundImageCache: backgroundAssets.syncBackgroundImageCache,
    liveCover,
    activeStoryboardSectionId,
    liveScene,
    requestStaticRedraw,
    get stageEngine() {
      return playback.stageEngine;
    },
    get previewTimeSec() {
      return playback.previewTimeSec;
    },
    resolveAudioFrameAt,
    buildForegroundOverlay,
    hasActiveLyrics,
    resolveReadyModelProfile: (modelId) => resolveReadyModelProfile(modelId),
    cloneSceneDraft,
    buildAgentAudioContext: () => buildAgentAudioContext(),
    hasRealAudioTrack,
    hasFirstFrameRendered,
    activeProject,
    liveTrackTitle,
    liveArtist,
    analyzedDurationSec,
    commitProjectPatchNow,
    scheduleDebouncedSave,
    audioPlayer,
    liveTrim,
    liveLyrics,
    loadModels,
    renderStageAt,
    isPlaying,
    directorBaseFeedback,
    handleSeekTo,
    activePopover,
    isAiEnhanceDrawerOpen,
  });
  const {
    liveStoryboard,
    hasActiveStoryboard,
    activeStoryboardSection,
    activeStoryboardSummary,
    isPlanningStoryboard,
    storyboardStatusMessage,
    isResolvingCover,
    coverStatusMessage,
    coverCandidates,
    syncCoverImageCache,
    handleEnableSmartCover,
    handleDisableCover,
    handleRecomputeCoverPlacement,
    handleSelectCoverStyle,
    handleSelectCoverAnchor,
    handleUpdateCoverScale,
    handleSelectCoverCandidate,
    handleSearchCover,
    handleUploadCustomCover,
    handleApplyCoverPalette,
    handleGenerateStoryboard,
    handleDisableStoryboard,
    handleResumeStoryboard,
    handleSeekStoryboardSection,
    handleCycleStoryboardTransition,
    handleOpenStoryboardControl,
  } = coverStoryboard;

  const director = useStudioDirector({
    readAudioDraft: playback.readAudioDraft,
    applyAudioDraft: playback.applyAudioDraft,
    waveformPeaks,
    prepareStudioCover: coverStoryboard.prepareStudioCover,
    prepareStudioStoryboard: coverStoryboard.prepareStudioStoryboard,
    isSettingsOpen,
    activeProject,
    cloneSceneDraft,
    modelList,
    activeModel,
    liveLyrics,
    liveTrackTitle,
    liveArtist,
    analyzedDurationSec,
    analyzedBpm,
    liveEnable8D,
    liveScene,
    get stageEngine() {
      return playback.stageEngine;
    },
    hasActiveStoryboard,
    activeStoryboardSection,
    directorBaseFeedback,
    startShaderTransition,
    commitProjectPatchNow,
    commitDirectorTurn,
    openSettings,
    importAudioFileToStudio: (file) => importAudioFileToStudio(file),
    loadModels,
    syncCoverImageCache,
    hasRealAudioTrack,
    getPendingAudioReady: () => getPendingAudioReady(),
    readStoryboardContext: () => {
      const timeSec = playback.previewTimeSec;
      const frame = evaluateStoryboardAtTime(liveScene.value, timeSec);
      if (!frame.activeSection) return undefined;
      const { shaderId, backgroundImage } = frame.activeScene;
      return {
        timeSec,
        sectionLabel: frame.activeSection.label,
        shaderId,
        imageFileName: shaderId === 'image-backdrop' ? backgroundImage?.fileName : undefined,
      };
    },
    projectImageAssets: backgroundAssets.projectImageAssets,
    getBackgroundImageForScene: (scene) => backgroundAssets.getBackgroundImageForScene(scene),
    importImageAttachmentToProject: backgroundAssets.importImageAttachmentToProject,
    syncBackgroundImageCache: backgroundAssets.syncBackgroundImageCache,
  });
  const {
    directorProgressSteps,
    directorMessages,
    messageImageSuggestions,
    applyingSuggestionId,
    activeVersionId,
    isDirectorGenerating,
    directorStreamingReasoning,
    directorStreamingText,
    directorErrorMessage,
    directorErrorNeedsModelConfig,
    loadDirectorHistoryForProject,
    resolveReadyModelProfile,
    buildAgentAudioContext,
    pendingStoryboardIds,
    handleApplyPendingStoryboard,
    handleDirectorSubmit,
    handleApplySuggestedImage,
    handleStopDirector,
    handleRestoreVersion,
    handleClearDirectorHistory,
    handleOpenModelSettings,
  } = director;

  const {
    importAudioFileToStudio,
    hydrateAudioForProject,
    getPendingAudioReady,
    runAutoResolveLyrics,
    invalidateAllAudioWork,
  } = useStudioAudioImport({
    activeProject,
    audioPlayer,
    liveScene,
    liveLyrics,
    liveTrackTitle,
    liveArtist,
    liveTrim,
    liveEnable8D,
    liveAudioFxPreset,
    liveAudioFxIntensity,
    livePlaybackRate,
    liveEffectivePlaybackRate,
    isPlaying,
    isAudioMuted,
    hasRealAudioTrack,
    isAnalyzingAudio,
    audioAnalysisError,
    analyzedDurationSec,
    analyzedBpm,
    waveformPeaks,
    isResolvingLyrics,
    lyricStatusMessage,
    activeStoryboardSectionId,
    storyboardStatusMessage,
    getWantAutoPlayAfterLoad: () => playback.wantAutoPlayAfterLoad,
    setWantAutoPlayAfterLoad: (value) => {
      playback.wantAutoPlayAfterLoad = value;
    },
    stopPlaybackLoop,
    startPlaybackLoop: () => {
      playback.lastFrameTimestamp = 0;
      playback.lastUiSyncTimestamp = 0;
      if (playback.rafId === 0) {
        playback.rafId = requestAnimationFrame(tickPlayback);
      }
    },
    syncPreviewPosition: (timeSec, animated) => {
      playback.previewTimeSec = timeSec;
      displayTimeSec.value = timeSec;
      renderStageAt(playback.previewTimeSec, animated);
    },
    requestStaticRedraw,
    cloneSceneDraft,
    commitProjectPatchNow,
    consumePendingAudioFile,
    invalidatePendingStoryboard: () => {
      coverStoryboard.storyboardPlanSeq += 1;
      isPlanningStoryboard.value = false;
    },
  });

  /**
   * 根据打开的项目记录初始化全部本地实时渲染草稿
   */
  const hydrateDraftFromProject = (project: MusicVisualProject): void => {
    liveScene.value = cloneSceneDraft(project.scene);
    liveLyrics.value = project.lyrics.map((item) => ({ ...item }));
    editableTitle.value = project.name;
    liveTrackTitle.value = project.audio?.trackTitle || project.name;
    liveArtist.value = project.audio?.artist || '';
    coverCandidates.value = [];
    coverStatusMessage.value = '';
    isResolvingCover.value = false;
    coverStoryboard.coverResolveSeq += 1;
    isPlanningStoryboard.value = false;
    storyboardStatusMessage.value = '';
    coverStoryboard.storyboardPlanSeq += 1;
    void syncCoverImageCache(project.scene.cover?.enabled ? project.scene.cover.dataUrl : '');
    const resolvedFxPreset: MusicAudioFxPreset = project.audio
      ? (project.audio.fxPreset ?? (project.audio.enable8D ? '8d-orbit' : 'off'))
      : '8d-orbit';
    liveAudioFxPreset.value = resolvedFxPreset;
    liveAudioFxIntensity.value = project.audio?.fxIntensity ?? DEFAULT_AUDIO_FX_INTENSITY;
    livePlaybackRate.value =
      resolvedFxPreset === 'slowed-reverb'
        ? (project.audio?.playbackRate ?? DEFAULT_SLOWED_PLAYBACK_RATE)
        : DEFAULT_SLOWED_PLAYBACK_RATE;
    audioPlayer.setAudioFx({
      preset: liveAudioFxPreset.value,
      intensity: liveAudioFxIntensity.value,
      playbackRate: livePlaybackRate.value,
      panSpeedHz: project.audio?.panSpeedHz ?? 0.16,
      reverbMix: project.audio?.reverbMix ?? 0.28,
    });
    liveTrim.value = project.audio ? { ...project.audio.trim } : { ...DEFAULT_AUDIO_TRIM_RANGE };

    const bounds = resolveEffectiveClipBounds(project.audio?.durationSec, liveTrim.value);
    playback.previewTimeSec = project.audio
      ? bounds.trimStartSec
      : Math.min(bounds.trimEndSec, Math.max(bounds.trimStartSec, 7.4));
    displayTimeSec.value = playback.previewTimeSec;
    activeStoryboardSectionId.value =
      evaluateStoryboardAtTime(liveScene.value, playback.previewTimeSec).activeSection?.id ?? null;
  };

  /**
   * 收起编辑面板并打开独立的个人模板保存弹窗。
   */
  const handleOpenTemplateDialog = (): void => {
    if (!activeProject.value) return;
    closePopover();
    isPeekingFromDrawer.value = false;
    isAiEnhanceDrawerOpen.value = false;
    openTemplateDialog();
  };

  /**
   * 响应画布区域音频拖拽悬停与松开导入
   */
  const handleStageDragEnter = (event: DragEvent): void => {
    if (!event.dataTransfer?.types.includes('Files')) {
      return;
    }
    stageDragDepth += 1;
    isStageDragOver.value = true;
  };

  const handleStageDragOver = (event: DragEvent): void => {
    if (event.dataTransfer) {
      event.dataTransfer.dropEffect = 'copy';
    }
  };

  const handleStageDragLeave = (): void => {
    stageDragDepth = Math.max(0, stageDragDepth - 1);
    if (stageDragDepth === 0) {
      isStageDragOver.value = false;
    }
  };

  const handleStageDrop = async (event: DragEvent): Promise<void> => {
    stageDragDepth = 0;
    isStageDragOver.value = false;
    const file = event.dataTransfer?.files?.[0];
    if (!file) {
      return;
    }
    if (!file.type.startsWith('audio/') && !SUPPORTED_AUDIO_EXT_REGEX.test(file.name)) {
      audioAnalysisError.value = '请拖入 MP3 / WAV / FLAC / M4A / AAC / OGG 音频文件';
      return;
    }
    await importAudioFileToStudio(file);
  };

  /**
   * 返回音乐视效起始页，退回前先暂停真实音轨并刷新所有未落盘微调变更
   */
  const handleBackToStart = async (): Promise<void> => {
    closePopover();
    isAiEnhanceDrawerOpen.value = false;
    isPlaying.value = false;
    audioPlayer.pause();
    stopPlaybackLoop();
    stopTransitionLoop();
    await flushPendingSave();
    exitStudio();
  };

  /**
   * 触发制作页音频替换选择器
   */
  const handleTriggerAudioPick = (): void => {
    studioAudioInputRef.value?.click();
  };

  /**
   * 为当前项目绑定或替换本地音频文件并启动 Web Worker 分析与自动歌词解析
   */
  const handleStudioAudioChange = async (event: Event): Promise<void> => {
    const input = event.target as HTMLInputElement | null;
    const file = input?.files?.[0];
    if (!file) {
      return;
    }
    try {
      await importAudioFileToStudio(file);
    } finally {
      if (input) {
        input.value = '';
      }
    }
  };

  /**
   * 在歌词弹层手动触发一次三级自动歌词匹配
   */
  const handleManualAutoMatchLyrics = (): void => {
    const current = activeProject.value;
    if (!current) {
      return;
    }
    void runAutoResolveLyrics({
      localPath: current.audio?.localPath ?? null,
      trackTitle: liveTrackTitle.value || current.name,
      artist: liveArtist.value,
      durationSec: analyzedDurationSec.value || current.audio?.durationSec || 0,
      overwriteExisting: true,
    });
  };

  const sceneEditing = useStudioSceneEditing({
    activeProject,
    editableTitle,
    liveTrackTitle,
    liveArtist,
    liveScene,
    liveTrim,
    liveEnable8D,
    liveLyrics,
    activeVersionId,
    getBackgroundImageForScene: (scene) => backgroundAssets.getBackgroundImageForScene(scene),
    hasActiveLyrics,
    hasActiveStoryboard,
    activeStoryboardSection,
    directorBaseFeedback,
    cloneSceneDraft,
    startShaderTransition,
    requestStaticRedraw,
    scheduleDebouncedSave,
    commitProjectPatchNow,
  });

  const studioExport = useStudioExport({
    activeProject,
    audioPlayer,
    liveScene,
    liveTrackTitle,
    editableTitle,
    liveTrim,
    liveEnable8D,
    liveAudioFxPreset,
    liveAudioFxIntensity,
    liveEffectivePlaybackRate,
    hasRealAudioTrack,
    analyzedDurationSec,
    clipBounds,
    isPlaying,
    pausePreviewBeforeExport: () => {
      if (isPlaying.value) {
        audioPlayer.pause();
        isPlaying.value = false;
        stopPlaybackLoop();
      }
      stopTransitionLoop();
      closePopover();
      isPeekingFromDrawer.value = false;
      isAiEnhanceDrawerOpen.value = false;
    },
    buildForegroundOverlay,
    cloneSceneDraft,
    flushPendingSave,
  });
  const { isExportDialogOpen, disposeExportTask, ...exportView } = studioExport;

  useHotkeys(
    {
      Space: () => {
        void handleTogglePlayback();
      },
    },
    () =>
      !isTemplateDialogOpen.value &&
      !isSettingsOpen.value &&
      !isExportDialogOpen.value &&
      !document.querySelector('[aria-modal="true"]')
  );

  watch(
    () => activeProject.value?.id,
    () => {
      const project = activeProject.value;
      if (!project) {
        return;
      }
      const pendingPrompt = consumePendingDirectorPrompt();
      stopTransitionLoop();
      director.resetDirectorSession();
      hydrateDraftFromProject(project);
      invalidateAllAudioWork();
      const audioReady = hydrateAudioForProject(project);
      const assetsReady = backgroundAssets.hydrateBackgroundAssetsForProject(project);
      const historyReady = loadDirectorHistoryForProject(project.id);
      const rendererReady = sceneUsesThree(project.scene)
        ? loadThreeModule().catch(() => {
            if (activeProject.value?.id === project.id)
              directorErrorMessage.value = '3D 舞台加载失败，可重开项目重试。';
          })
        : null;
      void nextTick(async () => {
        if (rendererReady) await rendererReady;
        if (activeProject.value?.id !== project.id) return;
        if (!playback.stageEngine) {
          initStageEngine();
        } else {
          requestStaticRedraw();
        }

        if (!pendingPrompt) {
          return;
        }
        await Promise.all([historyReady, assetsReady, audioReady]);
        if (activeProject.value?.id !== project.id) {
          return;
        }
        void handleDirectorSubmit({
          prompt: pendingPrompt.prompt,
          modelId: pendingPrompt.modelId,
          attachments: pendingPrompt.attachments ?? [],
        });
      });
    },
    { immediate: true }
  );

  onMounted(() => {
    if (!sceneUsesThree(liveScene.value)) initStageEngine();
  });

  onBeforeUnmount(() => {
    disposeExportTask();
    invalidateAllAudioWork();
    stopPlaybackLoop();
    stopTransitionLoop();
    coverStoryboard.coverResolveSeq += 1;
    coverStoryboard.coverDecodeSeq += 1;
    coverStoryboard.storyboardPlanSeq += 1;
    coverStoryboard.loadedCoverImage = null;
    coverStoryboard.loadedCoverDataUrl = '';
    backgroundAssets.disposeBackgroundAssets();
    audioPlayer.dispose();
    disposeAudioAnalysisWorker();
    playback.stageEngine?.dispose();
    playback.stageEngine = null;
  });
  return {
    ...draft,
    ...dock,
    ...sceneEditing,
    ...exportView,
    ...templateView,
    DEFAULT_LYRIC_SCALE,
    activeProject,
    activeStoryboardSummary,
    activeVersionId: computed(() => {
      const message = directorMessages.value.find((item) => item.id === activeVersionId.value);
      if (!message?.sceneSnapshot || !matchesRestoredDirectorScene(message.sceneSnapshot, liveScene.value)) return null;
      if (
        message.audioSnapshot &&
        !equalDirectorDraftValue(message.audioSnapshot, getMusicDirectorAudioSnapshot(playback.readAudioDraft()))
      )
        return null;
      return message.id;
    }),
    aiEnhanceDockTag,
    aspectRatioOptions,
    audioInputAccept,
    bgCanvasRef,
    buildAmbientPreviewStyle,
    coverCandidates,
    coverStatusMessage,

    directorBaseFeedback,
    directorErrorMessage,
    directorErrorNeedsModelConfig,
    directorProgressSteps,
    directorMessages,
    messageImageSuggestions,
    applyingSuggestionId,
    directorStreamingReasoning,
    directorStreamingText,
    displayTimeSec,
    dockRef,
    errorMessage,
    fgCanvasRef,
    formatTimecode,
    handleApplyCoverPalette,
    handleBackToStart,
    handleClearDirectorHistory,
    handleCommitTrim,
    handleCycleStoryboardTransition,
    pendingStoryboardIds,
    handleApplyPendingStoryboard,
    handleDirectorSubmit,
    handleApplySuggestedImage,
    handleDisableCover,
    handleDisableStoryboard,
    handleResumeStoryboard,
    handleEnableSmartCover,
    handleGenerateStoryboard,
    handleLiveTrimChange,
    handleManualAutoMatchLyrics,
    handleOpenModelSettings,
    handleOpenStoryboardControl,
    handleOpenTemplateDialog,
    handleRecomputeCoverPlacement,
    handleRestoreVersion,
    handleSearchCover,
    handleSeekStoryboardSection,
    handleSeekTo,
    handleSelectAudioFxPreset,
    handleSelectCoverAnchor,
    handleSelectCoverCandidate,
    handleSelectCoverStyle,
    handleStageDragEnter,
    handleStageDragLeave,
    handleStageDragOver,
    handleStageDrop,
    handleStopDirector,
    handleStudioAudioChange,
    handleToggleMute,
    handleTogglePlayback,
    handleTriggerAudioPick,
    handleUpdateAudioFxIntensity,
    handleUpdateAudioPlaybackRate,
    handleUpdateCoverScale,
    handleUploadCustomCover,
    hasActiveStoryboard,
    isDirectorGenerating,
    isExportDialogOpen,
    isPlanningStoryboard,
    isPlaying,
    isResolvingCover,
    isStageDragOver,
    isTemplateDialogOpen,
    isWebGLSupported,

    liveStoryboard,
    panReadout,

    saveStatus,
    saveStatusLabel,
    storyboardRibbonRef,
    storyboardStatusMessage,
    studioAudioInputRef,
  };
};
