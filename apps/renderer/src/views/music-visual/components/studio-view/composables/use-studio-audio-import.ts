import type { Ref, ShallowRef } from 'vue';
import { DEFAULT_AUDIO_TRIM_RANGE } from '@prism-reel/shared';
import type {
  AudioTrimRange,
  LyricLine,
  MusicAudioFxPreset,
  MusicVisualAudioMeta,
  MusicVisualProject,
  MusicVisualScene,
  UpdateMusicProjectInput,
} from '@prism-reel/shared';

import { resolveStoryboardConfig } from '@/engine';
import type { WebAudioMusicPlayer } from '@/engine';
import type { ComposerAttachment } from '@/types';

import { buildAudioMetaFromAttachment } from '../../../utils/format-helpers';

/**
 * 音频导入与解析任务的身份令牌（同时绑定项目 ID 与递增序号，杜绝慢读文件与切项目竞态）
 */
export interface ScopedAudioRequestToken {
  readonly projectId: string;
  readonly seq: number;
}

/**
 * 创建按项目归属与请求序号双校验的纯 TS 异步任务门卫（零 Vue 依赖，便于直接做竞态回归单测）
 *
 * @param getActiveProjectId 读取当前活跃项目 ID 的回调
 */
export const createScopedRequestGuard = (getActiveProjectId: () => string | null) => {
  let latestSeq = 0;

  /**
   * 为新发起的异步操作分配唯一令牌；若当前无活跃项目则返回 null
   */
  const begin = (explicitProjectId?: string | null): ScopedAudioRequestToken | null => {
    const projectId = explicitProjectId ?? getActiveProjectId();
    if (!projectId) {
      return null;
    }
    latestSeq += 1;
    return { projectId, seq: latestSeq };
  };

  /**
   * 主动使所有早先发起的在途异步操作失效（例如切换项目、换歌或卸载页面时）
   */
  const invalidateAll = (): void => {
    latestSeq += 1;
  };

  /**
   * 校验指定令牌是否仍是最新且仍归属于当前活跃项目
   */
  const isCurrent = (token: ScopedAudioRequestToken): boolean => {
    return token.seq === latestSeq && getActiveProjectId() === token.projectId;
  };

  return {
    begin,
    invalidateAll,
    isCurrent,
  };
};

/**
 * 音乐视效制作页音频导入、波形分析与自动歌词匹配流程依赖集合
 */
export interface UseStudioAudioImportDeps {
  activeProject: Ref<MusicVisualProject | null>;
  audioPlayer: WebAudioMusicPlayer;
  liveScene: Ref<MusicVisualScene>;
  liveLyrics: Ref<LyricLine[]>;
  liveTrackTitle: Ref<string>;
  liveArtist: Ref<string>;
  liveTrim: Ref<AudioTrimRange>;
  liveEnable8D: Ref<boolean>;
  liveAudioFxPreset: Ref<MusicAudioFxPreset>;
  liveAudioFxIntensity: Ref<number>;
  livePlaybackRate: Ref<number>;
  liveEffectivePlaybackRate: Ref<number>;
  isPlaying: Ref<boolean>;
  isAudioMuted: Ref<boolean>;
  hasRealAudioTrack: Ref<boolean>;
  isAnalyzingAudio: Ref<boolean>;
  audioAnalysisError: Ref<string>;
  analyzedDurationSec: Ref<number>;
  analyzedBpm: Ref<number>;
  waveformPeaks: ShallowRef<Float32Array>;
  isResolvingLyrics: Ref<boolean>;
  lyricStatusMessage: Ref<string>;
  activeStoryboardSectionId: Ref<string | null>;
  storyboardStatusMessage: Ref<string>;
  getWantAutoPlayAfterLoad: () => boolean;
  setWantAutoPlayAfterLoad: (value: boolean) => void;
  stopPlaybackLoop: () => void;
  startPlaybackLoop: () => void;
  syncPreviewPosition: (timeSec: number, animated: boolean) => void;
  requestStaticRedraw: () => void;
  cloneSceneDraft: (scene: MusicVisualScene) => MusicVisualScene;
  commitProjectPatchNow: (patch: Omit<UpdateMusicProjectInput, 'id'>, expectedProjectId?: string) => Promise<void>;
  consumePendingAudioFile: () => File | null;
  invalidatePendingStoryboard: () => void;
  readFileArrayBuffer?: (file: File) => Promise<ArrayBuffer>;
}

