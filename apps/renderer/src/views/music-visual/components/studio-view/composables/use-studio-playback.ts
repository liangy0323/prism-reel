import { DEFAULT_AUDIO_FX_INTENSITY, DEFAULT_SLOWED_PLAYBACK_RATE } from '@prism-reel/shared';
import type {
  AudioTrimRange,
  MusicAudioFxPreset,
  MusicTransitionStyle,
  MusicVisualAudioMeta,
  MusicVisualScene,
} from '@prism-reel/shared';
import {
  evaluateStoryboardAtTime,
  MusicVisualEngine,
  resolveEffectivePlaybackRate,
  sampleSyntheticAudioFrame,
  WebAudioMusicPlayer,
} from '@/engine';
import type { ActiveShaderTransition, EngineAudioFrame, ForegroundOverlayContext, ShaderTransitionSpec } from '@/types';
import { getAudioFxPresetMeta } from '../../../utils/format-helpers';
import type { StudioPlaybackInputs } from '@/types';

import { applyStudioAudioFx } from './studio-media-tools';

/**
 * 持有舞台渲染器、音频播放器和逐帧时钟。仅在设定间隔将播放快照同步到界面。
 *
 * @param inputs 当前工坊的共享状态及跨模块操作。
 * @returns 项目生命周期与界面所用的状态和事件处理入口。
 */
