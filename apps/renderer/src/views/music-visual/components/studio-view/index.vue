<template>
  <div v-if="activeProject" class="music-studio">
    <header class="music-studio__topbar">
      <div class="music-studio__topbar-left">
        <button type="button" class="music-studio__back-btn" @click="handleBackToStart">
          <lucide-icon icon="ArrowLeft" :size="15" aria-hidden="true" />
          <span>返回项目大厅</span>
        </button>

        <input
          v-model="editableTitle"
          type="text"
          class="music-studio__title-input"
          aria-label="项目名称"
          maxlength="80"
          @blur="handleCommitTitle"
          @keydown.enter.prevent="handleBlurTitle"
        />

        <span
          class="music-studio__save-state"
          :class="{ 'music-studio__save-state--error': saveStatus === 'error' }"
          role="status"
          :title="errorMessage || undefined"
        >
          {{ saveStatusLabel }}
        </span>
      </div>

      <div class="music-studio__topbar-right">
        <span class="music-studio__spec-badge">{{ stageSpecLabel }}</span>

        <div class="music-studio__ratio-switch" role="group" aria-label="画幅切换">
          <button
            v-for="ratio in aspectRatioOptions"
            :key="ratio"
            type="button"
            class="music-studio__ratio-btn"
            :class="{ 'music-studio__ratio-btn--active': liveScene.aspectRatio === ratio }"
            @click="handleChangeAspectRatio(ratio)"
          >
            {{ ratio }}
          </button>
        </div>

        <button type="button" class="music-studio__secondary-btn" @click="handleOpenTemplateDialog">
          <lucide-icon icon="BookmarkPlus" :size="14" aria-hidden="true" />
          <span>存为模板</span>
        </button>

        <button
          type="button"
          class="music-studio__primary-btn"
          title="使用本地 FFmpeg 零拷贝管道导出高清无水印 MP4"
          @click="handleOpenExportDialog"
        >
          <lucide-icon icon="Download" :size="14" aria-hidden="true" />
          <span>导出 MP4</span>
        </button>
      </div>
    </header>

    <div class="music-studio__workspace">
      <director-panel
        :current-shader-id="liveScene.shaderId"
        :has-audio-meta="Boolean(activeProject.audio)"
        :audio-title="activeProject.audio ? liveTrackTitle || activeProject.audio.trackTitle : '尚未导入本地音频'"
        :audio-subtitle="audioStatusSubtext"
        :is-analyzing-audio="isAnalyzingAudio"
        :has-audio-error="Boolean(audioAnalysisError)"
        :messages="directorMessages"
        :active-version-id="activeVersionId"
        :is-generating="isDirectorGenerating"
        :streaming-status="directorStreamingStatus"
        :streaming-reasoning="directorStreamingReasoning"
        :streaming-text="directorStreamingText"
        :director-error="directorErrorMessage"
        :can-open-model-settings="directorErrorNeedsModelConfig"
        :is-collapsed="isDirectorCollapsed"
        :storyboard-active="hasActiveStoryboard"
        :active-storyboard-summary="activeStoryboardSummary"
        :base-edit-feedback="directorBaseFeedback"
        @select-preset="handleSwitchShaderPreset"
        @request-audio-pick="handleTriggerAudioPick"
        @submit="handleDirectorSubmit"
        @stop="handleStopDirector"
        @restore-version="handleRestoreVersion"
        @clear-history="handleClearDirectorHistory"
        @open-model-settings="handleOpenModelSettings"
        @collapse="handleManualCollapseDirector"
        @disable-storyboard="handleDisableStoryboard"
      />

      <input
        ref="studioAudioInputRef"
        type="file"
        :accept="audioInputAccept"
        hidden
        @change="handleStudioAudioChange"
      />

      <section
        class="music-studio__stage-area"
        :class="{
          'music-studio__stage-area--dragover': isStageDragOver,
          'music-studio__stage-area--with-ribbon': hasActiveStoryboard,
          'music-studio__stage-area--drawer-open': isAiEnhanceDrawerOpen,
          'music-studio__stage-area--director-collapsed': isDirectorCollapsed,
        }"
        aria-label="画布预览区"
        @dragenter.prevent="handleStageDragEnter"
        @dragover.prevent="handleStageDragOver"
        @dragleave="handleStageDragLeave"
        @drop.prevent="handleStageDrop"
      >
        <div v-if="isDirectorCollapsed || isPeekingFromDrawer" class="music-studio__stage-floats">
          <button
            v-if="isDirectorCollapsed"
            type="button"
            class="music-studio__float-pill music-studio__director-expand-btn"
            title="展开左侧 AI 视觉导演栏"
            @click="handleManualExpandDirector"
          >
            <lucide-icon icon="PanelsTopLeft" :size="14" aria-hidden="true" />
            <span>展开导演栏</span>
          </button>

          <button
            v-if="isPeekingFromDrawer"
            type="button"
            class="music-studio__float-pill music-studio__peek-return-btn"
            title="回到刚才正在调节的 AI 增强控制台"
            @click="handleReturnFromPeekDrawer"
          >
            <lucide-icon icon="Sparkles" :size="14" aria-hidden="true" />
            <span>返回 AI 增强调节</span>
          </button>
        </div>

        <div v-if="isStageDragOver" class="music-studio__drop-mask" aria-hidden="true">
          <lucide-icon icon="Music" :size="24" aria-hidden="true" />
          <span>松开鼠标导入音频，自动分析真实波形、8D 声场与同步歌词</span>
        </div>

        <div class="music-studio__stage-wrap">
          <div
            class="music-studio__stage-frame"
            :class="stageFrameModifierClass"
            :style="isWebGLSupported ? undefined : buildAmbientPreviewStyle(liveScene.palette)"
          >
            <canvas ref="bgCanvasRef" class="music-studio__stage-canvas music-studio__stage-canvas--bg" />
            <canvas ref="fgCanvasRef" class="music-studio__stage-canvas music-studio__stage-canvas--fg" />
            <safe-area-overlay :preset="liveScene.safeAreaPreset" />
            <div
              v-if="hasActiveStoryboard && activeStoryboardSummary"
              class="music-studio__stage-layer-pill"
              role="status"
            >
              <lucide-icon icon="Clapperboard" :size="12" aria-hidden="true" />
              <span>当前分镜 · {{ activeStoryboardSummary }}</span>
            </div>
            <transition name="music-studio-fade">
              <div v-if="isAnalyzingAudio" class="music-studio__stage-loading" role="status" aria-live="polite">
                <circle-loading :size="13" />
                <span>正在解析音频波形与节拍，即将自动播放…</span>
              </div>
            </transition>
          </div>
        </div>

        <div
          v-if="activePopover"
          ref="popoverHostRef"
          class="music-studio__popover-host"
          :class="{ 'music-studio__popover-host--with-ribbon': hasActiveStoryboard }"
        >
          <trim-popover
            v-if="activePopover === 'trim'"
            :has-audio="hasRealAudioTrack"
            :is-analyzing="isAnalyzingAudio"
            :duration-sec="analyzedDurationSec"
            :bpm="analyzedBpm"
            :waveform-peaks="waveformPeaks"
            :trim="liveTrim"
            :current-time-sec="displayTimeSec"
            @update:trim="handleLiveTrimChange"
            @commit-trim="handleCommitTrim"
            @seek="handleSeekTo"
            @request-import="handleTriggerAudioPick"
            @close="closePopover"
          />

          <lyrics-popover
            v-else-if="activePopover === 'lyrics'"
            :track-title="liveTrackTitle"
            :artist="liveArtist"
            :channel-watermark="liveScene.channelWatermark"
            :lyric-style="liveScene.lyricStyle"
            :lyric-offset-sec="liveScene.lyricOffsetSec"
            :lyrics="liveLyrics"
            :is-resolving-lyrics="isResolvingLyrics"
            :lyric-status-message="lyricStatusMessage"
            @update:track-title="handleUpdateTrackTitle"
            @update:artist="handleUpdateArtist"
            @update:channel-watermark="handleUpdateChannelWatermark"
            @update:lyric-style="handleUpdateLyricStyle"
            @update:lyric-offset-sec="handleUpdateLyricOffset"
            @update:lyrics="handleUpdateLyrics"
            @auto-match="handleManualAutoMatchLyrics"
            @close="closePopover"
          />

          <safe-area-popover
            v-else-if="activePopover === 'safe-area'"
            :preset="liveScene.safeAreaPreset"
            @select="handleSelectSafeArea"
            @close="closePopover"
          />

          <tune-popover
            v-else-if="activePopover === 'tune'"
            :foreground-mode="liveScene.foregroundMode"
            :intensity="liveScene.intensity"
            :speed="liveScene.speed"
            :palette="liveScene.palette"
            @update:foreground-mode="handleUpdateForegroundMode"
            @update:intensity="handleUpdateIntensity"
            @update:speed="handleUpdateSpeed"
            @update:palette="handleUpdatePalette"
            @reset-palette="handleResetPalette"
            @close="closePopover"
          />
        </div>

        <div v-if="audioAnalysisError" class="music-studio__audio-banner" role="alert">
          <lucide-icon icon="CircleAlert" :size="14" aria-hidden="true" />
          <span>{{ audioAnalysisError }}</span>
          <button type="button" class="music-studio__audio-banner-btn" @click="handleTriggerAudioPick">
            重新选择音频
          </button>
        </div>

        <div v-if="hasActiveStoryboard" ref="storyboardRibbonRef" class="music-studio__ribbon-wrap">
          <storyboard-ribbon
            :sections="liveStoryboard.sections"
            :trim-start-sec="clipBounds.trimStartSec"
            :trim-end-sec="clipBounds.trimEndSec"
            :current-time-sec="displayTimeSec"
            :active-section-id="activeStoryboardSectionId"
            @seek="handleSeekStoryboardSection"
            @open-control="handleOpenStoryboardControl"
          />
        </div>

        <div ref="dockRef" class="music-studio__dock" role="toolbar" aria-label="预览控制栏">
          <button
            type="button"
            class="music-studio__play-btn"
            :aria-label="isPlaying ? '暂停画面' : '播放预览'"
            :title="isPlaying ? '暂停画面（Space）' : '播放预览（Space）'"
            @click="handleTogglePlayback"
          >
            <lucide-icon :icon="isPlaying ? 'Pause' : 'Play'" :size="14" aria-hidden="true" />
          </button>

          <button
            type="button"
            class="music-studio__icon-btn"
            :class="{
              'music-studio__icon-btn--muted': hasRealAudioTrack && isAudioMuted,
              'music-studio__icon-btn--disabled': !hasRealAudioTrack,
            }"
            :disabled="!hasRealAudioTrack"
            :aria-label="hasRealAudioTrack ? (isAudioMuted ? '取消静音' : '静音') : '导入音频后可调节音量'"
            :title="hasRealAudioTrack ? (isAudioMuted ? '取消静音' : '静音') : '导入音频后可调节音量'"
            @click="handleToggleMute"
          >
            <lucide-icon :icon="isAudioMuted ? 'VolumeX' : 'Volume2'" :size="15" aria-hidden="true" />
          </button>

          <div class="music-studio__timeline">
            <span class="music-studio__timecode">{{ formatTimecode(displayTimeSec) }}</span>
            <input
              type="range"
              class="music-studio__scrubber"
              aria-label="预览时间轴"
              :min="clipBounds.trimStartSec"
              :max="clipBounds.trimEndSec"
              step="0.05"
              :value="displayTimeSec"
              @input="handleScrubTimeline"
            />
            <span class="music-studio__timecode">{{ formatTimecode(clipBounds.trimEndSec) }}</span>
          </div>

          <span class="music-studio__dock-divider" aria-hidden="true" />

          <button
            type="button"
            class="music-studio__dock-btn"
            :class="{ 'music-studio__dock-btn--active': activePopover === 'trim' || isTrimActive }"
            :aria-expanded="activePopover === 'trim'"
            title="可视化拖拽 PCM 波形裁剪区间与首尾淡入淡出"
            @click="togglePopover('trim')"
          >
            <lucide-icon icon="SlidersHorizontal" :size="14" aria-hidden="true" />
            <span>{{ trimButtonLabel }}</span>
          </button>

          <button
            type="button"
            class="music-studio__dock-btn"
            :class="{
              'music-studio__dock-btn--active':
                isAiEnhanceDrawerOpen ||
                liveAudioFxPreset !== 'off' ||
                livePostFx.preset !== 'clean' ||
                liveCover.enabled ||
                hasActiveStoryboard,
            }"
            :aria-expanded="isAiEnhanceDrawerOpen"
            title="打开右侧 AI 增强控制抽屉（多维声场音效、电影后期、智能封面与整曲分镜）"
            @click="handleToggleAiEnhanceDrawer"
          >
            <lucide-icon icon="Sparkles" :size="14" aria-hidden="true" />
            <span>AI 增强</span>
            <span v-if="aiEnhanceDockTag" class="music-studio__pan-tag">{{ aiEnhanceDockTag }}</span>
          </button>

          <button
            type="button"
            class="music-studio__dock-btn"
            :class="{ 'music-studio__dock-btn--active': activePopover === 'lyrics' || hasActiveLyrics }"
            :aria-expanded="activePopover === 'lyrics'"
            @click="togglePopover('lyrics')"
          >
            <lucide-icon icon="FileText" :size="14" aria-hidden="true" />
            <span>歌词与文案</span>
          </button>

          <button
            type="button"
            class="music-studio__dock-btn"
            :class="{
              'music-studio__dock-btn--active': activePopover === 'safe-area' || liveScene.safeAreaPreset !== 'none',
            }"
            :aria-expanded="activePopover === 'safe-area'"
            @click="togglePopover('safe-area')"
          >
            <lucide-icon icon="Shield" :size="14" aria-hidden="true" />
            <span>{{ safeAreaButtonLabel }}</span>
          </button>

          <button
            type="button"
            class="music-studio__dock-btn"
            :class="{ 'music-studio__dock-btn--active': activePopover === 'tune' }"
            :aria-expanded="activePopover === 'tune'"
            @click="togglePopover('tune')"
          >
            <lucide-icon icon="Palette" :size="14" aria-hidden="true" />
            <span>微调</span>
          </button>
        </div>
      </section>
    </div>

    <ai-enhance-drawer
      v-model="isAiEnhanceDrawerOpen"
      :fx-preset="liveAudioFxPreset"
      :fx-intensity="liveAudioFxIntensity"
      :playback-rate="livePlaybackRate"
      :pan-readout="panReadout"
      :trim-start-sec="clipBounds.trimStartSec"
      :trim-end-sec="clipBounds.trimEndSec"
      :post-fx="livePostFx"
      :cover="liveCover"
      :has-audio-track="hasRealAudioTrack"
      :has-first-frame="hasFirstFrameRendered"
      :is-resolving-cover="isResolvingCover"
      :cover-status-message="coverStatusMessage"
      :cover-candidates="coverCandidates"
      :storyboard="liveStoryboard"
      :is-planning-storyboard="isPlanningStoryboard"
      :storyboard-status-message="storyboardStatusMessage"
      :active-storyboard-section-id="activeStoryboardSectionId"
      @select-preset="handleSelectAudioFxPreset"
      @update-intensity="handleUpdateAudioFxIntensity"
      @update-playback-rate="handleUpdateAudioPlaybackRate"
      @select-post-fx-preset="handleSelectPostFxPreset"
      @update-post-fx="handleUpdatePostFx"
      @enable-smart-cover="handleEnableSmartCover"
      @disable-cover="handleDisableCover"
      @recompute-cover-placement="handleRecomputeCoverPlacement"
      @select-cover-style="handleSelectCoverStyle"
      @select-cover-anchor="handleSelectCoverAnchor"
      @update-cover-scale="handleUpdateCoverScale"
      @select-cover-candidate="handleSelectCoverCandidate"
      @search-cover="handleSearchCover"
      @upload-custom-cover="handleUploadCustomCover"
      @apply-cover-palette="handleApplyCoverPalette"
      @generate-storyboard="handleGenerateStoryboard"
      @disable-storyboard="handleDisableStoryboard"
      @seek-storyboard-section="handleSeekStoryboardSection"
      @cycle-storyboard-transition="handleCycleStoryboardTransition"
      @request-audio-pick="handleTriggerAudioPick"
      @peek-stage="handlePeekStageFromDrawer"
    />

    <base-dialog v-model="isTemplateDialogOpen" title="存为个人模板" :width="440">
      <form class="music-studio__tpl-form" @submit.prevent="handleSaveTemplate">
        <div class="music-studio__tpl-field">
          <label class="music-studio__tpl-label" for="music-tpl-name">模板名称</label>
          <input
            id="music-tpl-name"
            v-model="templateName"
            type="text"
            class="music-studio__tpl-input"
            placeholder="例如：暗夜海面 8D 电台"
            maxlength="60"
          />
        </div>

        <div class="music-studio__tpl-field">
          <label class="music-studio__tpl-label" for="music-tpl-desc">简短备注（可选）</label>
          <input
            id="music-tpl-desc"
            v-model="templateDescription"
            type="text"
            class="music-studio__tpl-input"
            placeholder="例如：日更连载专用，16:9 横屏 + 8D"
            maxlength="120"
          />
        </div>

        <p v-if="templateError" class="music-studio__tpl-error" role="status">{{ templateError }}</p>
      </form>

      <template #footer="{ close }">
        <button type="button" class="music-studio__secondary-btn" @click="close()">取消</button>
        <button
          type="button"
          class="music-studio__primary-btn"
          :disabled="isSavingTemplate"
          @click="handleSaveTemplate"
        >
          {{ isSavingTemplate ? '保存中…' : '保存模板' }}
        </button>
      </template>
    </base-dialog>

    <export-dialog
      v-model="isExportDialogOpen"
      :aspect-ratio="liveScene.aspectRatio"
      :default-fps="liveScene.fps === 30 ? 30 : 60"
      :has-audio-track="hasRealAudioTrack"
      :audio-fx-preset="liveAudioFxPreset"
      :playback-rate="liveEffectivePlaybackRate"
      :trim-start-sec="clipBounds.trimStartSec"
      :trim-end-sec="clipBounds.trimEndSec"
      :fade-in-sec="liveTrim.fadeInSec"
      :fade-out-sec="liveTrim.fadeOutSec"
      :suggested-file-name="exportSuggestedFileName"
      :status="exportStatus"
      :progress="exportProgress"
      :result="exportResult"
      :error-message="exportErrorMessage"
      @start="handleStartExport"
      @cancel="handleCancelExport"
      @reveal="handleRevealExportedFile"
      @reset="handleResetExportState"
    />
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, useTemplateRef, watch } from 'vue';
import { storeToRefs } from 'pinia';
import {
  DEFAULT_AUDIO_FX_INTENSITY,
  DEFAULT_AUDIO_TRIM_RANGE,
  DEFAULT_MUSIC_VISUAL_SCENE,
  DEFAULT_SLOWED_PLAYBACK_RATE,
  MUSIC_AUDIO_ACCEPT_RULES,
  MUSIC_TRANSITION_STYLES,
  MUSIC_VISUAL_INSPIRATIONS,
} from '@prism-reel/shared';
import type {
  AgentChatHistoryTurn,
  AgentMusicAudioContext,
  AspectRatio,
  AudioTrimRange,
  LyricLine,
  MusicAudioFxPreset,
  MusicCoverAnchor,
  MusicCoverCandidate,
  MusicCoverStyle,
  MusicDirectorMessage,
  MusicDirectorScenePatch,
  MusicDirectorShaderStatus,
  MusicPostFxConfig,
  MusicPostFxPreset,
  MusicStoryboardSection,
  MusicTransitionStyle,
  MusicVisualAudioMeta,
  MusicVisualCoverAsset,
  MusicVisualForegroundMode,
  MusicVisualInspiration,
  MusicVisualLyricStyle,
  MusicVisualProject,
  MusicVisualSafeAreaPreset,
  MusicVisualScene,
  MusicVisualStoryboard,
  ThemePalette,
  UpdateMusicProjectInput,
} from '@prism-reel/shared';

