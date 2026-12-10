import type { ComputedRef, Ref, ShallowRef } from 'vue';
import type {
  AudioTrimRange,
  LyricLine,
  MusicAudioFxPreset,
  MusicTransitionStyle,
  MusicVisualForegroundMode,
  MusicVisualLyricStyle,
  MusicVisualProject,
  MusicVisualSafeAreaPreset,
  MusicVisualScene,
  UpdateMusicProjectInput,
} from '@prism-reel/shared';

import type { WebAudioMusicPlayer } from '@/engine';

import type { ForegroundOverlayContext } from './rendering';
import type { ComposerAttachment, LucideIconName } from './ui';

/**
 * 项目自动保存状态指示枚举联合
 *
 * - `idle`：初始静止态
 * - `saving`：正在向主进程 SQLite 写入
 * - `saved`：已成功保存最新更改
 * - `error`：保存失败待重试
 */
export type MusicProjectSaveStatus = 'idle' | 'saving' | 'saved' | 'error';

/**
 * 起始页提交自然语言创作指令后暂存的一次性导演任务，供制作页就绪后自动触发 AI 导演
 */
export interface PendingDirectorPrompt {
  /**
   * 用户输入的自然语言创作提示词（已去首尾空白）
   */
  prompt: string;

  /**
   * 起始页选中的模型配置 ID，未指定时由制作页回退至当前默认模型
   */
  modelId: string | null;

  /**
   * 起始页随提示词一并提交的附件队列（例如图片背景素材，避免在制作页重复选文件）
   */
  attachments?: ComposerAttachment[];
}

/**
 * 起始页下半区资源标签类型
 */
export type LibraryTabId = 'inspirations' | 'projects' | 'templates';

export type ActiveDockPopover = 'trim' | 'lyrics' | 'safe-area' | 'tune' | null;

export interface ActiveShaderTransition {
  fromScene: MusicVisualScene;
  startedAt: number;
  durationMs: number;
  style: MusicTransitionStyle;
}

/**
 * 音频导入与解析任务的身份令牌（同时绑定项目 ID 与递增序号，杜绝慢读文件与切项目竞态）
 */
export interface ScopedAudioRequestToken {
  readonly projectId: string;
  readonly seq: number;
}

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
  commitProjectPatchNow: (
    patch: Omit<UpdateMusicProjectInput, 'id'>,
    expectedProjectId?: string
  ) => Promise<boolean | void>;
  consumePendingAudioFile: () => File | null;
  invalidatePendingStoryboard: () => void;
  readFileArrayBuffer?: (file: File) => Promise<ArrayBuffer>;
}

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
  buildForegroundOverlay: (targetScene?: MusicVisualScene) => ForegroundOverlayContext;
  cloneSceneDraft: (scene: MusicVisualScene) => MusicVisualScene;
  flushPendingSave: () => Promise<boolean | void>;
}

export interface StarterPromptChip {
  label: string;
  prompt: string;
}

export type PostFxNumericField = 'bloom' | 'grain' | 'chromaticOnBeat' | 'cameraPunch';

export interface LyricStyleOption {
  value: MusicVisualLyricStyle;
  label: string;
}

export interface SafeAreaPresetMeta {
  /**
   * 顶部提示徽章文案
   */
  label: string;

  /**
   * 底部避让区域说明
   */
  bottomHint: string;

  /**
   * 是否存在右侧点赞/头像交互遮挡栏
   */
  hasRightRail: boolean;
}

export interface SafeAreaOption {
  value: MusicVisualSafeAreaPreset;
  label: string;
  description: string;
}

export type DragMode = 'start' | 'end' | 'move' | 'scrub' | null;

export interface ClipPresetItem {
  id: string;
  label: string;
  sec: number | null;
}

export type EditablePaletteKey = 'bg' | 'c1' | 'c2' | 'accent';

export interface ForegroundOption {
  value: MusicVisualForegroundMode;
  label: string;
  icon: LucideIconName;
}

export interface PaletteSlot {
  key: EditablePaletteKey;
  label: string;
}
