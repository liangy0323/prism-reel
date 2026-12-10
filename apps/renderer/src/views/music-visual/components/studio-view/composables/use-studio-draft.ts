import {
  DEFAULT_AUDIO_FX_INTENSITY,
  DEFAULT_AUDIO_TRIM_RANGE,
  DEFAULT_MUSIC_VISUAL_SCENE,
  DEFAULT_SLOWED_PLAYBACK_RATE,
} from '@prism-reel/shared';
import type {
  AudioTrimRange,
  LyricLine,
  MusicAudioFxPreset,
  MusicPostFxConfig,
  MusicVisualScene,
} from '@prism-reel/shared';

import {
  resolveCoverAsset,
  resolveEffectiveClipBounds,
  resolveEffectivePlaybackRate,
  resolvePostFxConfig,
} from '@/engine';
import { useMusicVisualStore } from '@/stores';

import { formatTimecode, getAudioFxPresetMeta, getSafeAreaDisplayName } from '../../../utils/format-helpers';

/**
 * 持有工坊各功能共享的场景与音轨草稿，派生给界面使用的低频摘要。
 *
 * @returns 草稿、显示状态以及隔离项目快照的克隆操作。
 */
export const useStudioDraft = () => {
  const { activeProject } = storeToRefs(useMusicVisualStore());

  const editableTitle = ref('');
  const liveScene = ref<MusicVisualScene>({
    ...DEFAULT_MUSIC_VISUAL_SCENE,
    palette: { ...DEFAULT_MUSIC_VISUAL_SCENE.palette },
    postFx: { ...resolvePostFxConfig(DEFAULT_MUSIC_VISUAL_SCENE.postFx) },
  });
  const livePostFx = computed<MusicPostFxConfig>(() => resolvePostFxConfig(liveScene.value.postFx));
  const liveCover = computed(() => resolveCoverAsset(liveScene.value.cover));
  const activeStoryboardSectionId = ref<string | null>(null);
  const hasFirstFrameRendered = ref(false);
  const liveLyrics = ref<LyricLine[]>([]);
  const liveTrackTitle = ref('');
  const liveArtist = ref('');
  const liveAudioFxPreset = ref<MusicAudioFxPreset>('8d-orbit');
  const liveAudioFxIntensity = ref<number>(DEFAULT_AUDIO_FX_INTENSITY);
  const livePlaybackRate = ref<number>(DEFAULT_SLOWED_PLAYBACK_RATE);
  const liveEnable8D = computed<boolean>(() => liveAudioFxPreset.value === '8d-orbit');
  const liveEffectivePlaybackRate = computed<number>(() =>
    resolveEffectivePlaybackRate(liveAudioFxPreset.value, livePlaybackRate.value)
  );
  const activeAudioFxMeta = computed(() => getAudioFxPresetMeta(liveAudioFxPreset.value));
  const liveTrim = ref<AudioTrimRange>({ ...DEFAULT_AUDIO_TRIM_RANGE });

  const hasRealAudioTrack = ref(false);
  const isAudioMuted = ref(false);
  const isAnalyzingAudio = ref(false);
  const audioAnalysisError = ref('');
  const analyzedDurationSec = ref(0);
  const analyzedBpm = ref(0);
  const waveformPeaks = shallowRef<Float32Array>(new Float32Array(0));

  const isResolvingLyrics = ref(false);
  const lyricStatusMessage = ref('');

  /**
   * 克隆场景对象，确保本地实时编辑草稿与 Store 只读快照解耦
   */
  const cloneSceneDraft = (scene: MusicVisualScene): MusicVisualScene => ({
    ...scene,
    palette: { ...scene.palette },
    postFx: { ...resolvePostFxConfig(scene.postFx) },
    ...(scene.cover
      ? {
          cover: {
            ...scene.cover,
            placement: { ...scene.cover.placement },
            ...(scene.cover.extractedPalette ? { extractedPalette: { ...scene.cover.extractedPalette } } : {}),
          },
        }
      : {}),
    ...(scene.backgroundImage
      ? {
          backgroundImage: {
            ...scene.backgroundImage,
            ...(scene.backgroundImage.attribution ? { attribution: { ...scene.backgroundImage.attribution } } : {}),
          },
        }
      : {}),
    ...(scene.storyboard
      ? {
          storyboard: {
            ...scene.storyboard,
            sections: scene.storyboard.sections.map((section) => ({
              ...section,
              scenePatch: {
                ...section.scenePatch,
                ...(section.scenePatch.palette ? { palette: { ...section.scenePatch.palette } } : {}),
              },
            })),
          },
        }
      : {}),
  });

  const clipBounds = computed(() =>
    resolveEffectiveClipBounds(
      analyzedDurationSec.value > 0 ? analyzedDurationSec.value : activeProject.value?.audio?.durationSec,
      liveTrim.value
    )
  );

  const isTrimActive = computed<boolean>(() => {
    if (!hasRealAudioTrack.value || analyzedDurationSec.value <= 0) {
      return false;
    }
    const { trimStartSec, trimEndSec, durationSec } = clipBounds.value;
    return trimStartSec > 0.15 || trimEndSec < durationSec - 0.15;
  });

  const trimButtonLabel = computed<string>(() => {
    if (!isTrimActive.value) {
      return '裁剪区间';
    }
    return `${formatTimecode(clipBounds.value.trimStartSec)}-${formatTimecode(clipBounds.value.trimEndSec)}`;
  });

  const audioStatusSubtext = computed<string>(() => {
    if (audioAnalysisError.value) {
      return audioAnalysisError.value;
    }
    if (isAnalyzingAudio.value) {
      return '正在后台 Web Worker 提取真实 PCM 波形与鼓点…';
    }
    if (hasRealAudioTrack.value && analyzedDurationSec.value > 0) {
      const parts = [formatTimecode(analyzedDurationSec.value)];
      if (analyzedBpm.value > 0) {
        parts.push(`${analyzedBpm.value} BPM`);
      }
      const fxLabel =
        liveAudioFxPreset.value === 'slowed-reverb'
          ? `${activeAudioFxMeta.value.label} (${liveEffectivePlaybackRate.value.toFixed(2)}x)`
          : activeAudioFxMeta.value.label;
      parts.push(`${fxLabel} + 真实频谱已就绪`);
      return parts.join(' · ');
    }
    if (activeProject.value?.audio) {
      return activeProject.value.audio.artist || activeProject.value.audio.fileName;
    }
    return '拖入右侧画布或点击按钮导入 MP3 / WAV / FLAC';
  });

  const stageFrameModifierClass = computed<string>(() => {
    if (liveScene.value.aspectRatio === '9:16') {
      return 'music-studio__stage-frame--portrait';
    }
    if (liveScene.value.aspectRatio === '1:1') {
      return 'music-studio__stage-frame--square';
    }
    return 'music-studio__stage-frame--landscape';
  });

  const stageSpecLabel = computed<string>(() => {
    const ratio = liveScene.value.aspectRatio;
    const resolution = ratio === '9:16' ? '1080×1920' : ratio === '1:1' ? '1080×1080' : '1920×1080';
    return `${resolution} · ${liveScene.value.fps}fps`;
  });

  const safeAreaButtonLabel = computed<string>(() => getSafeAreaDisplayName(liveScene.value.safeAreaPreset));

  const hasActiveLyrics = computed<boolean>(
    () => liveScene.value.lyricStyle !== 'hidden' && liveLyrics.value.length > 0
  );

  return {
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
    cloneSceneDraft,
    clipBounds,
    isTrimActive,
    trimButtonLabel,
    audioStatusSubtext,
    stageFrameModifierClass,
    stageSpecLabel,
    safeAreaButtonLabel,
    hasActiveLyrics,
  };
};