import BaseDialog from '@/components/base/base-dialog/index.vue';
import CircleLoading from '@/components/base/circle-loading/index.vue';
import LucideIcon from '@/components/base/lucide-icon/index.vue';
import { useClickOutside } from '@/composables/use-click-outside';
import { useEscapeStack } from '@/composables/use-escape-stack';
import {
  buildRuleBasedStoryboard,
  compressImageToCoverDataUrl,
  computeSmartCoverPlacement,
  createPostFxForPreset,
  detectAudioSections,
  disposeAudioAnalysisWorker,
  evaluateStoryboardAtTime,
  extractCoverPaletteFromImage,
  generateProceduralCoverDataUrl,
  loadImageFromDataUrl,
  MusicVisualEngine,
  renderSceneThumbnail,
  resolveAnchorCoordinates,
  resolveCoverAsset,
  resolveEffectiveClipBounds,
  resolveEffectivePlaybackRate,
  resolvePostFxConfig,
  resolveStoryboardConfig,
  sampleSyntheticAudioFrame,
  WebAudioMusicPlayer,
} from '@/engine';
import type { EngineAudioFrame, ForegroundOverlayContext, ShaderTransitionSpec } from '@/engine';
import { useModelStore, useMusicVisualStore, useSettingsStore } from '@/stores';
import type { ComposerAttachment, ComposerSubmitPayload } from '@/types';
import {
  AgentRequestError,
  cancelAgentRequest,
  ExportCanceledError,
  runAgentCoverAdvice,
  runAgentMusicRequest,
  runAgentStoryboardPlan,
  runMusicVisualExport,
  toIpcPayload,
} from '@/utils';
import type { ExportProgressSnapshot, ExportRunResult, ExportTaskHandle } from '@/utils';

import {
  buildAmbientPreviewStyle,
  buildAudioMetaFromAttachment,
  formatTimecode,
  getAudioFxPresetMeta,
  getSafeAreaDisplayName,
  getShaderDisplayName,
} from '../../utils/format-helpers';
import AiEnhanceDrawer from './components/ai-enhance-drawer.vue';
import DirectorPanel from './components/director-panel.vue';
import ExportDialog from './components/export-dialog.vue';
import type { ExportDialogStartPayload } from './components/export-dialog.vue';
import LyricsPopover from './components/lyrics-popover.vue';
import SafeAreaOverlay from './components/safe-area-overlay.vue';
import SafeAreaPopover from './components/safe-area-popover.vue';
import StoryboardRibbon from './components/storyboard-ribbon.vue';
import TrimPopover from './components/trim-popover.vue';
import TunePopover from './components/tune-popover.vue';

type ActiveDockPopover = 'trim' | 'lyrics' | 'safe-area' | 'tune' | null;

/**
 * 60fps 帧循环回传给 UI 时间轴与声像标签的最小节流间隔（~12.5fps）
 */
const UI_SYNC_INTERVAL_MS = 80;

/**
 * 高频微调滑块与歌词文本编辑的 SQLite 防抖自动保存延迟（毫秒）
 */
const AUTO_SAVE_DEBOUNCE_MS = 320;

const SUPPORTED_AUDIO_EXT_REGEX = /\.(mp3|wav|flac|m4a|aac|ogg)$/i;

/**
 * 自定义 GLSL 编译失败时的最大静默自动修复次数
 */
const MAX_GLSL_REPAIR_ATTEMPTS = 2;

const musicVisualStore = useMusicVisualStore();
const { activeProject, saveStatus, errorMessage } = storeToRefs(musicVisualStore);
const { updateActiveProject, saveTemplate, consumePendingAudioFile, exitStudio } = musicVisualStore;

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
const popoverHostRef = useTemplateRef<HTMLDivElement>('popoverHostRef');
const storyboardRibbonRef = useTemplateRef<HTMLDivElement>('storyboardRibbonRef');

const inspirations = MUSIC_VISUAL_INSPIRATIONS;
const aspectRatioOptions: readonly AspectRatio[] = ['16:9', '9:16', '1:1'] as const;
const audioInputAccept = MUSIC_AUDIO_ACCEPT_RULES.join(',');

const editableTitle = ref('');
const isPlaying = ref(false);
const isWebGLSupported = ref(true);
const activePopover = ref<ActiveDockPopover>(null);
const isAiEnhanceDrawerOpen = ref(false);
const isDirectorCollapsed = ref(false);
const autoCollapsedDirectorForDrawer = ref(false);
const isPeekingFromDrawer = ref(false);
const directorBaseFeedback = ref('');
const displayTimeSec = ref(7.4);
const panReadout = ref('L·R');
const isStageDragOver = ref(false);

const directorMessages = shallowRef<MusicDirectorMessage[]>([]);
const activeVersionId = ref<string | null>(null);
const isDirectorGenerating = ref(false);
const directorStreamingStatus = ref('');
const directorStreamingReasoning = ref('');
const directorStreamingText = ref('');
const directorErrorMessage = ref('');
const directorErrorNeedsModelConfig = ref(false);

let activeDirectorRequestId = '';
let directorSessionSeq = 0;
let pendingDirectorAfterSettings: { prompt: string; modelId: string | null } | null = null;

const liveScene = ref<MusicVisualScene>({
  ...DEFAULT_MUSIC_VISUAL_SCENE,
  palette: { ...DEFAULT_MUSIC_VISUAL_SCENE.palette },
  postFx: { ...resolvePostFxConfig(DEFAULT_MUSIC_VISUAL_SCENE.postFx) },
});
const livePostFx = computed<MusicPostFxConfig>(() => resolvePostFxConfig(liveScene.value.postFx));
const liveCover = computed<MusicVisualCoverAsset>(() => resolveCoverAsset(liveScene.value.cover));
const liveStoryboard = computed<MusicVisualStoryboard>(() => resolveStoryboardConfig(liveScene.value.storyboard));
const hasActiveStoryboard = computed<boolean>(
  () => liveStoryboard.value.enabled && liveStoryboard.value.sections.length > 0
);
const activeStoryboardSection = computed<MusicStoryboardSection | null>(() => {
  if (!hasActiveStoryboard.value) {
    return null;
  }
  return (
    liveStoryboard.value.sections.find((item) => item.id === activeStoryboardSectionId.value) ??
    liveStoryboard.value.sections[0] ??
    null
  );
});
const activeStoryboardSummary = computed<string>(() => {
  const sec = activeStoryboardSection.value;
  if (!sec) {
    return '';
  }
  const shaderLabel = sec.scenePatch.shaderId ? getShaderDisplayName(sec.scenePatch.shaderId) : '延续项目基准';
  return `${sec.label} · ${shaderLabel}`;
});
const isPlanningStoryboard = ref(false);
const storyboardStatusMessage = ref('');
const activeStoryboardSectionId = ref<string | null>(null);
const hasFirstFrameRendered = ref(false);
const isResolvingCover = ref(false);
const coverStatusMessage = ref('');
const coverCandidates = shallowRef<MusicCoverCandidate[]>([]);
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

const isTemplateDialogOpen = ref(false);
const isSavingTemplate = ref(false);
const templateName = ref('');
const templateDescription = ref('');
const templateError = ref('');

/**
 * 切景与 AI 版本恢复的双着色器 GPU 平滑转场时长（毫秒）
 */
const SHADER_TRANSITION_DURATION_MS = 650;