export const useStudioPlayback = (inputs: StudioPlaybackInputs) => {
  /**
   * 60fps 帧循环回传给 UI 时间轴与声像标签的最小节流间隔（~12.5fps）
   */
  const UI_SYNC_INTERVAL_MS = 80;
  const isPlaying = ref(false);
  const isWebGLSupported = ref(true);
  const displayTimeSec = ref(7.4);
  const panReadout = ref('L·R');

  /**
   * 切景与 AI 版本恢复的双着色器 GPU 平滑转场时长（毫秒）
   */
  const SHADER_TRANSITION_DURATION_MS = 650;

  let stageEngine: MusicVisualEngine | null = null;
  const audioPlayer = new WebAudioMusicPlayer();
  let rafId = 0;
  let transitionRafId = 0;
  let activeShaderTransition: ActiveShaderTransition | null = null;
  let lastFrameTimestamp = 0;
  let lastUiSyncTimestamp = 0;
  let previewTimeSec = 7.4;
  let wantAutoPlayAfterLoad = false;
  let isStartingAudioSync = false;

  /**
   * 将实时声像数值格式化为紧凑左右方位读数
   */
  const formatPanIndicator = (enable8D: boolean, pan: number): string => {
    if (!enable8D) {
      return 'OFF';
    }
    if (pan < -0.24) {
      return '◀ L';
    }
    if (pan > 0.24) {
      return 'R ▶';
    }
    return 'L·R';
  };

  /**
   * 按指定场景快照（默认当前 `liveScene`）组装帧渲染上下文（纯普通对象，零响应式代理）
   */
  const buildForegroundOverlay = (
    targetScene: MusicVisualScene = inputs.liveScene.value
  ): ForegroundOverlayContext => ({
    trackTitle:
      inputs.liveTrackTitle.value || inputs.editableTitle.value || inputs.activeProject.value?.name || '未命名音乐视效',
    artist: inputs.liveArtist.value,
    channelWatermark: targetScene.channelWatermark,
    enable8D: inputs.liveEnable8D.value,
    audioFxLabel: inputs.activeAudioFxMeta.value.overlayTag,
    lyrics: inputs.liveLyrics.value,
    coverImage: targetScene.cover?.enabled ? inputs.loadedCoverImage : null,
    backgroundImage: targetScene.shaderId === 'image-backdrop' ? inputs.getBackgroundImageForScene(targetScene) : null,
  });

  /**
   * 获取当前时刻对应的音画特征帧（已载入真实音频时读取真 FFT/鼓点，否则回退确定性合成音频）
   */
  const resolveAudioFrameAt = (timeSec: number, animated: boolean): EngineAudioFrame => {
    if (audioPlayer.hasLoadedTrack) {
      const realFrame = audioPlayer.sampleFrame(timeSec, animated);
      if (realFrame) {
        return realFrame;
      }
    }

    const audio = inputs.activeProject.value?.audio;
    return sampleSyntheticAudioFrame(timeSec, {
      enable8D: inputs.liveEnable8D.value,
      panSpeedHz: audio?.panSpeedHz,
      durationSec: audio?.durationSec,
      trim: inputs.liveTrim.value,
      animated,
    });
  };

  /**
   * 停止独立的暂停态转场补帧循环并清空转场状态
   */
  const stopTransitionLoop = (): void => {
    if (transitionRafId !== 0) {
      cancelAnimationFrame(transitionRafId);
      transitionRafId = 0;
    }
    activeShaderTransition = null;
  };

  /**
   * 读取当前时刻进行中的双着色器转场描述符（完成后自动释放，零残留开销）
   */
  const resolveCurrentShaderTransition = (nowMs: number): ShaderTransitionSpec | null => {
    if (!activeShaderTransition) {
      return null;
    }
    const elapsed = nowMs - activeShaderTransition.startedAt;
    const progress = Math.min(1, Math.max(0, elapsed / activeShaderTransition.durationMs));
    if (progress >= 1) {
      activeShaderTransition = null;
      return null;
    }
    return {
      fromScene: activeShaderTransition.fromScene,
      progress,
      style: activeShaderTransition.style,
      fromBackgroundImage:
        activeShaderTransition.fromScene.shaderId === 'image-backdrop'
          ? inputs.getBackgroundImageForScene(activeShaderTransition.fromScene)
          : null,
    };
  };

  /**
   * 按确定性时间点绘制双层舞台画面（WebGL2 背景 + HiDPI Canvas 2D 前景）
   */
  const renderStageAt = (timeSec: number, animated: boolean): void => {
    if (!stageEngine) {
      return;
    }

    const audioFrame = resolveAudioFrameAt(timeSec, animated);
    const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
    const sbFrame = evaluateStoryboardAtTime(inputs.liveScene.value, timeSec);
    const transition = sbFrame.transition
      ? {
          ...sbFrame.transition,
          fromBackgroundImage: inputs.getBackgroundImageForScene(sbFrame.transition.fromScene),
        }
      : resolveCurrentShaderTransition(performance.now());
    stageEngine.renderAt(
      timeSec,
      audioFrame,
      sbFrame.activeScene,
      buildForegroundOverlay(sbFrame.activeScene),
      dpr,
      transition
    );
    if (!animated) {
      panReadout.value = formatPanIndicator(inputs.liveEnable8D.value, audioFrame.pan);
      inputs.activeStoryboardSectionId.value = sbFrame.activeSection?.id ?? null;
    }
  };

  /**
   * 启动一次短时双着色器 GPU 交叉溶解/闪切转场（暂停态自动走轻量化补帧，结束后零空转）
   */
  const startShaderTransition = (fromScene: MusicVisualScene, style: MusicTransitionStyle = 'crossfade'): void => {
    if (!stageEngine?.isWebGLSupported) {
      requestStaticRedraw();
      return;
    }

    if (transitionRafId !== 0) {
      cancelAnimationFrame(transitionRafId);
      transitionRafId = 0;
    }

    activeShaderTransition = {
      fromScene: inputs.cloneSceneDraft(fromScene),
      startedAt: performance.now(),
      durationMs: SHADER_TRANSITION_DURATION_MS,
      style,
    };

    if (isPlaying.value) {
      return;
    }

    const tickTransition = (): void => {
      transitionRafId = 0;
      if (isPlaying.value) {
        return;
      }
      renderStageAt(previewTimeSec, false);
      if (activeShaderTransition) {
        transitionRafId = requestAnimationFrame(tickTransition);
      }
    };

    transitionRafId = requestAnimationFrame(tickTransition);
  };

  /**
   * 停止实时预览循环，静态停留时零 GPU 空转
   */
  const stopPlaybackLoop = (): void => {
    if (rafId !== 0) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
    lastFrameTimestamp = 0;
    lastUiSyncTimestamp = 0;
  };

  /**
   * 60fps 非响应式渲染循环，仅按 ~12fps 节流回传时间码与 8D 方位到 Vue UI
   */
  const tickPlayback = (timestamp: number): void => {
    if (!isPlaying.value) {
      stopPlaybackLoop();
      return;
    }

    if (audioPlayer.hasLoadedTrack && audioPlayer.isPlaying) {
      previewTimeSec = audioPlayer.getCurrentTime();
    } else {
      // 兜底防失声：若用户处于播放态且真实音轨刚刚加载就绪，立即同步拉起真实音轨。
      if (audioPlayer.hasLoadedTrack && !audioPlayer.isPlaying && !isStartingAudioSync) {
        isStartingAudioSync = true;
        void audioPlayer
          .play(previewTimeSec)
          .catch(() => false)
          .finally(() => {
            isStartingAudioSync = false;
          });
      }
      if (lastFrameTimestamp === 0) {
        lastFrameTimestamp = timestamp;
      }
      const deltaSec = Math.min((timestamp - lastFrameTimestamp) / 1000, 0.05);
      lastFrameTimestamp = timestamp;

      const bounds = inputs.clipBounds.value;
      previewTimeSec += deltaSec * inputs.liveEffectivePlaybackRate.value;
      if (previewTimeSec >= bounds.trimEndSec || previewTimeSec < bounds.trimStartSec) {
        previewTimeSec = bounds.trimStartSec;
      }
    }

    const audioFrame = resolveAudioFrameAt(previewTimeSec, true);
    const sbFrame = evaluateStoryboardAtTime(inputs.liveScene.value, previewTimeSec);
    if (stageEngine) {
      const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
      const transition = sbFrame.transition
        ? {
            ...sbFrame.transition,
            fromBackgroundImage: inputs.getBackgroundImageForScene(sbFrame.transition.fromScene),
          }
        : resolveCurrentShaderTransition(performance.now());
      stageEngine.renderAt(
        previewTimeSec,
        audioFrame,
        sbFrame.activeScene,
        buildForegroundOverlay(sbFrame.activeScene),
        dpr,
        transition
      );
    }

    if (timestamp - lastUiSyncTimestamp >= UI_SYNC_INTERVAL_MS) {
      lastUiSyncTimestamp = timestamp;
      displayTimeSec.value = previewTimeSec;
      panReadout.value = formatPanIndicator(inputs.liveEnable8D.value, audioFrame.pan);
      inputs.activeStoryboardSectionId.value = sbFrame.activeSection?.id ?? null;
    }

    rafId = requestAnimationFrame(tickPlayback);
  };

  /**
   * 初始化双层舞台渲染引擎并绘制确定性首帧
   */
  const initStageEngine = (): void => {
    const bgCanvas = inputs.bgCanvasRef.value;
    const fgCanvas = inputs.fgCanvasRef.value;
    if (!bgCanvas || !fgCanvas || stageEngine) {
      return;
    }

    stageEngine = new MusicVisualEngine(bgCanvas, fgCanvas, false);
    isWebGLSupported.value = stageEngine.isWebGLSupported;
    renderStageAt(previewTimeSec, false);
    inputs.hasFirstFrameRendered.value = true;
  };

  /**
   * 在非播放态触发单帧重绘，保证滑块、色板与歌词编辑即时呈现在画布上
   */
  const requestStaticRedraw = (): void => {
    if (!isPlaying.value) {
      renderStageAt(previewTimeSec, false);
    }
  };

  /**
   * 切换实时预览与真实音频播放/暂停状态
   */
  const handleTogglePlayback = async (): Promise<void> => {
    if (isPlaying.value) {
      wantAutoPlayAfterLoad = false;
      isPlaying.value = false;
      audioPlayer.pause();
      stopPlaybackLoop();
      if (audioPlayer.hasLoadedTrack) {
        previewTimeSec = audioPlayer.getCurrentTime();
      }
      displayTimeSec.value = previewTimeSec;
      renderStageAt(previewTimeSec, false);
      return;
    }

    if (inputs.isAnalyzingAudio.value && !audioPlayer.hasLoadedTrack) {
      // 若用户趁后台分析期间抢先点击播放，标记就绪后自动拉起真实音频。
      wantAutoPlayAfterLoad = true;
    }

    if (audioPlayer.hasLoadedTrack) {
      const started = await audioPlayer.play(previewTimeSec);
      if (!started) {
        inputs.audioAnalysisError.value = '音频上下文未能启动，请再点一次播放按钮';
      }
    }
    isPlaying.value = true;
    lastFrameTimestamp = 0;
    lastUiSyncTimestamp = 0;
    rafId = requestAnimationFrame(tickPlayback);
  };

  /**
   * 切换预览音频静音状态
   */
  const handleToggleMute = (): void => {
    inputs.isAudioMuted.value = !inputs.isAudioMuted.value;
    audioPlayer.setMuted(inputs.isAudioMuted.value);
  };

  /**
   * 精确跳转至指定时刻并同步更新真实音频播放头与双层舞台画布
   */
  const handleSeekTo = (nextSec: number): void => {
    const bounds = inputs.clipBounds.value;
    const clamped = Math.min(bounds.trimEndSec, Math.max(bounds.trimStartSec, nextSec));
    previewTimeSec = audioPlayer.hasLoadedTrack ? audioPlayer.seek(clamped) : clamped;
    displayTimeSec.value = previewTimeSec;
    renderStageAt(previewTimeSec, isPlaying.value);
  };

  /**
   * 实时响应波形裁剪拖拽（零延迟更新播放循环边界与画布进度）
   */
  const handleLiveTrimChange = (nextTrim: AudioTrimRange): void => {
    inputs.liveTrim.value = { ...nextTrim };
    audioPlayer.setTrimRange(nextTrim);
    requestStaticRedraw();
  };

  /**
   * 裁剪拖拽结束或套用快捷高潮预设后立即将裁剪区间落盘至 SQLite
   */
  const handleCommitTrim = async (nextTrim: AudioTrimRange): Promise<void> => {
    inputs.liveTrim.value = { ...nextTrim };
    audioPlayer.setTrimRange(nextTrim);
    const current = inputs.activeProject.value;
    if (!current?.audio) {
      return;
    }
    await inputs.commitProjectPatchNow({
      audio: {
        ...current.audio,
        durationSec: inputs.analyzedDurationSec.value || current.audio.durationSec,
        trim: { ...nextTrim },
        enable8D: inputs.liveEnable8D.value,
        fxPreset: inputs.liveAudioFxPreset.value,
        fxIntensity: inputs.liveAudioFxIntensity.value,
        playbackRate: inputs.liveEffectivePlaybackRate.value,
      },
    });
  };

  /**
   * 将当前多声场配置同步至实时播放器并持久化到当前项目的本地音频元数据
   */
  const syncAudioFxToPlayerAndStore = (immediate: boolean): void => {
    const currentAudio = inputs.activeProject.value?.audio;
    audioPlayer.setAudioFx({
      preset: inputs.liveAudioFxPreset.value,
      intensity: inputs.liveAudioFxIntensity.value,
      playbackRate: inputs.livePlaybackRate.value,
      panSpeedHz: currentAudio?.panSpeedHz ?? 0.16,
      reverbMix: currentAudio?.reverbMix ?? 0.28,
    });
    requestStaticRedraw();

    if (!currentAudio) {
      return;
    }

    const nextAudio: MusicVisualAudioMeta = {
      ...currentAudio,
      durationSec: inputs.analyzedDurationSec.value || currentAudio.durationSec,
      trim: { ...inputs.liveTrim.value },
      enable8D: inputs.liveEnable8D.value,
      fxPreset: inputs.liveAudioFxPreset.value,
      fxIntensity: inputs.liveAudioFxIntensity.value,
      playbackRate: inputs.liveEffectivePlaybackRate.value,
    };
    if (immediate) {
      void inputs.commitProjectPatchNow({ audio: nextAudio });
    } else {
      inputs.scheduleDebouncedSave({ audio: nextAudio });
    }
  };

  /**
   * 返回真实播放器对应的实时音轨草稿，包括尚在防抖队列中的编辑。
   */
  const readAudioDraft = (): MusicVisualAudioMeta | null => {
    const audio = inputs.activeProject.value?.audio;
    if (!audio || !audioPlayer.hasLoadedTrack) return null;
    return {
      ...audio,
      durationSec: inputs.analyzedDurationSec.value || audio.durationSec,
      trim: { ...inputs.liveTrim.value },
      enable8D: inputs.liveEnable8D.value,
      fxPreset: inputs.liveAudioFxPreset.value,
      fxIntensity: inputs.liveAudioFxIntensity.value,
      playbackRate: inputs.liveEffectivePlaybackRate.value,
    };
  };

  /**
   * 将已确认的音轨参数应用到播放控制与舞台预览。
   */
  const applyAudioDraft = (audio: MusicVisualAudioMeta): void => {
    const preset = audio.fxPreset ?? (audio.enable8D ? '8d-orbit' : 'off');
    inputs.liveAudioFxPreset.value = preset;
    inputs.liveAudioFxIntensity.value = audio.fxIntensity ?? DEFAULT_AUDIO_FX_INTENSITY;
    inputs.livePlaybackRate.value =
      preset === 'slowed-reverb'
        ? resolveEffectivePlaybackRate(preset, audio.playbackRate)
        : DEFAULT_SLOWED_PLAYBACK_RATE;
    inputs.liveTrim.value = { ...audio.trim };
    audioPlayer.setTrimRange(audio.trim);
    audioPlayer.setAudioFx({
      preset,
      intensity: inputs.liveAudioFxIntensity.value,
      playbackRate: inputs.livePlaybackRate.value,
      panSpeedHz: audio.panSpeedHz,
      reverbMix: audio.reverbMix,
    });
    requestStaticRedraw();
  };

  /**
   * 在「AI 增强」控制面板切换空间/氛围声场预设
   */
  const handleSelectAudioFxPreset = (preset: MusicAudioFxPreset): void => {
    if (inputs.liveAudioFxPreset.value === preset) {
      return;
    }
    const current = readAudioDraft();
    if (current) {
      const next = applyStudioAudioFx(current, {
        preset,
        ...(preset === 'slowed-reverb' ? { playbackRate: inputs.livePlaybackRate.value } : {}),
      });
      applyAudioDraft(next);
      void inputs.commitProjectPatchNow({ audio: next });
      return;
    }
    const meta = getAudioFxPresetMeta(preset);
    inputs.liveAudioFxPreset.value = preset;
    if (preset !== 'off' && inputs.liveAudioFxIntensity.value <= 0.05) {
      inputs.liveAudioFxIntensity.value = meta.defaultIntensity;
    }
    if (preset === 'slowed-reverb') {
      inputs.livePlaybackRate.value = resolveEffectivePlaybackRate(preset, inputs.livePlaybackRate.value);
    }
    syncAudioFxToPlayerAndStore(true);
  };

  /**
   * 实时拖动声场强度滑块并防抖落盘
   */
  const handleUpdateAudioFxIntensity = (intensity: number): void => {
    inputs.liveAudioFxIntensity.value = intensity;
    syncAudioFxToPlayerAndStore(false);
  };

  /**
   * 实时拖动 Slowed + Reverb 慢放倍速滑块并防抖落盘
   */
  const handleUpdateAudioPlaybackRate = (rate: number): void => {
    inputs.livePlaybackRate.value = resolveEffectivePlaybackRate('slowed-reverb', rate);
    syncAudioFxToPlayerAndStore(false);
  };
  return {
    isPlaying,
    isWebGLSupported,
    displayTimeSec,
    panReadout,
    get stageEngine() {
      return stageEngine;
    },
    set stageEngine(value) {
      stageEngine = value;
    },
    audioPlayer,
    get rafId() {
      return rafId;
    },
    set rafId(value) {
      rafId = value;
    },
    get lastFrameTimestamp() {
      return lastFrameTimestamp;
    },
    set lastFrameTimestamp(value) {
      lastFrameTimestamp = value;
    },
    get lastUiSyncTimestamp() {
      return lastUiSyncTimestamp;
    },
    set lastUiSyncTimestamp(value) {
      lastUiSyncTimestamp = value;
    },
    get previewTimeSec() {
      return previewTimeSec;
    },
    set previewTimeSec(value) {
      previewTimeSec = value;
    },
    get wantAutoPlayAfterLoad() {
      return wantAutoPlayAfterLoad;
    },
    set wantAutoPlayAfterLoad(value) {
      wantAutoPlayAfterLoad = value;
    },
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
    readAudioDraft,
    applyAudioDraft,
    handleLiveTrimChange,
    handleCommitTrim,
    handleSelectAudioFxPreset,
    handleUpdateAudioFxIntensity,
    handleUpdateAudioPlaybackRate,
  };
};
