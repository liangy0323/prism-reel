<template>
  <studio-shell v-if="activeProject" class="music-studio" :director-collapsed="isDirectorCollapsed">
    <template #topbar>
      <div class="music-studio__topbar-left">
        <base-tooltip v-slot="{ describedBy }" text="返回项目大厅" placement="bottom">
          <base-button
            variant="secondary"
            class="music-studio__back-btn"
            :aria-describedby="describedBy"
            @click="handleBackToStart"
          >
            <base-icon icon="ArrowLeft" :size="15" aria-hidden="true" />
            <span>返回</span>
          </base-button>
        </base-tooltip>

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

        <base-segmented
          class="music-studio__ratio-switch"
          label="画幅切换"
          :options="aspectRatioOptions"
          :model-value="liveScene.aspectRatio"
          @update:model-value="handleChangeAspectRatio"
        />

        <base-button variant="secondary" class="music-studio__secondary-btn" @click="handleOpenTemplateDialog">
          <base-icon icon="BookmarkPlus" :size="14" aria-hidden="true" />
          <span>存为模板</span>
        </base-button>

        <base-button
          variant="primary"
          class="music-studio__primary-btn"
          title="使用本地 FFmpeg 零拷贝管道导出高清无水印 MP4"
          @click="handleOpenExportDialog"
        >
          <base-icon icon="Download" :size="14" aria-hidden="true" />
          <span>导出 MP4</span>
        </base-button>
      </div>
    </template>

    <template #director="{ panelClass }">
      <director-panel
        :class="panelClass"
        :project-id="activeProject.id"
        :current-shader-id="liveScene.shaderId"
        :has-audio-meta="Boolean(activeProject.audio)"
        :audio-title="activeProject.audio ? liveTrackTitle || activeProject.audio.trackTitle : '尚未导入本地音频'"
        :audio-subtitle="audioStatusSubtext"
        :is-analyzing-audio="isAnalyzingAudio"
        :has-audio-error="Boolean(audioAnalysisError)"
        :messages="directorMessages"
        :pending-storyboard-ids="pendingStoryboardIds"
        @apply-pending-storyboard="handleApplyPendingStoryboard"
        :image-suggestions="messageImageSuggestions"
        :applying-suggestion-id="applyingSuggestionId"
        :active-version-id="activeVersionId"
        :is-generating="isDirectorGenerating"
        :progress-steps="directorProgressSteps"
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
        @apply-suggested-image="handleApplySuggestedImage"
        @stop="handleStopDirector"
        @restore-version="handleRestoreVersion"
        @clear-history="handleClearDirectorHistory"
        @open-model-settings="handleOpenModelSettings"
        @collapse="handleManualCollapseDirector"
        @disable-storyboard="handleDisableStoryboard"
      />
    </template>

    <template #stage="{ panelClass }">
      <input
        ref="studioAudioInputRef"
        type="file"
        :accept="audioInputAccept"
        hidden
        @change="handleStudioAudioChange"
      />

      <section
        class="music-studio__stage-area"
        :class="[
          panelClass,
          {
            'music-studio__stage-area--dragover': isStageDragOver,
            'music-studio__stage-area--with-ribbon': hasActiveStoryboard,
            'music-studio__stage-area--drawer-open': isAiEnhanceDrawerOpen,
            'music-studio__stage-area--director-collapsed': isDirectorCollapsed,
          },
        ]"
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
            <base-icon icon="PanelsTopLeft" :size="14" aria-hidden="true" />
            <span>展开导演栏</span>
          </button>

          <button
            v-if="isPeekingFromDrawer"
            type="button"
            class="music-studio__float-pill music-studio__peek-return-btn"
            title="回到刚才正在调节的 AI 增强控制台"
            @click="handleReturnFromPeekDrawer"
          >
            <base-icon icon="Sparkles" :size="14" aria-hidden="true" />
            <span>返回 AI 增强调节</span>
          </button>
        </div>

        <div v-if="isStageDragOver" class="music-studio__drop-mask" aria-hidden="true">
          <base-icon icon="Music" :size="24" aria-hidden="true" />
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
              <base-icon icon="Clapperboard" :size="12" aria-hidden="true" />
              <span>当前分镜 · {{ activeStoryboardSummary }}</span>
            </div>
            <transition name="music-studio-fade">
              <div v-if="isAnalyzingAudio" class="music-studio__stage-loading" role="status" aria-live="polite">
                <base-loading :size="13" />
                <span>正在解析音频波形与节拍，即将自动播放…</span>
              </div>
            </transition>
          </div>
        </div>

        <div v-if="audioAnalysisError" class="music-studio__audio-banner" role="alert">
          <base-icon icon="CircleAlert" :size="14" aria-hidden="true" />
          <span>{{ audioAnalysisError }}</span>
          <button type="button" class="music-studio__audio-banner-btn" @click="handleTriggerAudioPick">
            重新选择音频
          </button>
        </div>

        <div class="music-studio__controls">
          <div class="music-studio__popover-host">
            <base-popover-card
              :open="activePopover !== null"
              :title="dockPopoverMeta?.title ?? ''"
              :subtitle="dockPopoverMeta?.subtitle"
              :width="dockPopoverMeta?.width"
              :outside-exceptions="[dockRef, storyboardRibbonRef]"
              @close="closePopover"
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
              />

              <lyrics-popover
                v-else-if="activePopover === 'lyrics'"
                :track-title="liveTrackTitle"
                :artist="liveArtist"
                :channel-watermark="liveScene.channelWatermark"
                :lyric-style="liveScene.lyricStyle"
                :lyric-scale="liveScene.lyricScale ?? DEFAULT_LYRIC_SCALE"
                :lyric-offset-sec="liveScene.lyricOffsetSec"
                :lyrics="liveLyrics"
                :is-resolving-lyrics="isResolvingLyrics"
                :lyric-status-message="lyricStatusMessage"
                @update:track-title="handleUpdateTrackTitle"
                @update:artist="handleUpdateArtist"
                @update:channel-watermark="handleUpdateChannelWatermark"
                @update:lyric-style="handleUpdateLyricStyle"
                @update:lyric-scale="handleUpdateLyricScale"
                @update:lyric-offset-sec="handleUpdateLyricOffset"
                @update:lyrics="handleUpdateLyrics"
                @auto-match="handleManualAutoMatchLyrics"
              />

              <safe-area-popover
                v-else-if="activePopover === 'safe-area'"
                :preset="liveScene.safeAreaPreset"
                @select="handleSelectSafeArea"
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
              />
            </base-popover-card>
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
              <base-icon :icon="isPlaying ? 'Pause' : 'Play'" :size="14" aria-hidden="true" />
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
              <base-icon :icon="isAudioMuted ? 'VolumeX' : 'Volume2'" :size="15" aria-hidden="true" />
            </button>

            <div class="music-studio__timeline">
              <span class="music-studio__timecode">{{ formatTimecode(displayTimeSec) }}</span>
              <base-slider
                class="music-studio__scrubber"
                aria-label="预览时间轴"
                :min="clipBounds.trimStartSec"
                :max="clipBounds.trimEndSec"
                :step="0.05"
                :model-value="displayTimeSec"
                :readout="formatTimecode(displayTimeSec)"
                @update:model-value="handleSeekTo"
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
              <base-icon icon="SlidersHorizontal" :size="14" aria-hidden="true" />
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
              <base-icon icon="Sparkles" :size="14" aria-hidden="true" />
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
              <base-icon icon="FileText" :size="14" aria-hidden="true" />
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
              <base-icon icon="Shield" :size="14" aria-hidden="true" />
              <span>{{ safeAreaButtonLabel }}</span>
            </button>

            <button
              type="button"
              class="music-studio__dock-btn"
              :class="{ 'music-studio__dock-btn--active': activePopover === 'tune' }"
              :aria-expanded="activePopover === 'tune'"
              @click="togglePopover('tune')"
            >
              <base-icon icon="Palette" :size="14" aria-hidden="true" />
              <span>微调</span>
            </button>
          </div>
        </div>
      </section>
    </template>

    <template #layers>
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
        @resume-storyboard="handleResumeStoryboard"
        @seek-storyboard-section="handleSeekStoryboardSection"
        @cycle-storyboard-transition="handleCycleStoryboardTransition"
        @request-audio-pick="handleTriggerAudioPick"
        @peek-stage="handlePeekStageFromDrawer"
      />

      <base-dialog v-model="isTemplateDialogOpen" title="存为个人模板" :width="440">
        <form class="music-studio__tpl-form" @submit.prevent="handleSaveTemplate">
          <div class="music-studio__tpl-field">
            <label class="music-studio__tpl-label" for="music-tpl-name">模板名称</label>
            <base-input
              id="music-tpl-name"
              v-model="templateName"
              type="text"
              placeholder="例如：暗夜海面 8D 电台"
              maxlength="60"
            />
          </div>

          <div class="music-studio__tpl-field">
            <label class="music-studio__tpl-label" for="music-tpl-desc">简短备注（可选）</label>
            <base-input
              id="music-tpl-desc"
              v-model="templateDescription"
              type="text"
              placeholder="例如：日更连载专用，16:9 横屏 + 8D"
              maxlength="120"
            />
          </div>

          <p v-if="templateError" class="music-studio__tpl-error" role="status">{{ templateError }}</p>
        </form>

        <template #footer="{ close }">
          <base-button variant="secondary" class="music-studio__secondary-btn" @click="close()">取消</base-button>
          <base-button
            variant="primary"
            class="music-studio__primary-btn"
            :disabled="isSavingTemplate"
            @click="handleSaveTemplate"
          >
            {{ isSavingTemplate ? '保存中…' : '保存模板' }}
          </base-button>
        </template>
      </base-dialog>

      <export-dialog
        v-model="isExportDialogOpen"
        :aspect-ratio="liveScene.aspectRatio"
        :audio="exportAudioSummary"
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
    </template>
  </studio-shell>