interface ActiveShaderTransition {
  fromScene: MusicVisualScene;
  startedAt: number;
  durationMs: number;
  style: MusicTransitionStyle;
}

let stageEngine: MusicVisualEngine | null = null;
const audioPlayer = new WebAudioMusicPlayer();
let rafId = 0;
let transitionRafId = 0;
let activeShaderTransition: ActiveShaderTransition | null = null;
let loadedCoverImage: HTMLImageElement | null = null;
let loadedCoverDataUrl = '';
let coverDecodeSeq = 0;
let coverResolveSeq = 0;
let storyboardPlanSeq = 0;
let lastFrameTimestamp = 0;
let lastUiSyncTimestamp = 0;
let previewTimeSec = 7.4;
let stageDragDepth = 0;
let audioLoadSeq = 0;
let lyricResolveSeq = 0;
let wantAutoPlayAfterLoad = false;
let isStartingAudioSync = false;

let pendingSavePatch: Omit<UpdateMusicProjectInput, 'id'> | null = null;
let pendingSaveTimer: ReturnType<typeof setTimeout> | null = null;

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

const hasActiveLyrics = computed<boolean>(() => liveScene.value.lyricStyle !== 'hidden' && liveLyrics.value.length > 0);

const saveStatusLabel = computed<string>(() => {
  if (saveStatus.value === 'saving') {
    return '保存中…';
  }
  if (saveStatus.value === 'error') {
    return errorMessage.value || '保存失败';
  }
  return '已自动保存';
});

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
 * 组装当前帧前景渲染上下文（纯普通对象，零响应式代理）
 */