/**
 * 收口制作页音频导入、项目重载恢复、Web Worker PCM 分析与三级自动歌词解析，
 * 保证快速换歌与跨项目切换时 `file.arrayBuffer()`、解码、歌词与 SQLite 落盘绝不串写。
 */
export const useStudioAudioImport = (deps: UseStudioAudioImportDeps) => {
  const getActiveProjectId = (): string | null => deps.activeProject.value?.id ?? null;
  const audioGuard = createScopedRequestGuard(getActiveProjectId);
  const lyricGuard = createScopedRequestGuard(getActiveProjectId);
  const readBytes = deps.readFileArrayBuffer ?? ((file: File) => file.arrayBuffer());

  /**
   * 立即作废所有在途音频与歌词异步请求（项目切换或卸载时调用）
   */
  const invalidateAllAudioWork = (): void => {
    audioGuard.invalidateAll();
    lyricGuard.invalidateAll();
    deps.isAnalyzingAudio.value = false;
    deps.isResolvingLyrics.value = false;
  };

  /**
   * 执行主进程三级自动歌词与标签解析瀑布流（内嵌标签 → 同名 `.lrc` → 免 Key LRCLIB）
   */
  const runAutoResolveLyrics = async (options: {
    localPath: string | null;
    trackTitle: string;
    artist: string;
    durationSec: number;
    overwriteExisting: boolean;
    expectedProjectId?: string;
  }): Promise<void> => {
    const api = typeof window !== 'undefined' ? window.electronAPI?.musicVisual : undefined;
    if (!api?.resolveLyrics) {
      return;
    }

    const token = lyricGuard.begin(options.expectedProjectId);
    if (!token) {
      return;
    }

    deps.isResolvingLyrics.value = true;
    deps.lyricStatusMessage.value = '正在扫描内嵌标签、同名 .lrc 与 LRCLIB 同步歌词…';

    try {
      const resolved = await api.resolveLyrics({
        localPath: options.localPath,
        trackTitle: options.trackTitle,
        artist: options.artist,
        durationSec: options.durationSec,
        allowOnline: true,
      });
      if (!lyricGuard.isCurrent(token) || !deps.activeProject.value) {
        return;
      }

      deps.lyricStatusMessage.value = resolved.message;

      const patch: Omit<UpdateMusicProjectInput, 'id'> = {};
      let shouldRedraw = false;

      if (deps.activeProject.value.audio && (resolved.trackTitle || resolved.artist)) {
        const nextAudio: MusicVisualAudioMeta = {
          ...deps.activeProject.value.audio,
          trackTitle: resolved.trackTitle || deps.activeProject.value.audio.trackTitle,
          artist: resolved.artist || deps.activeProject.value.audio.artist,
          durationSec: deps.analyzedDurationSec.value || deps.activeProject.value.audio.durationSec,
          trim: { ...deps.liveTrim.value },
          enable8D: deps.liveEnable8D.value,
        };
        deps.liveTrackTitle.value = nextAudio.trackTitle;
        deps.liveArtist.value = nextAudio.artist;
        patch.audio = nextAudio;
        shouldRedraw = true;
      }

      if (resolved.lyrics.length > 0 && (options.overwriteExisting || deps.liveLyrics.value.length === 0)) {
        deps.liveLyrics.value = resolved.lyrics;
        patch.lyrics = resolved.lyrics;
        if (deps.liveScene.value.lyricStyle === 'hidden') {
          const nextScene: MusicVisualScene = {
            ...deps.cloneSceneDraft(deps.liveScene.value),
            lyricStyle: 'focus-depth',
          };
          deps.liveScene.value = nextScene;
          patch.scene = nextScene;
        }
        shouldRedraw = true;
      }

      if (shouldRedraw) {
        deps.requestStaticRedraw();
      }
      if (Object.keys(patch).length > 0) {
        await deps.commitProjectPatchNow(patch, token.projectId);
      }
    } catch {
      if (lyricGuard.isCurrent(token)) {
        deps.lyricStatusMessage.value = '自动匹配歌词暂不可用，可手动导入 .lrc 或填入示例';
      }
    } finally {
      if (lyricGuard.isCurrent(token)) {
        deps.isResolvingLyrics.value = false;
      }
    }
  };

  /**
   * 将音频二进制送入 Web Audio 解码与独立 Web Worker 离线分析，严格使用调用方传入的归属令牌校验竞态
   */
  const decodeAndAnalyzeAudioBytes = async (
    rawBytes: ArrayBuffer,
    audioMeta: MusicVisualAudioMeta,
    token: ScopedAudioRequestToken,
    options: {
      resetTrim: boolean;
      resolveLyricsMode: 'overwrite' | 'if-empty' | 'skip';
      mimeType?: string;
      autoPlay?: boolean;
    }
  ): Promise<void> => {
    if (!audioGuard.isCurrent(token)) {
      return;
    }

    deps.isAnalyzingAudio.value = true;
    deps.audioAnalysisError.value = '';
    deps.setWantAutoPlayAfterLoad(Boolean(options.autoPlay));
    deps.audioPlayer.pause();
    deps.isPlaying.value = false;
    deps.stopPlaybackLoop();

    try {
      const analyzed = await deps.audioPlayer.loadAudioBytes(rawBytes, options.mimeType ?? '');
      if (!audioGuard.isCurrent(token)) {
        return;
      }

      const roundedDuration = Math.round(analyzed.durationSec * 10) / 10;
      const nextTrim: AudioTrimRange = options.resetTrim
        ? {
            ...DEFAULT_AUDIO_TRIM_RANGE,
            startSec: 0,
            endSec: roundedDuration,
          }
        : {
            ...audioMeta.trim,
            endSec:
              audioMeta.trim.endSec > audioMeta.trim.startSec && audioMeta.trim.endSec <= roundedDuration
                ? audioMeta.trim.endSec
                : roundedDuration,
          };

      deps.liveTrim.value = nextTrim;
      deps.analyzedDurationSec.value = roundedDuration;
      deps.analyzedBpm.value = analyzed.bpm;
      deps.waveformPeaks.value = analyzed.waveformPeaks;
      deps.hasRealAudioTrack.value = true;

      deps.audioPlayer.setTrimRange(nextTrim);
      deps.audioPlayer.setAudioFx({
        preset: deps.liveAudioFxPreset.value,
        intensity: deps.liveAudioFxIntensity.value,
        playbackRate: deps.livePlaybackRate.value,
        panSpeedHz: audioMeta.panSpeedHz,
        reverbMix: audioMeta.reverbMix,
      });
      deps.audioPlayer.setMuted(deps.isAudioMuted.value);

      const startPos = deps.audioPlayer.seek(nextTrim.startSec);
      deps.syncPreviewPosition(startPos, false);

      if (deps.getWantAutoPlayAfterLoad() || deps.isPlaying.value) {
        deps.setWantAutoPlayAfterLoad(false);
        const started = await deps.audioPlayer.play(startPos);
        if (started && audioGuard.isCurrent(token)) {
          deps.isPlaying.value = true;
          deps.startPlaybackLoop();
        }
      }

      if (!audioGuard.isCurrent(token)) {
        return;
      }

      const updatedAudio: MusicVisualAudioMeta = {
        ...audioMeta,
        durationSec: roundedDuration,
        trim: nextTrim,
        enable8D: deps.liveEnable8D.value,
        fxPreset: deps.liveAudioFxPreset.value,
        fxIntensity: deps.liveAudioFxIntensity.value,
        playbackRate: deps.liveEffectivePlaybackRate.value,
      };
      await deps.commitProjectPatchNow({ audio: updatedAudio }, token.projectId);

      if (audioGuard.isCurrent(token) && options.resolveLyricsMode !== 'skip') {
        void runAutoResolveLyrics({
          localPath: updatedAudio.localPath,
          trackTitle: updatedAudio.trackTitle,
          artist: updatedAudio.artist,
          durationSec: roundedDuration,
          overwriteExisting: options.resolveLyricsMode === 'overwrite',
          expectedProjectId: token.projectId,
        });
      }
    } catch (error) {
      if (audioGuard.isCurrent(token)) {
        deps.hasRealAudioTrack.value = false;
        deps.analyzedDurationSec.value = 0;
        deps.analyzedBpm.value = 0;
        deps.waveformPeaks.value = new Float32Array(0);
        const detail = error instanceof Error && error.message ? `（${error.message}）` : '';
        deps.audioAnalysisError.value = `音频解码失败，请确认文件为有效 MP3 / WAV / FLAC 音轨${detail}`;
      }
    } finally {
      if (audioGuard.isCurrent(token)) {
        deps.isAnalyzingAudio.value = false;
      }
    }
  };

  /**
   * 统一处理用户通过按钮、输入框或拖拽导入的单个本地音频 File（入口即锁定归属令牌并作废旧分镜/旧歌词）
   */
  const importAudioFileToStudio = async (file: File): Promise<void> => {
    const token = audioGuard.begin();
    if (!token) {
      return;
    }

    // 换歌瞬间立即作废此前在途的歌词检索与 AI 整曲分镜编排，杜绝旧歌结果回写污染新歌。
    lyricGuard.invalidateAll();
    deps.isResolvingLyrics.value = false;
    deps.invalidatePendingStoryboard();

    let localPath: string | null = null;
    try {
      localPath = window.electronAPI?.file.getPathForFile(file) || null;
    } catch {
      // 非 Electron 环境或路径解析异常时保持为空。
    }

    const attachment: ComposerAttachment = {
      id: `studio-audio-${Date.now()}`,
      name: file.name,
      size: file.size,
      mimeType: file.type,
      localPath,
      file,
    };

    const nextAudio = buildAudioMetaFromAttachment(attachment, deps.liveEnable8D.value);
    if (!nextAudio.artist && deps.liveArtist.value) {
      nextAudio.artist = deps.liveArtist.value;
    }

    deps.isAnalyzingAudio.value = true;
    deps.audioAnalysisError.value = '';
    deps.audioPlayer.pause();
    deps.isPlaying.value = false;
    deps.stopPlaybackLoop();

    deps.liveTrackTitle.value = nextAudio.trackTitle;
    deps.liveArtist.value = nextAudio.artist;
    deps.lyricStatusMessage.value = '';
    let staleStoryboardPatch: MusicVisualScene | undefined;
    if (deps.liveScene.value.storyboard?.enabled) {
      staleStoryboardPatch = {
        ...deps.cloneSceneDraft(deps.liveScene.value),
        storyboard: {
          ...resolveStoryboardConfig(deps.liveScene.value.storyboard),
          enabled: false,
        },
      };
      deps.liveScene.value = staleStoryboardPatch;
      deps.activeStoryboardSectionId.value = null;
      deps.storyboardStatusMessage.value = '已切换新曲目，可重新一键生成匹配的整曲情绪分镜';
    }

    let rawBytes: ArrayBuffer;
    try {
      rawBytes = await readBytes(file);
    } catch {
      if (audioGuard.isCurrent(token)) {
        deps.isAnalyzingAudio.value = false;
        deps.audioAnalysisError.value = '读取本地音频文件失败，请重新选择或拖入音频。';
      }
      return;
    }

    if (!audioGuard.isCurrent(token)) {
      return;
    }

    await deps.commitProjectPatchNow(
      {
        audio: nextAudio,
        ...(staleStoryboardPatch ? { scene: staleStoryboardPatch } : {}),
      },
      token.projectId
    );
    if (!audioGuard.isCurrent(token)) {
      return;
    }

    await decodeAndAnalyzeAudioBytes(rawBytes, nextAudio, token, {
      resetTrim: true,
      resolveLyricsMode: 'overwrite',
      mimeType: file.type,
      autoPlay: true,
    });
  };

  /**
   * 尝试为刚打开的项目恢复真实音频（入口即锁定项目令牌，防打开期间切项目串音）
   */
  const hydrateAudioForProject = async (project: MusicVisualProject): Promise<void> => {
    const token = audioGuard.begin(project.id);
    lyricGuard.invalidateAll();
    deps.isResolvingLyrics.value = false;

    deps.audioPlayer.clearTrack();
    deps.hasRealAudioTrack.value = false;
    deps.analyzedDurationSec.value = 0;
    deps.analyzedBpm.value = 0;
    deps.waveformPeaks.value = new Float32Array(0);
    deps.audioAnalysisError.value = '';
    deps.lyricStatusMessage.value = '';
    deps.setWantAutoPlayAfterLoad(false);

    if (!token) {
      return;
    }

    const stagedFile = deps.consumePendingAudioFile();
    if (stagedFile && project.audio) {
      deps.isAnalyzingAudio.value = true;
      let rawBytes: ArrayBuffer;
      try {
        rawBytes = await readBytes(stagedFile);
      } catch {
        if (audioGuard.isCurrent(token)) {
          deps.isAnalyzingAudio.value = false;
          deps.audioAnalysisError.value = '读取已选音频文件失败，请重新选择音频。';
        }
        return;
      }
      if (!audioGuard.isCurrent(token)) {
        return;
      }
      await decodeAndAnalyzeAudioBytes(rawBytes, project.audio, token, {
        resetTrim: project.audio.durationSec <= 0,
        resolveLyricsMode: project.lyrics.length === 0 ? 'if-empty' : 'skip',
        mimeType: stagedFile.type,
        autoPlay: true,
      });
      return;
    }

    if (project.audio?.localPath) {
      const api = typeof window !== 'undefined' ? window.electronAPI?.musicVisual : undefined;
      if (!api?.readAudioFile) {
        deps.audioAnalysisError.value = '当前会话缺少本地音频桥接，请重启 pnpm dev 或点击重新选择音频';
        return;
      }

      deps.isAnalyzingAudio.value = true;
      try {
        const payload = await api.readAudioFile(project.audio.localPath);
        if (!audioGuard.isCurrent(token)) {
          return;
        }
        const copy = payload.data.slice().buffer;
        await decodeAndAnalyzeAudioBytes(copy, project.audio, token, {
          resetTrim: project.audio.durationSec <= 0,
          resolveLyricsMode: project.lyrics.length === 0 ? 'if-empty' : 'skip',
          autoPlay: false,
        });
      } catch {
        if (audioGuard.isCurrent(token)) {
          deps.isAnalyzingAudio.value = false;
          deps.audioAnalysisError.value = '原本地音频路径已失效，请点击重新选择音频';
        }
      }
      return;
    }

    if (project.audio && !project.audio.localPath) {
      deps.audioAnalysisError.value = '该项目未记录本地磁盘路径，请重新选择音频以恢复声音与波形';
    }
  };

  return {
    importAudioFileToStudio,
    hydrateAudioForProject,
    runAutoResolveLyrics,
    invalidateAllAudioWork,
  };
};