</template>

<script setup lang="ts">
import ExportDialog from '@/components/business/export-dialog/index.vue';
import StudioShell from '@/components/business/studio-shell/index.vue';
import AiEnhanceDrawer from './components/ai-enhance-drawer.vue';
import DirectorPanel from './components/director-panel.vue';
import LyricsPopover from './components/lyrics-popover.vue';
import SafeAreaOverlay from './components/safe-area-overlay.vue';
import SafeAreaPopover from './components/safe-area-popover.vue';
import StoryboardRibbon from './components/storyboard-ribbon.vue';
import TrimPopover from './components/trim-popover.vue';
import TunePopover from './components/tune-popover.vue';
import { useMusicStudio } from './composables/use-music-studio';

const {
  exportAudioSummary,
  DEFAULT_LYRIC_SCALE,
  activePopover,
  activeProject,
  activeStoryboardSectionId,
  activeStoryboardSummary,
  activeVersionId,
  aiEnhanceDockTag,
  analyzedBpm,
  analyzedDurationSec,
  aspectRatioOptions,
  audioAnalysisError,
  audioInputAccept,
  audioStatusSubtext,
  bgCanvasRef,
  buildAmbientPreviewStyle,
  clipBounds,
  closePopover,
  coverCandidates,
  coverStatusMessage,

  directorBaseFeedback,
  directorErrorMessage,
  directorErrorNeedsModelConfig,
  directorMessages,
  messageImageSuggestions,
  applyingSuggestionId,
  directorStreamingReasoning,
  directorProgressSteps,
  directorStreamingText,
  displayTimeSec,
  dockPopoverMeta,
  dockRef,
  editableTitle,
  errorMessage,
  exportErrorMessage,
  exportProgress,
  exportResult,
  exportStatus,
  exportSuggestedFileName,
  fgCanvasRef,
  formatTimecode,
  handleApplyCoverPalette,
  handleBackToStart,
  handleBlurTitle,
  handleCancelExport,
  handleChangeAspectRatio,
  handleClearDirectorHistory,
  handleCommitTitle,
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
  handleManualCollapseDirector,
  handleManualExpandDirector,
  handleOpenExportDialog,
  handleOpenModelSettings,
  handleOpenStoryboardControl,
  handleOpenTemplateDialog,
  handlePeekStageFromDrawer,
  handleRecomputeCoverPlacement,
  handleResetExportState,
  handleResetPalette,
  handleRestoreVersion,
  handleReturnFromPeekDrawer,
  handleRevealExportedFile,
  handleSaveTemplate,
  handleSearchCover,
  handleSeekStoryboardSection,
  handleSeekTo,
  handleSelectAudioFxPreset,
  handleSelectCoverAnchor,
  handleSelectCoverCandidate,
  handleSelectCoverStyle,
  handleSelectPostFxPreset,
  handleSelectSafeArea,
  handleStageDragEnter,
  handleStageDragLeave,
  handleStageDragOver,
  handleStageDrop,
  handleStartExport,
  handleStopDirector,
  handleStudioAudioChange,
  handleSwitchShaderPreset,
  handleToggleAiEnhanceDrawer,
  handleToggleMute,
  handleTogglePlayback,
  handleTriggerAudioPick,
  handleUpdateArtist,
  handleUpdateAudioFxIntensity,
  handleUpdateAudioPlaybackRate,
  handleUpdateChannelWatermark,
  handleUpdateCoverScale,
  handleUpdateForegroundMode,
  handleUpdateIntensity,
  handleUpdateLyricOffset,
  handleUpdateLyricScale,
  handleUpdateLyricStyle,
  handleUpdateLyrics,
  handleUpdatePalette,
  handleUpdatePostFx,
  handleUpdateSpeed,
  handleUpdateTrackTitle,
  handleUploadCustomCover,
  hasActiveLyrics,
  hasActiveStoryboard,
  hasFirstFrameRendered,
  hasRealAudioTrack,
  isAiEnhanceDrawerOpen,
  isAnalyzingAudio,
  isAudioMuted,
  isDirectorCollapsed,
  isDirectorGenerating,
  isExportDialogOpen,
  isPeekingFromDrawer,
  isPlanningStoryboard,
  isPlaying,
  isResolvingCover,
  isResolvingLyrics,
  isSavingTemplate,
  isStageDragOver,
  isTemplateDialogOpen,
  isTrimActive,
  isWebGLSupported,
  liveArtist,
  liveAudioFxIntensity,
  liveAudioFxPreset,
  liveCover,

  liveLyrics,
  livePlaybackRate,
  livePostFx,
  liveScene,
  liveStoryboard,
  liveTrackTitle,
  liveTrim,
  lyricStatusMessage,
  panReadout,

  safeAreaButtonLabel,
  saveStatus,
  saveStatusLabel,
  stageFrameModifierClass,
  stageSpecLabel,
  storyboardRibbonRef,
  storyboardStatusMessage,
  studioAudioInputRef,
  templateDescription,
  templateError,
  templateName,
  togglePopover,
  trimButtonLabel,
  waveformPeaks,
} = useMusicStudio();
</script>

<style lang="scss" src="./index.scss" scoped></style>