const buildForegroundOverlay = (): ForegroundOverlayContext => ({
  trackTitle: liveTrackTitle.value || editableTitle.value || activeProject.value?.name || '未命名音乐视效',
  artist: liveArtist.value,
  channelWatermark: liveScene.value.channelWatermark,
  enable8D: liveEnable8D.value,
  audioFxLabel: activeAudioFxMeta.value.overlayTag,
  lyrics: liveLyrics.value,
  coverImage: liveCover.value.enabled ? loadedCoverImage : null,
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

  const audio = activeProject.value?.audio;
  return sampleSyntheticAudioFrame(timeSec, {
    enable8D: liveEnable8D.value,
    panSpeedHz: audio?.panSpeedHz,
    durationSec: audio?.durationSec,
    trim: liveTrim.value,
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
  const sbFrame = evaluateStoryboardAtTime(liveScene.value, timeSec);
  const transition = sbFrame.transition ?? resolveCurrentShaderTransition(performance.now());
  stageEngine.renderAt(timeSec, audioFrame, sbFrame.activeScene, buildForegroundOverlay(), dpr, transition);
  if (!animated) {
    panReadout.value = formatPanIndicator(liveEnable8D.value, audioFrame.pan);
    activeStoryboardSectionId.value = sbFrame.activeSection?.id ?? null;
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
    fromScene: cloneSceneDraft(fromScene),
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

    const bounds = clipBounds.value;
    previewTimeSec += deltaSec * liveEffectivePlaybackRate.value;
    if (previewTimeSec >= bounds.trimEndSec || previewTimeSec < bounds.trimStartSec) {
      previewTimeSec = bounds.trimStartSec;
    }
  }

  const audioFrame = resolveAudioFrameAt(previewTimeSec, true);
  const sbFrame = evaluateStoryboardAtTime(liveScene.value, previewTimeSec);
  if (stageEngine) {
    const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
    const transition = sbFrame.transition ?? resolveCurrentShaderTransition(performance.now());
    stageEngine.renderAt(previewTimeSec, audioFrame, sbFrame.activeScene, buildForegroundOverlay(), dpr, transition);
  }

  if (timestamp - lastUiSyncTimestamp >= UI_SYNC_INTERVAL_MS) {
    lastUiSyncTimestamp = timestamp;
    displayTimeSec.value = previewTimeSec;
    panReadout.value = formatPanIndicator(liveEnable8D.value, audioFrame.pan);
    activeStoryboardSectionId.value = sbFrame.activeSection?.id ?? null;
  }

  rafId = requestAnimationFrame(tickPlayback);
};

/**
 * 初始化双层舞台渲染引擎并绘制确定性首帧
 */
const initStageEngine = (): void => {
  const bgCanvas = bgCanvasRef.value;
  const fgCanvas = fgCanvasRef.value;
  if (!bgCanvas || !fgCanvas || stageEngine) {
    return;
  }

  stageEngine = new MusicVisualEngine(bgCanvas, fgCanvas, false);
  isWebGLSupported.value = stageEngine.isWebGLSupported;
  renderStageAt(previewTimeSec, false);
  hasFirstFrameRendered.value = true;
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
 * 将本地待持久化变更立即刷新写入 SQLite
 */
const flushPendingSave = async (): Promise<void> => {
  if (pendingSaveTimer !== null) {
    clearTimeout(pendingSaveTimer);
    pendingSaveTimer = null;
  }

  const patch = pendingSavePatch;
  pendingSavePatch = null;
  if (!patch || !activeProject.value) {
    return;
  }

  try {
    await updateActiveProject(patch);
  } catch {
    // 错误状态已由 Store 同步到顶栏 saveStatusLabel。
  }
};

/**
 * 合并高频编辑字段并以 320ms 防抖写入本地 SQLite，避免拖动滑块或打字期间频繁触发 IPC
 */
const scheduleDebouncedSave = (patch: Omit<UpdateMusicProjectInput, 'id'>): void => {
  pendingSavePatch = {
    ...(pendingSavePatch ?? {}),
    ...patch,
  };
  if (pendingSaveTimer !== null) {
    clearTimeout(pendingSaveTimer);
  }
  pendingSaveTimer = setTimeout(() => {
    void flushPendingSave();
  }, AUTO_SAVE_DEBOUNCE_MS);
};

/**
 * 立即落盘一次关键状态变更（会先合并并清空尚未执行的防抖草稿，防止新旧状态互相覆盖）
 */
const commitProjectPatchNow = async (patch: Omit<UpdateMusicProjectInput, 'id'>): Promise<void> => {
  if (pendingSaveTimer !== null) {
    clearTimeout(pendingSaveTimer);
    pendingSaveTimer = null;
  }
  const mergedPatch: Omit<UpdateMusicProjectInput, 'id'> = {
    ...(pendingSavePatch ?? {}),
    ...patch,
  };
  pendingSavePatch = null;

  try {
    await updateActiveProject(mergedPatch);
  } catch {
    // 失败提示已同步至顶栏 saveStatusLabel。
  }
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
}): Promise<void> => {
  const api = window.electronAPI?.musicVisual;
  if (!api?.resolveLyrics) {
    return;
  }

  const seq = ++lyricResolveSeq;
  isResolvingLyrics.value = true;
  lyricStatusMessage.value = '正在扫描内嵌标签、同名 .lrc 与 LRCLIB 同步歌词…';

  try {
    const resolved = await api.resolveLyrics({
      localPath: options.localPath,
      trackTitle: options.trackTitle,
      artist: options.artist,
      durationSec: options.durationSec,
      allowOnline: true,
    });
    if (seq !== lyricResolveSeq || !activeProject.value) {
      return;
    }

    lyricStatusMessage.value = resolved.message;

    const patch: Omit<UpdateMusicProjectInput, 'id'> = {};
    let shouldRedraw = false;

    if (activeProject.value.audio && (resolved.trackTitle || resolved.artist)) {
      const nextAudio: MusicVisualAudioMeta = {
        ...activeProject.value.audio,
        trackTitle: resolved.trackTitle || activeProject.value.audio.trackTitle,
        artist: resolved.artist || activeProject.value.audio.artist,
        durationSec: analyzedDurationSec.value || activeProject.value.audio.durationSec,
        trim: { ...liveTrim.value },
        enable8D: liveEnable8D.value,
      };
      liveTrackTitle.value = nextAudio.trackTitle;
      liveArtist.value = nextAudio.artist;
      patch.audio = nextAudio;
      shouldRedraw = true;
    }

    if (resolved.lyrics.length > 0 && (options.overwriteExisting || liveLyrics.value.length === 0)) {
      liveLyrics.value = resolved.lyrics;
      patch.lyrics = resolved.lyrics;
      if (liveScene.value.lyricStyle === 'hidden') {
        const nextScene: MusicVisualScene = {
          ...cloneSceneDraft(liveScene.value),
          lyricStyle: 'focus-depth',
        };
        liveScene.value = nextScene;
        patch.scene = nextScene;
      }
      shouldRedraw = true;
    }

    if (shouldRedraw) {
      requestStaticRedraw();
    }
    if (Object.keys(patch).length > 0) {
      await commitProjectPatchNow(patch);
    }
  } catch {
    if (seq === lyricResolveSeq) {
      lyricStatusMessage.value = '自动匹配歌词暂不可用，可手动导入 .lrc 或填入示例';
    }
  } finally {
    if (seq === lyricResolveSeq) {
      isResolvingLyrics.value = false;
    }
  }
};

/**
 * 将音频二进制送入 Web Audio 解码与独立 Web Worker 离线分析，并同步刷新时长、波形与 8D 图谱
 */
const decodeAndAnalyzeAudioBytes = async (
  rawBytes: ArrayBuffer,
  audioMeta: MusicVisualAudioMeta,
  options: {
    resetTrim: boolean;
    resolveLyricsMode: 'overwrite' | 'if-empty' | 'skip';
    mimeType?: string;
    autoPlay?: boolean;
  }
): Promise<void> => {
  const seq = ++audioLoadSeq;
  isAnalyzingAudio.value = true;
  audioAnalysisError.value = '';
  wantAutoPlayAfterLoad = Boolean(options.autoPlay);
  audioPlayer.pause();
  isPlaying.value = false;
  stopPlaybackLoop();

  try {
    const analyzed = await audioPlayer.loadAudioBytes(rawBytes, options.mimeType ?? '');
    if (seq !== audioLoadSeq || !activeProject.value) {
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

    liveTrim.value = nextTrim;
    analyzedDurationSec.value = roundedDuration;
    analyzedBpm.value = analyzed.bpm;
    waveformPeaks.value = analyzed.waveformPeaks;
    hasRealAudioTrack.value = true;

    audioPlayer.setTrimRange(nextTrim);
    audioPlayer.setAudioFx({
      preset: liveAudioFxPreset.value,
      intensity: liveAudioFxIntensity.value,
      playbackRate: livePlaybackRate.value,
      panSpeedHz: audioMeta.panSpeedHz,
      reverbMix: audioMeta.reverbMix,
    });
    audioPlayer.setMuted(isAudioMuted.value);

    const startPos = audioPlayer.seek(nextTrim.startSec);
    previewTimeSec = startPos;
    displayTimeSec.value = startPos;
    renderStageAt(previewTimeSec, false);

    // 若本次为新导入音频，或用户在加载期间已点击播放，则就绪瞬间立即开始真实出声播放。
    if (wantAutoPlayAfterLoad || isPlaying.value) {
      wantAutoPlayAfterLoad = false;
      const started = await audioPlayer.play(startPos);
      if (started && seq === audioLoadSeq) {
        isPlaying.value = true;
        lastFrameTimestamp = 0;
        lastUiSyncTimestamp = 0;
        if (rafId === 0) {
          rafId = requestAnimationFrame(tickPlayback);
        }
      }
    }

    const updatedAudio: MusicVisualAudioMeta = {
      ...audioMeta,
      durationSec: roundedDuration,
      trim: nextTrim,
      enable8D: liveEnable8D.value,
      fxPreset: liveAudioFxPreset.value,
      fxIntensity: liveAudioFxIntensity.value,
      playbackRate: liveEffectivePlaybackRate.value,
    };
    await commitProjectPatchNow({ audio: updatedAudio });

    if (options.resolveLyricsMode !== 'skip') {
      void runAutoResolveLyrics({
        localPath: updatedAudio.localPath,
        trackTitle: updatedAudio.trackTitle,
        artist: updatedAudio.artist,
        durationSec: roundedDuration,
        overwriteExisting: options.resolveLyricsMode === 'overwrite',
      });
    }
  } catch (error) {
    if (seq === audioLoadSeq) {
      hasRealAudioTrack.value = false;
      analyzedDurationSec.value = 0;
      analyzedBpm.value = 0;
      waveformPeaks.value = new Float32Array(0);
      const detail = error instanceof Error && error.message ? `（${error.message}）` : '';
      audioAnalysisError.value = `音频解码失败，请确认文件为有效 MP3 / WAV / FLAC 音轨${detail}`;
    }
  } finally {
    if (seq === audioLoadSeq) {
      isAnalyzingAudio.value = false;
    }
  }
};

/**
 * 统一处理用户通过按钮、输入框或拖拽导入的单个本地音频 File
 */
const importAudioFileToStudio = async (file: File): Promise<void> => {
  const current = activeProject.value;
  if (!current) {
    return;
  }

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

  const nextAudio = buildAudioMetaFromAttachment(attachment, liveEnable8D.value);
  if (!nextAudio.artist && liveArtist.value) {
    nextAudio.artist = liveArtist.value;
  }

  // 立即进入平滑解析态并冻结舞台时间轴，避免在 Web Worker 解码前闪跳重绘造成视觉抖动
  isAnalyzingAudio.value = true;
  audioAnalysisError.value = '';
  audioPlayer.pause();
  isPlaying.value = false;
  stopPlaybackLoop();

  liveTrackTitle.value = nextAudio.trackTitle;
  liveArtist.value = nextAudio.artist;
  lyricStatusMessage.value = '';
  let staleStoryboardPatch: MusicVisualScene | undefined;
  if (liveScene.value.storyboard?.enabled) {
    staleStoryboardPatch = {
      ...cloneSceneDraft(liveScene.value),
      storyboard: {
        ...resolveStoryboardConfig(liveScene.value.storyboard),
        enabled: false,
      },
    };
    liveScene.value = staleStoryboardPatch;
    activeStoryboardSectionId.value = null;
    storyboardStatusMessage.value = '已切换新曲目，可重新一键生成匹配的整曲情绪分镜';
  }

  let rawBytes: ArrayBuffer;
  try {
    rawBytes = await file.arrayBuffer();
  } catch {
    isAnalyzingAudio.value = false;
    audioAnalysisError.value = '读取本地音频文件失败，请重新选择或拖入音频。';
    return;
  }

  await commitProjectPatchNow({
    audio: nextAudio,
    ...(staleStoryboardPatch ? { scene: staleStoryboardPatch } : {}),
  });
  await decodeAndAnalyzeAudioBytes(rawBytes, nextAudio, {
    resetTrim: true,
    resolveLyricsMode: 'overwrite',
    mimeType: file.type,
    autoPlay: true,
  });
};

/**
 * 尝试为刚打开的项目恢复真实音频（优先消费起始页暂存 File，否则从本地磁盘路径安全重读）
 */
const hydrateAudioForProject = async (project: MusicVisualProject): Promise<void> => {
  audioPlayer.clearTrack();
  hasRealAudioTrack.value = false;
  analyzedDurationSec.value = 0;
  analyzedBpm.value = 0;
  waveformPeaks.value = new Float32Array(0);
  audioAnalysisError.value = '';
  lyricStatusMessage.value = '';
  wantAutoPlayAfterLoad = false;

  const stagedFile = consumePendingAudioFile();
  if (stagedFile && project.audio) {
    const rawBytes = await stagedFile.arrayBuffer();
    await decodeAndAnalyzeAudioBytes(rawBytes, project.audio, {
      resetTrim: project.audio.durationSec <= 0,
      resolveLyricsMode: project.lyrics.length === 0 ? 'if-empty' : 'skip',
      mimeType: stagedFile.type,
      autoPlay: true,
    });
    return;
  }

  if (project.audio?.localPath) {
    if (!window.electronAPI?.musicVisual?.readAudioFile) {
      audioAnalysisError.value = '当前会话缺少本地音频桥接，请重启 pnpm dev 或点击重新选择音频';
      return;
    }

    const seq = audioLoadSeq;
    isAnalyzingAudio.value = true;
    try {
      const payload = await window.electronAPI.musicVisual.readAudioFile(project.audio.localPath);
      if (seq !== audioLoadSeq || activeProject.value?.id !== project.id) {
        return;
      }
      const copy = payload.data.slice().buffer;
      await decodeAndAnalyzeAudioBytes(copy, project.audio, {
        resetTrim: project.audio.durationSec <= 0,
        resolveLyricsMode: project.lyrics.length === 0 ? 'if-empty' : 'skip',
        autoPlay: false,
      });
    } catch {
      if (activeProject.value?.id === project.id) {
        isAnalyzingAudio.value = false;
        audioAnalysisError.value = '原本地音频路径已失效，请点击重新选择音频';
      }
    }
    return;
  }

  if (project.audio && !project.audio.localPath) {
    audioAnalysisError.value = '该项目未记录本地磁盘路径，请重新选择音频以恢复声音与波形';
  }
};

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
  coverResolveSeq += 1;
  isPlanningStoryboard.value = false;
  storyboardStatusMessage.value = '';
  storyboardPlanSeq += 1;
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
  previewTimeSec = project.audio
    ? bounds.trimStartSec
    : Math.min(bounds.trimEndSec, Math.max(bounds.trimStartSec, 7.4));
  displayTimeSec.value = previewTimeSec;
  activeStoryboardSectionId.value = evaluateStoryboardAtTime(liveScene.value, previewTimeSec).activeSection?.id ?? null;
};

/**
 * 关闭当前展开的底部 Dock 轻弹层
 */
const closePopover = (): void => {
  activePopover.value = null;
};

/**
 * 切换指定底部轻弹层展开态
 */
const togglePopover = (target: Exclude<ActiveDockPopover, null>): void => {
  activePopover.value = activePopover.value === target ? null : target;
};

/**
 * 切换右侧「AI 增强」无遮罩抽屉展开态（展开时自动收起底部小弹层，中窄屏下自动临时收起左侧导演栏以释放大舞台）
 */
const handleToggleAiEnhanceDrawer = (): void => {
  if (!isAiEnhanceDrawerOpen.value) {
    activePopover.value = null;
    isPeekingFromDrawer.value = false;
  }
  isAiEnhanceDrawerOpen.value = !isAiEnhanceDrawerOpen.value;
};

/**
 * 手动折叠左侧 AI 视觉导演栏，给舞台预览腾出更大宽度
 */
const handleManualCollapseDirector = (): void => {
  isDirectorCollapsed.value = true;
  autoCollapsedDirectorForDrawer.value = false;
};

/**
 * 手动展开左侧 AI 视觉导演栏
 */
const handleManualExpandDirector = (): void => {
  isDirectorCollapsed.value = false;
  autoCollapsedDirectorForDrawer.value = false;
};

/**
 * 从右侧「AI 增强」抽屉顶栏一键暂隐看大图（保留抽屉滚动位置与当前播放状态，点击右侧悬浮胶囊即可无缝返回）
 */
const handlePeekStageFromDrawer = (): void => {
  isPeekingFromDrawer.value = true;
  isAiEnhanceDrawerOpen.value = false;
};

/**
 * 从全幅看图暂隐态一键回到「AI 增强」控制抽屉原调节处
 */
const handleReturnFromPeekDrawer = (): void => {
  isPeekingFromDrawer.value = false;
  activePopover.value = null;
  isAiEnhanceDrawerOpen.value = true;
};

watch(isAiEnhanceDrawerOpen, (open) => {
  if (open) {
    isPeekingFromDrawer.value = false;
    const viewportWidth = typeof window !== 'undefined' ? window.innerWidth : 1920;
    if (viewportWidth < 1620 && !isDirectorCollapsed.value) {
      isDirectorCollapsed.value = true;
      autoCollapsedDirectorForDrawer.value = true;
    }
    return;
  }

  // 正常关闭抽屉时自动恢复因抽屉而临时收起的左侧导演栏；若处于「暂隐看图」模式则保持全幅大舞台。
  if (!isPeekingFromDrawer.value && autoCollapsedDirectorForDrawer.value) {
    isDirectorCollapsed.value = false;
    autoCollapsedDirectorForDrawer.value = false;
  }
});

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

  if (isAnalyzingAudio.value && !audioPlayer.hasLoadedTrack) {
    // 若用户趁后台分析期间抢先点击播放，标记就绪后自动拉起真实音频。
    wantAutoPlayAfterLoad = true;
  }

  if (audioPlayer.hasLoadedTrack) {
    const started = await audioPlayer.play(previewTimeSec);
    if (!started) {
      audioAnalysisError.value = '音频上下文未能启动，请再点一次播放按钮';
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
  isAudioMuted.value = !isAudioMuted.value;
  audioPlayer.setMuted(isAudioMuted.value);
};

/**
 * 精确跳转至指定时刻并同步更新真实音频播放头与双层舞台画布
 */
const handleSeekTo = (nextSec: number): void => {
  const bounds = clipBounds.value;
  const clamped = Math.min(bounds.trimEndSec, Math.max(bounds.trimStartSec, nextSec));
  previewTimeSec = audioPlayer.hasLoadedTrack ? audioPlayer.seek(clamped) : clamped;
  displayTimeSec.value = previewTimeSec;
  renderStageAt(previewTimeSec, isPlaying.value);
};

/**
 * 拖动时间轴滑块时立即确定性跳转到对应时刻并重绘双层画布
 */
const handleScrubTimeline = (event: Event): void => {
  const nextSec = Number((event.target as HTMLInputElement | null)?.value);
  if (!Number.isFinite(nextSec)) {
    return;
  }
  handleSeekTo(nextSec);
};

/**
 * 实时响应波形裁剪拖拽（零延迟更新播放循环边界与画布进度）
 */
const handleLiveTrimChange = (nextTrim: AudioTrimRange): void => {
  liveTrim.value = { ...nextTrim };
  audioPlayer.setTrimRange(nextTrim);
  requestStaticRedraw();
};

/**
 * 裁剪拖拽结束或套用快捷高潮预设后立即将裁剪区间落盘至 SQLite
 */
const handleCommitTrim = async (nextTrim: AudioTrimRange): Promise<void> => {
  liveTrim.value = { ...nextTrim };
  audioPlayer.setTrimRange(nextTrim);
  const current = activeProject.value;
  if (!current?.audio) {
    return;
  }
  await commitProjectPatchNow({
    audio: {
      ...current.audio,
      durationSec: analyzedDurationSec.value || current.audio.durationSec,
      trim: { ...nextTrim },
      enable8D: liveEnable8D.value,
      fxPreset: liveAudioFxPreset.value,
      fxIntensity: liveAudioFxIntensity.value,
      playbackRate: liveEffectivePlaybackRate.value,
    },
  });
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
 * 失焦或回车提交项目标题修改并写入本地 SQLite
 */
const handleCommitTitle = async (): Promise<void> => {
  const current = activeProject.value;
  if (!current) {
    return;
  }

  const normalized = editableTitle.value.trim();
  if (!normalized) {
    editableTitle.value = current.name;
    return;
  }
  if (normalized === current.name) {
    return;
  }

  if (!current.audio) {
    liveTrackTitle.value = normalized;
    requestStaticRedraw();
  }
  await commitProjectPatchNow({ name: normalized });
};

/**
 * 回车后主动失焦以复用统一标题保存逻辑
 */
const handleBlurTitle = (event: KeyboardEvent): void => {
  const target = event.target;
  if (target instanceof HTMLInputElement) {
    target.blur();
  }
};

/**
 * 切换画幅并即时持久化到本地 SQLite，若已启用 AI 自动择位封面则同步安全重算坐标
 */
const handleChangeAspectRatio = async (aspectRatio: AspectRatio): Promise<void> => {
  if (liveScene.value.aspectRatio === aspectRatio) {
    return;
  }

  const nextScene: MusicVisualScene = {
    ...cloneSceneDraft(liveScene.value),
    aspectRatio,
  };
  if (nextScene.cover?.enabled && nextScene.cover.placementMode === 'auto-ai') {
    const advice = computeSmartCoverPlacement(nextScene, hasActiveLyrics.value);
    nextScene.cover = {
      ...nextScene.cover,
      placement: advice.placement,
    };
  }
  liveScene.value = nextScene;
  requestStaticRedraw();

  await commitProjectPatchNow({
    scene: nextScene,
    coverDataUrl: renderSceneThumbnail(nextScene, 480, 300),
  });
};

/**
 * 切换首发 WebGL2 背景着色器与色板，触发双着色器交叉溶解并同步刷新 SQLite 封面缩略图
 */
const handleSwitchShaderPreset = async (inspiration: MusicVisualInspiration): Promise<void> => {
  const prevScene = cloneSceneDraft(liveScene.value);
  const nextScene: MusicVisualScene = {
    ...prevScene,
    shaderId: inspiration.scene.shaderId,
    palette: { ...inspiration.scene.palette },
    foregroundMode: inspiration.scene.foregroundMode,
  };
  delete nextScene.customFragmentShader;
  liveScene.value = nextScene;
  activeVersionId.value = null;
  if (hasActiveStoryboard.value) {
    const segName = activeStoryboardSection.value?.label ?? '当前段落';
    directorBaseFeedback.value = `已将「项目基准」切换为「${inspiration.title}」；当前画面仍由分镜「${segName}」接管，暂停分镜即可直接预览基准画面。`;
  } else {
    directorBaseFeedback.value = '';
  }
  if (prevScene.shaderId !== nextScene.shaderId || prevScene.palette.c1 !== nextScene.palette.c1) {
    startShaderTransition(prevScene, 'crossfade');
  } else {
    requestStaticRedraw();
  }

  await commitProjectPatchNow({
    scene: nextScene,
    coverDataUrl: renderSceneThumbnail(nextScene, 480, 300),
  });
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
 * 将当前多声场配置同步至实时播放器并持久化到当前项目的本地音频元数据
 */
const syncAudioFxToPlayerAndStore = (immediate: boolean): void => {
  const currentAudio = activeProject.value?.audio;
  audioPlayer.setAudioFx({
    preset: liveAudioFxPreset.value,
    intensity: liveAudioFxIntensity.value,
    playbackRate: livePlaybackRate.value,
    panSpeedHz: currentAudio?.panSpeedHz ?? 0.16,
    reverbMix: currentAudio?.reverbMix ?? 0.28,
  });
  requestStaticRedraw();

  if (!currentAudio) {
    return;
  }

  const nextAudio: MusicVisualAudioMeta = {
    ...currentAudio,
    durationSec: analyzedDurationSec.value || currentAudio.durationSec,
    trim: { ...liveTrim.value },
    enable8D: liveEnable8D.value,
    fxPreset: liveAudioFxPreset.value,
    fxIntensity: liveAudioFxIntensity.value,
    playbackRate: liveEffectivePlaybackRate.value,
  };
  if (immediate) {
    void commitProjectPatchNow({ audio: nextAudio });
  } else {
    scheduleDebouncedSave({ audio: nextAudio });
  }
};

/**
 * 在「AI 增强」控制面板切换空间/氛围声场预设
 */
const handleSelectAudioFxPreset = (preset: MusicAudioFxPreset): void => {
  if (liveAudioFxPreset.value === preset) {
    return;
  }
  const meta = getAudioFxPresetMeta(preset);
  liveAudioFxPreset.value = preset;
  if (preset !== 'off' && liveAudioFxIntensity.value <= 0.05) {
    liveAudioFxIntensity.value = meta.defaultIntensity;
  }
  if (preset === 'slowed-reverb') {
    livePlaybackRate.value = resolveEffectivePlaybackRate(preset, livePlaybackRate.value);
  }
  syncAudioFxToPlayerAndStore(true);
};

/**
 * 实时拖动声场强度滑块并防抖落盘
 */
const handleUpdateAudioFxIntensity = (intensity: number): void => {
  liveAudioFxIntensity.value = intensity;
  syncAudioFxToPlayerAndStore(false);
};

/**
 * 实时拖动 Slowed + Reverb 慢放倍速滑块并防抖落盘
 */
const handleUpdateAudioPlaybackRate = (rate: number): void => {
  livePlaybackRate.value = resolveEffectivePlaybackRate('slowed-reverb', rate);
  syncAudioFxToPlayerAndStore(false);
};

/**
 * 在「AI 增强」控制面板切换电影后期与虚拟镜头档位（纯净原画 / 电影胶片 / 高能现场）并立即落盘
 */
const handleSelectPostFxPreset = (preset: MusicPostFxPreset): void => {
  const nextPostFx = createPostFxForPreset(preset);
  const nextScene: MusicVisualScene = {
    ...cloneSceneDraft(liveScene.value),
    postFx: nextPostFx,
  };
  liveScene.value = nextScene;
  requestStaticRedraw();
  void commitProjectPatchNow({
    scene: nextScene,
    coverDataUrl: renderSceneThumbnail(nextScene, 480, 300),
  });
};

/**
 * 实时微调电影后期四维光学滑块（泛光 / 颗粒 / 色散 / 镜头脉冲）并防抖落盘
 */
const handleUpdatePostFx = (patch: Partial<MusicPostFxConfig>): void => {
  const currentPostFx = resolvePostFxConfig(liveScene.value.postFx);
  const nextPostFx = resolvePostFxConfig({
    ...currentPostFx,
    ...patch,
  });
  const nextScene: MusicVisualScene = {
    ...cloneSceneDraft(liveScene.value),
    postFx: nextPostFx,
  };
  liveScene.value = nextScene;
  requestStaticRedraw();
  scheduleDebouncedSave({
    scene: nextScene,
    coverDataUrl: renderSceneThumbnail(nextScene, 480, 300),
  });
};

/**
 * 异步同步封面图像解码缓存（非响应式普通变量，绝不污染 60fps rAF 渲染循环）
 */
const syncCoverImageCache = async (dataUrl: string): Promise<HTMLImageElement | null> => {
  const trimmed = dataUrl.trim();
  if (!trimmed) {
    coverDecodeSeq += 1;
    loadedCoverImage = null;
    loadedCoverDataUrl = '';
    return null;
  }
  if (trimmed === loadedCoverDataUrl && loadedCoverImage) {
    return loadedCoverImage;
  }

  const seq = ++coverDecodeSeq;
  const img = await loadImageFromDataUrl(trimmed);
  if (seq !== coverDecodeSeq) {
    return null;
  }
  loadedCoverImage = img;
  loadedCoverDataUrl = img ? trimmed : '';
  if (img && liveCover.value.enabled) {
    requestStaticRedraw();
  }
  return img;
};

/**
 * 压缩封面图并萃取暗场协调色板，确保落盘 SQLite 体积紧凑且离线导出零外部依赖
 */
const prepareCompressedCoverPayload = async (
  rawDataUrl: string
): Promise<{ dataUrl: string; image: HTMLImageElement; extractedPalette?: ThemePalette } | null> => {
  const rawImg = await loadImageFromDataUrl(rawDataUrl);
  if (!rawImg) {
    return null;
  }
  const compressedUrl = compressImageToCoverDataUrl(rawImg, 640, 0.86) || rawDataUrl;
  const finalImg = compressedUrl === rawDataUrl ? rawImg : ((await loadImageFromDataUrl(compressedUrl)) ?? rawImg);
  const extractedPalette = extractCoverPaletteFromImage(finalImg) ?? undefined;
  return {
    dataUrl: compressedUrl,
    image: finalImg,
    ...(extractedPalette ? { extractedPalette } : {}),
  };
};

/**
 * 结合当前 WebGL2/Canvas 实拍九宫格亮度分布，向 AI 导演或离线构图引擎求解最佳封面落位与形态
 */
const resolveSmartPlacementForCurrentStage = async () => {
  const metrics = stageEngine
    ? stageEngine.sampleCompositionMetrics(
        previewTimeSec,
        resolveAudioFrameAt(previewTimeSec, false),
        liveScene.value,
        buildForegroundOverlay(),
        1
      )
    : null;

  const baselineAdvice = computeSmartCoverPlacement(liveScene.value, hasActiveLyrics.value, metrics);
  const readyModel = resolveReadyModelProfile(null);
  if (!readyModel) {
    return baselineAdvice;
  }

  const aiAdvice = await runAgentCoverAdvice(
    {
      type: 'music-cover-advise',
      requestId: `cover-advise-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      modelId: readyModel.id,
      currentScene: cloneSceneDraft(liveScene.value),
      audioContext: buildAgentAudioContext(),
      hasLyrics: hasActiveLyrics.value,
      ...(metrics ? { compositionMetrics: metrics } : {}),
    },
    6_500
  );

  if (!aiAdvice) {
    return baselineAdvice;
  }

  // 抖音竖屏安全区硬性守卫：即便模型建议偏右，仍按安全区锚点坐标兜底，绝不遮挡平台交互栏
  const safeCoords =
    liveScene.value.aspectRatio === '9:16' && liveScene.value.safeAreaPreset === 'douyin'
      ? resolveAnchorCoordinates(
          aiAdvice.placement.anchor === 'top-right' ? 'top-left' : aiAdvice.placement.anchor,
          liveScene.value.aspectRatio,
          liveScene.value.safeAreaPreset,
          aiAdvice.style
        )
      : { xRatio: aiAdvice.placement.xRatio, yRatio: aiAdvice.placement.yRatio };

  return {
    ...aiAdvice,
    placement: {
      ...aiAdvice.placement,
      xRatio: safeCoords.xRatio,
      yRatio: safeCoords.yRatio,
      reason: aiAdvice.placement.reason || baselineAdvice.placement.reason,
    },
  };
};

/**
 * 按需开启智能封面融合（仅在首次渲染完成 + 音频就绪后可点击：4 级零 Key 找图 + AI 画面择位）
 */
const handleEnableSmartCover = async (): Promise<void> => {
  if (!hasRealAudioTrack.value || !hasFirstFrameRendered.value || isResolvingCover.value) {
    return;
  }

  const seq = ++coverResolveSeq;
  isResolvingCover.value = true;
  coverStatusMessage.value = '正在感知当前画布光影暗区并寻找适配封面…';

  try {
    const advice = await resolveSmartPlacementForCurrentStage();
    if (seq !== coverResolveSeq || !activeProject.value) {
      return;
    }

    const coverApi = window.electronAPI?.musicVisual;
    const resolved = coverApi?.resolveCover
      ? await coverApi.resolveCover({
          localPath: activeProject.value.audio?.localPath ?? null,
          trackTitle: liveTrackTitle.value || activeProject.value.name,
          artist: liveArtist.value,
          durationSec: analyzedDurationSec.value || activeProject.value.audio?.durationSec || 0,
          ...(advice.moodQuery ? { moodKeywords: advice.moodQuery } : {}),
          allowOnline: true,
        })
      : {
          primary: null,
          candidates: [],
          source: 'none' as const,
          searchQuery: advice.moodQuery ?? '',
          message: '当前为纯浏览器模式，已生成本地程序艺术封套',
        };

    if (seq !== coverResolveSeq || !activeProject.value) {
      return;
    }

    let finalSource: MusicVisualCoverAsset['source'] = 'procedural';
    let finalAttribution: string | undefined;
    let rawDataUrl = '';

    if (resolved.primary?.dataUrl) {
      finalSource = resolved.primary.source;
      finalAttribution = resolved.primary.attribution;
      rawDataUrl = resolved.primary.dataUrl;
    } else {
      rawDataUrl = generateProceduralCoverDataUrl(
        liveTrackTitle.value || activeProject.value.name,
        liveArtist.value,
        liveScene.value.palette
      );
    }

    const prepared = await prepareCompressedCoverPayload(rawDataUrl);
    if (seq !== coverResolveSeq || !activeProject.value || !prepared) {
      return;
    }

    loadedCoverImage = prepared.image;
    loadedCoverDataUrl = prepared.dataUrl;
    coverCandidates.value = resolved.candidates;
    coverStatusMessage.value = resolved.message;

    const prevScene = cloneSceneDraft(liveScene.value);
    const nextCover: MusicVisualCoverAsset = {
      enabled: true,
      source: finalSource,
      dataUrl: prepared.dataUrl,
      style: advice.style,
      placementMode: 'auto-ai',
      placement: advice.placement,
      ...(finalAttribution ? { attribution: finalAttribution } : {}),
      ...(prepared.extractedPalette ? { extractedPalette: prepared.extractedPalette } : {}),
    };

    const nextScene: MusicVisualScene = {
      ...prevScene,
      cover: nextCover,
    };
    liveScene.value = nextScene;
    requestStaticRedraw();

    await commitProjectPatchNow({
      scene: nextScene,
      coverDataUrl: renderSceneThumbnail(nextScene, 480, 300),
    });
  } catch {
    if (seq === coverResolveSeq) {
      coverStatusMessage.value = '智能封面匹配遇到异常，可重试或直接点击「本地换图」';
    }
  } finally {
    if (seq === coverResolveSeq) {
      isResolvingCover.value = false;
      requestStaticRedraw();
    }
  }
};

/**
 * 一键关闭智能封面，回到最纯净的 WebGL2 光影舞台
 */
const handleDisableCover = async (): Promise<void> => {
  const prevScene = cloneSceneDraft(liveScene.value);
  const currentCover = resolveCoverAsset(liveScene.value.cover);
  const nextScene: MusicVisualScene = {
    ...prevScene,
    cover: {
      ...currentCover,
      enabled: false,
    },
  };
  liveScene.value = nextScene;
  requestStaticRedraw();
  await commitProjectPatchNow({
    scene: nextScene,
    coverDataUrl: renderSceneThumbnail(nextScene, 480, 300),
  });
};

/**
 * 依据当前最新画布内容重新执行 AI 构图择位（切换着色器、画幅或安全区后随时一键重算）
 */
const handleRecomputeCoverPlacement = async (): Promise<void> => {
  if (!liveCover.value.enabled || isResolvingCover.value) {
    return;
  }
  const seq = ++coverResolveSeq;
  isResolvingCover.value = true;
  try {
    const advice = await resolveSmartPlacementForCurrentStage();
    if (seq !== coverResolveSeq || !activeProject.value) {
      return;
    }
    const prevScene = cloneSceneDraft(liveScene.value);
    const nextCover: MusicVisualCoverAsset = {
      ...resolveCoverAsset(prevScene.cover),
      enabled: true,
      style: advice.style,
      placementMode: 'auto-ai',
      placement: advice.placement,
    };
    const nextScene: MusicVisualScene = {
      ...prevScene,
      cover: nextCover,
    };
    liveScene.value = nextScene;
    requestStaticRedraw();
    await commitProjectPatchNow({ scene: nextScene });
  } finally {
    if (seq === coverResolveSeq) {
      isResolvingCover.value = false;
      requestStaticRedraw();
    }
  }
};

/**
 * 切换智能封面前景融合形态（3D 悬浮卡 / 真封面黑胶 / 电影徽标）
 */
const handleSelectCoverStyle = async (style: MusicCoverStyle): Promise<void> => {
  const prevScene = cloneSceneDraft(liveScene.value);
  const currentCover = resolveCoverAsset(prevScene.cover);
  if (!currentCover.enabled || currentCover.style === style) {
    return;
  }
  const coords = resolveAnchorCoordinates(
    currentCover.placement.anchor,
    prevScene.aspectRatio,
    prevScene.safeAreaPreset,
    style
  );
  const nextScene: MusicVisualScene = {
    ...prevScene,
    cover: {
      ...currentCover,
      style,
      placement: {
        ...currentCover.placement,
        xRatio: coords.xRatio,
        yRatio: coords.yRatio,
      },
    },
  };
  liveScene.value = nextScene;
  requestStaticRedraw();
  await commitProjectPatchNow({ scene: nextScene });
};

/**
 * 手动切换智能封面落位锚点（立即按画幅与安全区计算防越界坐标）
 */
const handleSelectCoverAnchor = async (anchor: MusicCoverAnchor): Promise<void> => {
  const currentCover = resolveCoverAsset(liveScene.value.cover);
  if (!currentCover.enabled) {
    return;
  }
  const coords = resolveAnchorCoordinates(
    anchor,
    liveScene.value.aspectRatio,
    liveScene.value.safeAreaPreset,
    currentCover.style
  );
  const nextScene: MusicVisualScene = {
    ...cloneSceneDraft(liveScene.value),
    cover: {
      ...currentCover,
      placementMode: 'manual',
      placement: {
        ...currentCover.placement,
        anchor,
        xRatio: coords.xRatio,
        yRatio: coords.yRatio,
        reason: '已按手动选择的画幅锚点定位',
      },
    },
  };
  liveScene.value = nextScene;
  requestStaticRedraw();
  await commitProjectPatchNow({ scene: nextScene });
};

/**
 * 实时微调智能封面尺寸缩放比例并防抖落盘
 */
const handleUpdateCoverScale = (scale: number): void => {
  const currentCover = resolveCoverAsset(liveScene.value.cover);
  if (!currentCover.enabled) {
    return;
  }
  const nextScene: MusicVisualScene = {
    ...cloneSceneDraft(liveScene.value),
    cover: {
      ...currentCover,
      placement: {
        ...currentCover.placement,
        scale: Math.min(1.35, Math.max(0.65, scale)),
      },
    },
  };
  liveScene.value = nextScene;
  requestStaticRedraw();
  scheduleDebouncedSave({ scene: nextScene });
};

/**
 * 从候选封面条中一键切换当前封面并重算封面协调配色
 */
const handleSelectCoverCandidate = async (candidate: MusicCoverCandidate): Promise<void> => {
  const prepared = await prepareCompressedCoverPayload(candidate.dataUrl);
  if (!prepared) {
    return;
  }
  loadedCoverImage = prepared.image;
  loadedCoverDataUrl = prepared.dataUrl;
  const currentCover = resolveCoverAsset(liveScene.value.cover);
  const nextScene: MusicVisualScene = {
    ...cloneSceneDraft(liveScene.value),
    cover: {
      ...currentCover,
      enabled: true,
      source: candidate.source,
      dataUrl: prepared.dataUrl,
      ...(candidate.attribution ? { attribution: candidate.attribution } : {}),
      ...(prepared.extractedPalette ? { extractedPalette: prepared.extractedPalette } : {}),
    },
  };
  liveScene.value = nextScene;
  requestStaticRedraw();
  await commitProjectPatchNow({ scene: nextScene });
};

/**
 * 响应用户输入中/英文意境关键词在免 Key Openverse CC 图库重新搜索候选封面
 */
const handleSearchCover = async (query: string): Promise<void> => {
  const coverApi = window.electronAPI?.musicVisual;
  if (!coverApi?.searchCover || isResolvingCover.value) {
    return;
  }
  const seq = ++coverResolveSeq;
  isResolvingCover.value = true;
  coverStatusMessage.value = '正在免 Key Openverse CC 图库检索意境封面…';
  try {
    const result = await coverApi.searchCover({
      query,
      trackTitle: liveTrackTitle.value || activeProject.value?.name || '',
      artist: liveArtist.value,
      limit: 4,
    });
    if (seq !== coverResolveSeq) {
      return;
    }
    coverStatusMessage.value = result.message;
    if (result.candidates.length > 0) {
      coverCandidates.value = result.candidates;
      if (result.primary) {
        await handleSelectCoverCandidate(result.primary);
      }
    }
  } catch {
    if (seq === coverResolveSeq) {
      coverStatusMessage.value = '当前无法连接 Openverse 意境图库，请检查网络或使用「本地换图」';
    }
  } finally {
    if (seq === coverResolveSeq) {
      isResolvingCover.value = false;
    }
  }
};

/**
 * 读取用户选择的本地自定义封面图片（JPG/PNG/WebP），压缩后本地持久化并即时应用
 */
const handleUploadCustomCover = async (file: File): Promise<void> => {
  const rawUrl = await new Promise<string>((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.onerror = () => resolve('');
    reader.readAsDataURL(file);
  });
  if (!rawUrl) {
    coverStatusMessage.value = '读取本地图片失败，请选择有效的 JPG / PNG / WebP 图片';
    return;
  }

  const prepared = await prepareCompressedCoverPayload(rawUrl);
  if (!prepared) {
    coverStatusMessage.value = '图片解码失败，请更换一张本地封面图';
    return;
  }

  loadedCoverImage = prepared.image;
  loadedCoverDataUrl = prepared.dataUrl;
  const currentCover = resolveCoverAsset(liveScene.value.cover);
  const nextScene: MusicVisualScene = {
    ...cloneSceneDraft(liveScene.value),
    cover: {
      ...currentCover,
      enabled: true,
      source: 'custom',
      dataUrl: prepared.dataUrl,
      ...(prepared.extractedPalette ? { extractedPalette: prepared.extractedPalette } : {}),
    },
  };
  delete nextScene.cover?.attribution;
  liveScene.value = nextScene;
  coverStatusMessage.value = `已载入本地封面：${file.name}`;
  requestStaticRedraw();
  await commitProjectPatchNow({ scene: nextScene });
};

/**
 * 可选将当前封面萃取的深暗协调色板一键同步到舞台背景与强调色（绝不自动强行覆盖用户调色）
 */
const handleApplyCoverPalette = async (): Promise<void> => {
  const extracted = liveCover.value.extractedPalette;
  if (!extracted) {
    return;
  }
  const nextScene: MusicVisualScene = {
    ...cloneSceneDraft(liveScene.value),
    palette: { ...extracted },
  };
  liveScene.value = nextScene;
  coverStatusMessage.value = '已将封面主色调同步至当前舞台色板';
  requestStaticRedraw();
  await commitProjectPatchNow({
    scene: nextScene,
    coverDataUrl: renderSceneThumbnail(nextScene, 480, 300),
  });
};

/**
 * 基于真实音频离线能量曲线切分歌曲结构段，并调用 AI 导演（或零模型离线能量导演）一键编排整曲情绪分镜
 */
const handleGenerateStoryboard = async (): Promise<void> => {
  if (!hasRealAudioTrack.value || !audioPlayer.track || isPlanningStoryboard.value) {
    return;
  }

  const seq = ++storyboardPlanSeq;
  isPlanningStoryboard.value = true;
  storyboardStatusMessage.value = '正在离线分析曲目低频能量曲线与鼓点边界…';

  try {
    const detectedSections = detectAudioSections(audioPlayer.track, liveTrim.value, liveLyrics.value);
    const baselineStoryboard = buildRuleBasedStoryboard(liveScene.value, detectedSections);

    await loadModels(true).catch(() => undefined);
    const readyModel = resolveReadyModelProfile(null);
    let finalStoryboard: MusicVisualStoryboard = baselineStoryboard;

    if (readyModel) {
      storyboardStatusMessage.value = `已识别 ${detectedSections.length} 段情绪结构，AI 导演正在编排整曲分镜与转场…`;
      const aiPlan = await runAgentStoryboardPlan(
        {
          type: 'music-storyboard-plan',
          requestId: `storyboard-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          modelId: readyModel.id,
          currentScene: cloneSceneDraft(liveScene.value),
          audioContext: buildAgentAudioContext(),
          detectedSections,
        },
        14_000
      );
      if (aiPlan && aiPlan.enabled && aiPlan.sections.length > 0) {
        finalStoryboard = aiPlan;
      }
    }

    if (seq !== storyboardPlanSeq || !activeProject.value) {
      return;
    }

    const nextScene: MusicVisualScene = {
      ...cloneSceneDraft(liveScene.value),
      storyboard: finalStoryboard,
    };
    liveScene.value = nextScene;
    storyboardStatusMessage.value =
      finalStoryboard.advisor === 'ai-director'
        ? `AI 导演已完成 ${finalStoryboard.sections.length} 段整曲分镜编排，点击段落即可直达切景预览`
        : `已按离线能量与鼓点编排 ${finalStoryboard.sections.length} 段分镜，点击段落即可预览与调整转场`;

    renderStageAt(previewTimeSec, isPlaying.value);
    await commitProjectPatchNow({
      scene: nextScene,
      coverDataUrl: renderSceneThumbnail(nextScene, 480, 300),
    });
  } catch {
    if (seq === storyboardPlanSeq) {
      storyboardStatusMessage.value = '整曲分镜编排遇到异常，请稍后重试';
    }
  } finally {
    if (seq === storyboardPlanSeq) {
      isPlanningStoryboard.value = false;
    }
  }
};

/**
 * 关闭整曲情绪分镜，恢复单场景基准舞台配置
 */
const handleDisableStoryboard = async (): Promise<void> => {
  const current = resolveStoryboardConfig(liveScene.value.storyboard);
  const nextScene: MusicVisualScene = {
    ...cloneSceneDraft(liveScene.value),
    storyboard: {
      ...current,
      enabled: false,
    },
  };
  liveScene.value = nextScene;
  activeStoryboardSectionId.value = null;
  storyboardStatusMessage.value = '';
  directorBaseFeedback.value = '';
  requestStaticRedraw();
  await commitProjectPatchNow({
    scene: nextScene,
    coverDataUrl: renderSceneThumbnail(nextScene, 480, 300),
  });
};

/**
 * 点击分镜段落直达对应时间点预览（暂停态自动跨过入段转场窗，立即展示该段完整视觉）
 */
const handleSeekStoryboardSection = (section: MusicStoryboardSection): void => {
  const sections = liveStoryboard.value.sections;
  const idx = sections.findIndex((item) => item.id === section.id);
  const span = Math.max(0.2, section.endSec - section.startSec);
  const settledOffset = idx > 0 ? Math.min(section.transitionSec + 0.12, span * 0.45) : Math.min(0.4, span * 0.2);
  const targetSec = isPlaying.value
    ? section.startSec
    : Math.min(section.endSec - 0.08, section.startSec + settledOffset);
  handleSeekTo(targetSec);
};

/**
 * 循环切换指定分镜段落的入段双着色器转场效果（溶解 → 闪切 → 推拉）并持久化
 */
const handleCycleStoryboardTransition = async (sectionId: string): Promise<void> => {
  const current = resolveStoryboardConfig(liveScene.value.storyboard);
  if (!current.enabled || current.sections.length === 0) {
    return;
  }

  const nextSections = current.sections.map((section) => {
    if (section.id !== sectionId) {
      return section;
    }
    const curIdx = MUSIC_TRANSITION_STYLES.indexOf(section.transition);
    const nextTransition = MUSIC_TRANSITION_STYLES[(curIdx + 1) % MUSIC_TRANSITION_STYLES.length] ?? 'crossfade';
    return {
      ...section,
      transition: nextTransition,
    };
  });

  const nextScene: MusicVisualScene = {
    ...cloneSceneDraft(liveScene.value),
    storyboard: {
      ...current,
      sections: nextSections,
    },
  };
  liveScene.value = nextScene;
  requestStaticRedraw();
  await commitProjectPatchNow({ scene: nextScene });
};

/**
 * 从底部极简情绪分镜条一键唤起右侧「AI 增强」控制抽屉
 */
const handleOpenStoryboardControl = (): void => {
  activePopover.value = null;
  isAiEnhanceDrawerOpen.value = true;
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

/**
 * 更新前景主标题（已导入音频时写入 audio.trackTitle，未导入时同步项目名）
 */
const handleUpdateTrackTitle = (value: string): void => {
  liveTrackTitle.value = value;
  requestStaticRedraw();

  const current = activeProject.value;
  if (!current) {
    return;
  }

  if (current.audio) {
    scheduleDebouncedSave({
      audio: {
        ...current.audio,
        trackTitle: value.trim() || current.audio.trackTitle,
        trim: { ...liveTrim.value },
        enable8D: liveEnable8D.value,
      },
    });
  } else if (value.trim()) {
    editableTitle.value = value.trim();
    scheduleDebouncedSave({ name: value.trim() });
  }
};

/**
 * 更新前景歌手/创作者副标题
 */
const handleUpdateArtist = (value: string): void => {
  liveArtist.value = value;
  requestStaticRedraw();

  const current = activeProject.value;
  if (current?.audio) {
    scheduleDebouncedSave({
      audio: {
        ...current.audio,
        artist: value.trim(),
        trim: { ...liveTrim.value },
        enable8D: liveEnable8D.value,
      },
    });
  }
};

/**
 * 更新左上角频道印记并防抖持久化
 */
const handleUpdateChannelWatermark = (value: string): void => {
  const nextScene: MusicVisualScene = {
    ...cloneSceneDraft(liveScene.value),
    channelWatermark: value,
  };
  liveScene.value = nextScene;
  requestStaticRedraw();
  scheduleDebouncedSave({ scene: nextScene });
};

/**
 * 切换单语歌词排版模式（三行景深 / 电影单行 / 隐藏歌词）
 */
const handleUpdateLyricStyle = (lyricStyle: MusicVisualLyricStyle): void => {
  const nextScene: MusicVisualScene = {
    ...cloneSceneDraft(liveScene.value),
    lyricStyle,
  };
  liveScene.value = nextScene;
  requestStaticRedraw();
  void commitProjectPatchNow({ scene: nextScene });
};

/**
 * 调整歌词整体时间偏移并实时重绘
 */
const handleUpdateLyricOffset = (lyricOffsetSec: number): void => {
  const nextScene: MusicVisualScene = {
    ...cloneSceneDraft(liveScene.value),
    lyricOffsetSec,
  };
  liveScene.value = nextScene;
  requestStaticRedraw();
  scheduleDebouncedSave({ scene: nextScene });
};

/**
 * 更新单语歌词时间轴并防抖持久化到本地 SQLite
 */
const handleUpdateLyrics = (lyrics: LyricLine[]): void => {
  liveLyrics.value = lyrics;
  requestStaticRedraw();
  scheduleDebouncedSave({ lyrics });
};

/**
 * 切换平台安全区参考线预设并立即持久化，若开启了 AI 自动择位封面则同步避让平台图标区
 */
const handleSelectSafeArea = (safeAreaPreset: MusicVisualSafeAreaPreset): void => {
  const nextScene: MusicVisualScene = {
    ...cloneSceneDraft(liveScene.value),
    safeAreaPreset,
  };
  if (nextScene.cover?.enabled && nextScene.cover.placementMode === 'auto-ai') {
    const advice = computeSmartCoverPlacement(nextScene, hasActiveLyrics.value);
    nextScene.cover = {
      ...nextScene.cover,
      placement: advice.placement,
    };
  }
  liveScene.value = nextScene;
  requestStaticRedraw();
  void commitProjectPatchNow({ scene: nextScene });
};

/**
 * 切换前景视觉主体模式（纯净电影 / 拟物黑胶 / 声场光轨）
 */
const handleUpdateForegroundMode = (foregroundMode: MusicVisualForegroundMode): void => {
  const nextScene: MusicVisualScene = {
    ...cloneSceneDraft(liveScene.value),
    foregroundMode,
  };
  liveScene.value = nextScene;
  requestStaticRedraw();
  void commitProjectPatchNow({ scene: nextScene });
};

/**
 * 实时调整音画律动响应强度并防抖持久化
 */
const handleUpdateIntensity = (intensity: number): void => {
  const nextScene: MusicVisualScene = {
    ...cloneSceneDraft(liveScene.value),
    intensity,
  };
  liveScene.value = nextScene;
  requestStaticRedraw();
  scheduleDebouncedSave({ scene: nextScene });
};

/**
 * 实时调整背景光影流速并防抖持久化
 */
const handleUpdateSpeed = (speed: number): void => {
  const nextScene: MusicVisualScene = {
    ...cloneSceneDraft(liveScene.value),
    speed,
  };
  liveScene.value = nextScene;
  requestStaticRedraw();
  scheduleDebouncedSave({ scene: nextScene });
};

/**
 * 实时调整场景五色色板并防抖持久化（同步更新缩略图）
 */
const handleUpdatePalette = (palette: ThemePalette): void => {
  const nextScene: MusicVisualScene = {
    ...cloneSceneDraft(liveScene.value),
    palette: { ...palette },
  };
  liveScene.value = nextScene;
  requestStaticRedraw();
  scheduleDebouncedSave({
    scene: nextScene,
    coverDataUrl: renderSceneThumbnail(nextScene, 480, 300),
  });
};

/**
 * 将当前场景色板重置为当前激活着色器的默认配色
 */
const handleResetPalette = (): void => {
  const matched = inspirations.find((item) => item.scene.shaderId === liveScene.value.shaderId);
  const fallbackPalette = matched?.scene.palette ?? DEFAULT_MUSIC_VISUAL_SCENE.palette;
  const nextScene: MusicVisualScene = {
    ...cloneSceneDraft(liveScene.value),
    palette: { ...fallbackPalette },
  };
  liveScene.value = nextScene;
  requestStaticRedraw();
  void commitProjectPatchNow({
    scene: nextScene,
    coverDataUrl: renderSceneThumbnail(nextScene, 480, 300),
  });
};

/**
 * 从本地 SQLite 加载当前项目的 AI 导演历史对话与版本记录
 */
const loadDirectorHistoryForProject = async (projectId: string): Promise<void> => {
  directorMessages.value = [];
  activeVersionId.value = null;
  directorErrorMessage.value = '';
  directorErrorNeedsModelConfig.value = false;

  const api = window.electronAPI?.musicVisual;
  if (!api?.listDirectorMessages) {
    return;
  }

  try {
    const history = await api.listDirectorMessages(projectId);
    if (activeProject.value?.id !== projectId) {
      return;
    }
    directorMessages.value = history;
    const lastVersion = [...history].reverse().find((item) => item.sceneSnapshot !== null);
    activeVersionId.value = lastVersion?.id ?? null;
  } catch {
    // 历史加载失败不阻塞主编辑体验。
  }
};

/**
 * 持久化并追加一条 AI 导演对话消息到当前项目流
 */
const appendDirectorMessageToStore = async (input: {
  projectId: string;
  role: 'user' | 'assistant';
  content: string;
  reasoning?: string;
  versionLabel?: string;
  versionTitle?: string;
  sceneSnapshot?: MusicVisualScene | null;
  shaderStatus?: MusicDirectorShaderStatus;
  modelName?: string;
}): Promise<MusicDirectorMessage> => {
  const api = window.electronAPI?.musicVisual;
  if (api?.appendDirectorMessage) {
    const saved = await api.appendDirectorMessage(toIpcPayload(input));
    if (activeProject.value?.id === input.projectId) {
      directorMessages.value = [...directorMessages.value, saved];
    }
    return saved;
  }

  const fallback: MusicDirectorMessage = {
    id: `local-dir-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    projectId: input.projectId,
    role: input.role,
    content: input.content,
    ...(input.reasoning ? { reasoning: input.reasoning } : {}),
    versionLabel: input.versionLabel ?? '',
    versionTitle: input.versionTitle ?? '',
    sceneSnapshot: input.sceneSnapshot ? cloneSceneDraft(input.sceneSnapshot) : null,
    shaderStatus: input.shaderStatus ?? 'none',
    modelName: input.modelName ?? '',
    createdAt: Date.now(),
  };
  if (activeProject.value?.id === input.projectId) {
    directorMessages.value = [...directorMessages.value, fallback];
  }
  return fallback;
};

/**
 * 将 AI 导演返回的结构化场景补丁合并到当前场景快照，并清理非 custom 模式下的旧自定义着色器
 */
const mergeDirectorPatchIntoScene = (
  base: MusicVisualScene,
  patch: MusicDirectorScenePatch,
  prompt: string
): MusicVisualScene => {
  const nextShaderId = patch.shaderId ?? base.shaderId;
  const nextCustomShader =
    nextShaderId === 'custom' ? (patch.customFragmentShader ?? base.customFragmentShader) : undefined;

  return {
    ...cloneSceneDraft(base),
    shaderId: nextShaderId,
    ...(nextCustomShader ? { customFragmentShader: nextCustomShader } : {}),
    palette: {
      ...base.palette,
      ...(patch.palette ?? {}),
    },
    intensity: patch.intensity ?? base.intensity,
    speed: patch.speed ?? base.speed,
    foregroundMode: patch.foregroundMode ?? base.foregroundMode,
    lyricStyle: patch.lyricStyle ?? base.lyricStyle,
    moodPrompt: prompt.trim() || base.moodPrompt,
  };
};

/**
 * 校验当前是否存在已配置凭据的可用本地模型（本地 Ollama 允许无 API Key）
 */
const resolveReadyModelProfile = (preferredModelId: string | null) => {
  const target =
    (preferredModelId ? modelList.value.find((item) => item.id === preferredModelId) : null) ?? activeModel.value;
  if (!target) {
    return null;
  }
  if (target.provider !== 'ollama' && !target.hasApiKey) {
    return null;
  }
  return target;
};

/**
 * 构造发往 AI 导演的当前曲目轻量化上下文
 */
const buildAgentAudioContext = (): AgentMusicAudioContext => {
  const lyricSnippet = liveLyrics.value
    .slice(0, 4)
    .map((line) => line.text)
    .join(' / ');

  return {
    trackTitle: liveTrackTitle.value || activeProject.value?.name || '未命名音乐视效',
    artist: liveArtist.value,
    durationSec: analyzedDurationSec.value || activeProject.value?.audio?.durationSec || 180,
    bpm: analyzedBpm.value || 120,
    enable8D: liveEnable8D.value,
    ...(lyricSnippet ? { lyricSnippet } : {}),
  };
};

/**
 * 执行一轮真实流式 AI 视觉导演调用，包含自定义 GLSL 编译自检与最多 2 次静默自愈修复闭环
 */
const executeDirectorPrompt = async (prompt: string, modelId: string | null): Promise<void> => {
  const current = activeProject.value;
  const trimmedPrompt = prompt.trim();
  if (!current || !trimmedPrompt || isDirectorGenerating.value) {
    return;
  }

  const projectId = current.id;
  const sessionSeq = ++directorSessionSeq;
  directorErrorMessage.value = '';
  directorErrorNeedsModelConfig.value = false;

  // 先持久化用户指令到对话流与 SQLite。
  await appendDirectorMessageToStore({
    projectId,
    role: 'user',
    content: trimmedPrompt,
  });

  const historyPayload: AgentChatHistoryTurn[] = directorMessages.value.slice(-9, -1).map((item) => ({
    role: item.role,
    content: item.content,
  }));

  isDirectorGenerating.value = true;
  directorStreamingStatus.value = '正在连接 AI 视觉导演进程…';
  directorStreamingReasoning.value = '';
  directorStreamingText.value = '';

  const requestId = `dir-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  activeDirectorRequestId = requestId;

  try {
    const outcome = await runAgentMusicRequest(
      {
        type: 'music-direct',
        requestId,
        modelId,
        prompt: trimmedPrompt,
        history: historyPayload,
        currentScene: cloneSceneDraft(liveScene.value),
        audioContext: buildAgentAudioContext(),
      },
      {
        onStatus: (message) => {
          if (sessionSeq === directorSessionSeq) {
            directorStreamingStatus.value = message;
          }
        },
        onReasoningDelta: (chunk) => {
          if (sessionSeq === directorSessionSeq) {
            directorStreamingReasoning.value += chunk;
          }
        },
        onTextDelta: (chunk) => {
          if (sessionSeq === directorSessionSeq) {
            directorStreamingText.value += chunk;
          }
        },
      }
    );

    if (sessionSeq !== directorSessionSeq || activeProject.value?.id !== projectId) {
      return;
    }

    if (outcome.aborted) {
      directorErrorMessage.value = '已停止本次生成。';
      return;
    }

    const baseSceneSnapshot = cloneSceneDraft(liveScene.value);
    let finalScene: MusicVisualScene | null = null;
    let shaderStatus: MusicDirectorShaderStatus = 'none';
    let replyContent = outcome.replyText || directorStreamingText.value.trim();

    if (outcome.patch) {
      const candidateScene = mergeDirectorPatchIntoScene(baseSceneSnapshot, outcome.patch, trimmedPrompt);
      shaderStatus = candidateScene.shaderId === 'custom' ? 'custom-ok' : 'builtin';

      // 自定义 WebGL2 着色器编译自检与静默自动修复闭环（绝不黑屏）
      if (candidateScene.shaderId === 'custom' && candidateScene.customFragmentShader && stageEngine) {
        directorStreamingStatus.value = '正在执行 WebGL2 着色器编译自检…';
        let activeShaderSource = candidateScene.customFragmentShader;
        let compileResult = stageEngine.compileCustomShader(activeShaderSource);

        if (!compileResult.ok) {
          let repairedSuccess = false;
          for (let attempt = 1; attempt <= MAX_GLSL_REPAIR_ATTEMPTS; attempt += 1) {
            if (sessionSeq !== directorSessionSeq) {
              return;
            }
            const repairRequestId = `dir-repair-${Date.now()}-${attempt}`;
            activeDirectorRequestId = repairRequestId;
            directorStreamingStatus.value = `着色器编译异常，正在静默自动修复（第 ${attempt}/${MAX_GLSL_REPAIR_ATTEMPTS} 次）…`;

            const repairOutcome = await runAgentMusicRequest(
              {
                type: 'music-repair',
                requestId: repairRequestId,
                modelId,
                originalPrompt: trimmedPrompt,
                failedShader: activeShaderSource,
                compileError: compileResult.error ?? 'WebGL2 着色器编译失败。',
                attempt,
                currentScene: baseSceneSnapshot,
              },
              {
                onStatus: (message) => {
                  if (sessionSeq === directorSessionSeq) {
                    directorStreamingStatus.value = message;
                  }
                },
              }
            );

            if (repairOutcome.aborted || sessionSeq !== directorSessionSeq) {
              directorErrorMessage.value = '已停止着色器自动修复。';
              return;
            }

            const candidateRepaired = repairOutcome.patch?.customFragmentShader;
            if (!candidateRepaired) {
              continue;
            }
            activeShaderSource = candidateRepaired;
            compileResult = stageEngine.compileCustomShader(activeShaderSource);
            if (compileResult.ok) {
              candidateScene.customFragmentShader = activeShaderSource;
              shaderStatus = 'custom-repaired';
              repairedSuccess = true;
              break;
            }
          }

          if (!repairedSuccess) {
            // 修复上限后兜底保留上一个可用着色器，仅应用安全配色与前景参数，确保零黑屏。
            candidateScene.shaderId = baseSceneSnapshot.shaderId;
            if (baseSceneSnapshot.customFragmentShader) {
              candidateScene.customFragmentShader = baseSceneSnapshot.customFragmentShader;
            } else {
              delete candidateScene.customFragmentShader;
            }
            shaderStatus = 'custom-fallback';
            replyContent =
              `${replyContent}\n\n（自定义着色器经 ${MAX_GLSL_REPAIR_ATTEMPTS} 次自动修复仍未通过 WebGL2 校验，已安全保留原有背景并仅应用配色与律动调整。）`.trim();
          }
        }
      }

      finalScene = candidateScene;
      liveScene.value = cloneSceneDraft(candidateScene);
      if (hasActiveStoryboard.value) {
        const segName = activeStoryboardSection.value?.label ?? '当前段落';
        directorBaseFeedback.value = `已按本轮导演指令更新「项目基准」；当前画面由分镜「${segName}」接管，暂停分镜即可预览基准场景。`;
      } else {
        directorBaseFeedback.value = '';
      }
      const transitionStyle: MusicTransitionStyle =
        candidateScene.shaderId === 'custom' || candidateScene.shaderId !== baseSceneSnapshot.shaderId
          ? 'beat-flash'
          : 'crossfade';
      startShaderTransition(baseSceneSnapshot, transitionStyle);

      await commitProjectPatchNow({
        scene: candidateScene,
        coverDataUrl: renderSceneThumbnail(candidateScene, 480, 300),
        lastModelId: modelId ?? activeProject.value?.lastModelId ?? null,
      });
    }

    const existingVersionCount = directorMessages.value.filter((item) => item.sceneSnapshot !== null).length;
    const versionLabel = finalScene ? `V${existingVersionCount + 1}` : '';
    const versionTitle = finalScene
      ? outcome.patch?.summary ||
        (finalScene.shaderId === 'custom' ? 'AI 自定义 WebGL2 场景' : trimmedPrompt.slice(0, 16))
      : '';

    const savedAiMsg = await appendDirectorMessageToStore({
      projectId,
      role: 'assistant',
      content: replyContent || '已完成本轮视觉导演编排。',
      reasoning: directorStreamingReasoning.value.trim(),
      versionLabel,
      versionTitle,
      sceneSnapshot: finalScene,
      shaderStatus,
      modelName: outcome.modelName,
    });

    if (finalScene) {
      activeVersionId.value = savedAiMsg.id;
    }
  } catch (error) {
    if (sessionSeq !== directorSessionSeq) {
      return;
    }
    if (error instanceof AgentRequestError && (error.code === 'NO_MODEL' || error.code === 'AUTH_ERROR')) {
      directorErrorNeedsModelConfig.value = true;
      if (error.code === 'NO_MODEL') {
        pendingDirectorAfterSettings = { prompt: trimmedPrompt, modelId };
        openSettings('models');
      }
    }
    directorErrorMessage.value = error instanceof Error ? error.message : 'AI 视觉导演调用失败，请稍后重试。';
  } finally {
    if (sessionSeq === directorSessionSeq) {
      isDirectorGenerating.value = false;
      activeDirectorRequestId = '';
      directorStreamingStatus.value = '';
      directorStreamingReasoning.value = '';
      directorStreamingText.value = '';
    }
  }
};

/**
 * 响应左侧 AI 视觉导演发送指令：优先导入附带音频，再执行 BYOK 拦截校验并启动流式导演
 */
const handleDirectorSubmit = async (payload: ComposerSubmitPayload): Promise<void> => {
  const current = activeProject.value;
  if (!current) {
    return;
  }

  const firstAudio = payload.attachments[0];
  if (firstAudio?.file) {
    await importAudioFileToStudio(firstAudio.file);
  }

  const trimmedPrompt = payload.prompt.trim();
  if (!trimmedPrompt) {
    return;
  }

  await loadModels(true).catch(() => undefined);
  const preferredModelId = payload.modelId ?? activeModel.value?.id ?? null;
  const readyModel = resolveReadyModelProfile(preferredModelId);

  if (!readyModel) {
    // PRD BYOK 零打扰红线：仅在发送指令时当场拦截并打开「设置 → 模型」，配置完成后自动续发。
    pendingDirectorAfterSettings = { prompt: trimmedPrompt, modelId: preferredModelId };
    directorErrorNeedsModelConfig.value = true;
    directorErrorMessage.value =
      '请先配置一个可用的本地 AI 模型（如 DeepSeek 或 Ollama），保存关闭后将自动续发刚才指令。';
    openSettings('models');
    return;
  }

  await executeDirectorPrompt(trimmedPrompt, readyModel.id);
};

/**
 * 主动中止当前进行中的 AI 视觉导演流式生成
 */
const handleStopDirector = (): void => {
  if (activeDirectorRequestId) {
    cancelAgentRequest(activeDirectorRequestId);
  }
};

/**
 * 一键恢复历史对话中的某一个场景版本快照，实时更新画布并持久化到 SQLite
 */
const handleRestoreVersion = async (message: MusicDirectorMessage): Promise<void> => {
  if (!message.sceneSnapshot || isDirectorGenerating.value) {
    return;
  }

  const prevScene = cloneSceneDraft(liveScene.value);
  const restored = cloneSceneDraft(message.sceneSnapshot);
  // 若当前整曲分镜正在启用而历史快照尚未编排分镜，保留现有分镜层，让恢复历史版本明确作用于「项目基准层」。
  if (prevScene.storyboard?.enabled && !restored.storyboard?.enabled) {
    restored.storyboard = cloneSceneDraft(prevScene).storyboard;
  }
  liveScene.value = restored;
  activeVersionId.value = message.id;
  if (restored.storyboard?.enabled && restored.storyboard.sections.length > 0) {
    const segName = activeStoryboardSection.value?.label ?? '当前段落';
    const verLabel = message.versionTitle || message.versionLabel || '历史版本';
    directorBaseFeedback.value = `已将「项目基准」恢复为「${verLabel}」；当前时间点仍由分镜「${segName}」接管，可随时暂停分镜对比基准。`;
  } else {
    directorBaseFeedback.value = '';
  }
  void syncCoverImageCache(restored.cover?.enabled ? restored.cover.dataUrl : '');
  startShaderTransition(prevScene, 'crossfade');

  await commitProjectPatchNow({
    scene: restored,
    coverDataUrl: renderSceneThumbnail(restored, 480, 300),
  });
};

/**
 * 清空当前项目的 AI 导演对话历史
 */
const handleClearDirectorHistory = async (): Promise<void> => {
  const current = activeProject.value;
  if (!current || isDirectorGenerating.value) {
    return;
  }

  try {
    await window.electronAPI?.musicVisual?.clearDirectorMessages?.(current.id);
    directorMessages.value = [];
    activeVersionId.value = null;
    directorErrorMessage.value = '';
    directorErrorNeedsModelConfig.value = false;
  } catch {
    directorErrorMessage.value = '清空对话历史失败，请稍后重试。';
  }
};

/**
 * 快捷跳转设置弹窗「模型」配置页
 */
const handleOpenModelSettings = (): void => {
  openSettings('models');
};

/**
 * 打开「存为个人模板」弹窗并预填项目名称
 */
const handleOpenTemplateDialog = (): void => {
  const current = activeProject.value;
  if (!current) {
    return;
  }
  closePopover();
  isPeekingFromDrawer.value = false;
  isAiEnhanceDrawerOpen.value = false;
  templateError.value = '';
  templateName.value = current.name;
  templateDescription.value = '';
  isTemplateDialogOpen.value = true;
};

/**
 * 将当前项目场景、真实 WebGL2 封面与 8D 配置保存至本地 SQLite 个人模板表
 */
const handleSaveTemplate = async (): Promise<void> => {
  const current = activeProject.value;
  if (!current || isSavingTemplate.value) {
    return;
  }

  const name = templateName.value.trim();
  if (!name) {
    templateError.value = '请填写模板名称';
    return;
  }

  isSavingTemplate.value = true;
  templateError.value = '';
  try {
    await saveTemplate({
      name,
      description: templateDescription.value.trim(),
      scene: cloneSceneDraft(liveScene.value),
      enable8D: liveEnable8D.value,
      coverDataUrl: renderSceneThumbnail(liveScene.value, 480, 300) || current.coverDataUrl,
    });
    isTemplateDialogOpen.value = false;
  } catch {
    templateError.value = '保存模板失败，请重试';
  } finally {
    isSavingTemplate.value = false;
  }
};

const isExportDialogOpen = ref(false);
const exportStatus = ref<'idle' | 'exporting' | 'done' | 'error'>('idle');
const exportProgress = ref<ExportProgressSnapshot | null>(null);
const exportResult = ref<ExportRunResult | null>(null);
const exportErrorMessage = ref('');
let activeExportHandle: ExportTaskHandle | null = null;

const exportSuggestedFileName = computed<string>(() => {
  const base = (liveTrackTitle.value || editableTitle.value || activeProject.value?.name || 'PrismReel-MusicVisual')
    .replace(/[<>:"/\\|?*]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return `${base || 'PrismReel-MusicVisual'}.mp4`;
});

/**
 * 打开导出 MP4 弹窗，先暂停实时预览与关闭底部轻弹层，避免 GPU 与音频争抢
 */
const handleOpenExportDialog = (): void => {
  if (isPlaying.value) {
    audioPlayer.pause();
    isPlaying.value = false;
    stopPlaybackLoop();
  }
  stopTransitionLoop();
  closePopover();
  isPeekingFromDrawer.value = false;
  isAiEnhanceDrawerOpen.value = false;
  void flushPendingSave();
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
 * 执行一次完整的本地 FFmpeg 零拷贝背压 MP4 导出
 */
const handleStartExport = async (payload: ExportDialogStartPayload): Promise<void> => {
  if (exportStatus.value === 'exporting') {
    return;
  }

  exportStatus.value = 'exporting';
  exportProgress.value = null;
  exportResult.value = null;
  exportErrorMessage.value = '';

  const audioMeta = activeProject.value?.audio;
  const trimStartSec = hasRealAudioTrack.value ? clipBounds.value.trimStartSec : 0;
  const trimEndSec = hasRealAudioTrack.value ? clipBounds.value.trimEndSec : payload.noAudioDurationSec;
  const exportTrim: AudioTrimRange = hasRealAudioTrack.value
    ? { ...liveTrim.value }
    : { startSec: 0, endSec: payload.noAudioDurationSec, fadeInSec: 0, fadeOutSec: 0 };

  const handle = runMusicVisualExport({
    scene: cloneSceneDraft(liveScene.value),
    overlay: buildForegroundOverlay(),
    resolution: payload.resolution,
    fps: payload.fps,
    quality: payload.quality,
    preferHardwareEncoder: payload.preferHardwareEncoder,
    trim: exportTrim,
    trimStartSec,
    trimEndSec,
    outputPath: payload.outputPath,
    suggestedFileName: exportSuggestedFileName.value,
    audioDurationSec: hasRealAudioTrack.value ? clipBounds.value.durationSec : payload.noAudioDurationSec,
    enable8D: liveEnable8D.value,
    fxPreset: liveAudioFxPreset.value,
    fxIntensity: liveAudioFxIntensity.value,
    playbackRate: liveEffectivePlaybackRate.value,
    panSpeedHz: audioMeta?.panSpeedHz ?? 0.16,
    reverbMix: audioMeta?.reverbMix ?? 0.28,
    analyzedTrack: audioPlayer.track,
    decodedAudioBuffer: audioPlayer.decodedBuffer,
    localAudioPath: audioMeta?.localPath ?? null,
    onProgress: (snapshot) => {
      exportProgress.value = snapshot;
    },
  });
  activeExportHandle = handle;

  try {
    const result = await handle.promise;
    if (activeExportHandle !== handle) {
      return;
    }
    exportResult.value = result;
    exportStatus.value = 'done';
  } catch (error) {
    if (activeExportHandle !== handle) {
      return;
    }
    if (error instanceof ExportCanceledError) {
      exportStatus.value = 'idle';
      exportProgress.value = null;
      return;
    }
    exportErrorMessage.value = error instanceof Error ? error.message : 'MP4 导出失败，请重试。';
    exportStatus.value = 'error';
  } finally {
    if (activeExportHandle === handle) {
      activeExportHandle = null;
    }
  }
};

/**
 * 主动中止进行中的导出任务并清理半成品文件
 */
const handleCancelExport = async (): Promise<void> => {
  const handle = activeExportHandle;
  if (!handle) {
    return;
  }
  await handle.cancel();
  exportStatus.value = 'idle';
  exportProgress.value = null;
};

/**
 * 在系统文件管理器中定位并高亮刚导出的 MP4 文件
 */
const handleRevealExportedFile = (outputPath: string): void => {
  void window.electronAPI?.export.revealFile(outputPath);
};

/**
 * 监听 Space 快捷键切换预览播放/暂停（输入框或弹窗打开时自动避让）
 */
const handleWindowKeydown = (event: KeyboardEvent): void => {
  if (event.code !== 'Space' || isTemplateDialogOpen.value || isSettingsOpen.value || isExportDialogOpen.value) {
    return;
  }
  const target = event.target as HTMLElement | null;
  if (
    target &&
    (target.tagName === 'INPUT' ||
      target.tagName === 'TEXTAREA' ||
      target.tagName === 'SELECT' ||
      target.isContentEditable)
  ) {
    return;
  }
  event.preventDefault();
  void handleTogglePlayback();
};

const isPopoverOpen = computed<boolean>(() => activePopover.value !== null);
useClickOutside(() => [dockRef.value, popoverHostRef.value, storyboardRibbonRef.value], isPopoverOpen, closePopover);
useEscapeStack(isPopoverOpen, closePopover);

watch(
  () => isSettingsOpen.value,
  (open) => {
    if (open || !pendingDirectorAfterSettings) {
      return;
    }

    const stashed = pendingDirectorAfterSettings;
    pendingDirectorAfterSettings = null;
    void loadModels(true).then(() => {
      const readyModel = resolveReadyModelProfile(stashed.modelId);
      if (readyModel) {
        directorErrorMessage.value = '';
        directorErrorNeedsModelConfig.value = false;
        void executeDirectorPrompt(stashed.prompt, readyModel.id);
      }
    });
  }
);

watch(
  () => activeProject.value?.id,
  () => {
    const project = activeProject.value;
    if (!project) {
      return;
    }
    if (activeDirectorRequestId) {
      cancelAgentRequest(activeDirectorRequestId);
    }
    stopTransitionLoop();
    directorSessionSeq += 1;
    isDirectorGenerating.value = false;
    hydrateDraftFromProject(project);
    void hydrateAudioForProject(project);
    void loadDirectorHistoryForProject(project.id);
    void nextTick(() => {
      if (!stageEngine) {
        initStageEngine();
      } else {
        requestStaticRedraw();
      }
    });
  },
  { immediate: true }
);

onMounted(() => {
  initStageEngine();
  window.addEventListener('keydown', handleWindowKeydown);
});

onBeforeUnmount(() => {
  window.removeEventListener('keydown', handleWindowKeydown);
  if (activeExportHandle) {
    void activeExportHandle.cancel();
    activeExportHandle = null;
  }
  if (activeDirectorRequestId) {
    cancelAgentRequest(activeDirectorRequestId);
  }
  pendingDirectorAfterSettings = null;
  if (pendingSaveTimer !== null) {
    clearTimeout(pendingSaveTimer);
    pendingSaveTimer = null;
  }
  stopPlaybackLoop();
  stopTransitionLoop();
  coverResolveSeq += 1;
  coverDecodeSeq += 1;
  storyboardPlanSeq += 1;
  loadedCoverImage = null;
  loadedCoverDataUrl = '';
  audioPlayer.dispose();
  disposeAudioAnalysisWorker();
  stageEngine?.dispose();
  stageEngine = null;
});
</script>

<style lang="scss" src="./index.scss" scoped></style>
