<template>
  <base-drawer
    v-model="visible"
    title="AI 增强控制面板"
    direction="rtl"
    :size="432"
    :offset-top="98"
    :modal="false"
    :close-on-click-modal="false"
    :lock-scroll="false"
  >
    <template #header="{ titleId }">
      <div class="ai-enhance-drawer__header-row">
        <div class="ai-enhance-drawer__title-group">
          <span :id="titleId" class="ai-enhance-drawer__title">
            <base-icon icon="Sparkles" :size="15" class="ai-enhance-drawer__title-icon" aria-hidden="true" />
            <span>AI 增强</span>
          </span>
          <span class="ai-enhance-drawer__sub">空间声场、电影后期、智能封面与整曲分镜</span>
        </div>

        <base-button
          variant="secondary"
          size="xs"
          class="ai-enhance-drawer__peek-btn"
          title="暂时收起抽屉查看全幅舞台（保留当前滚动与调节位置）"
          @click="emit('peekStage')"
        >
          <base-icon icon="Eye" :size="13" aria-hidden="true" />
          <span>暂隐看图</span>
        </base-button>
      </div>
    </template>

    <div class="ai-enhance-drawer__body">
      <div class="ai-enhance-drawer__section">
        <div class="ai-enhance-drawer__section-head">
          <div class="ai-enhance-drawer__section-title">
            <base-icon icon="Headphones" :size="13" aria-hidden="true" />
            <span>空间与氛围声场</span>
          </div>
          <span class="ai-enhance-drawer__active-pill">
            {{ activeMeta.label }}
            <template v-if="fxPreset === '8d-orbit'"> · {{ panReadout }}</template>
            <template v-else-if="fxPreset === 'slowed-reverb'"> · {{ playbackRate.toFixed(2) }}x</template>
          </span>
        </div>

        <div class="ai-enhance-drawer__fx-grid" role="radiogroup" aria-label="空间声场音效选择">
          <button
            v-for="item in presets"
            :key="item.id"
            type="button"
            class="ai-enhance-drawer__fx-card"
            :class="{
              'ai-enhance-drawer__fx-card--active': fxPreset === item.id,
              'ai-enhance-drawer__fx-card--wide': item.id === 'off',
            }"
            :aria-pressed="fxPreset === item.id"
            @click="handleSelectPreset(item.id)"
          >
            <div class="ai-enhance-drawer__fx-top">
              <span class="ai-enhance-drawer__fx-name">{{ item.label }}</span>
              <span class="ai-enhance-drawer__fx-tag">{{ item.shortLabel }}</span>
            </div>
            <span class="ai-enhance-drawer__fx-desc">{{ item.subtitle }}</span>
          </button>
        </div>

        <div v-if="fxPreset !== 'off'" class="ai-enhance-drawer__sliders">
          <label class="ai-enhance-drawer__slider-row">
            <span class="ai-enhance-drawer__slider-label">声场强度</span>
            <base-slider
              class="ai-enhance-drawer__range"
              :min="0.15"
              :max="1"
              :step="0.05"
              :model-value="fxIntensity"
              :readout="Math.round(fxIntensity * 100) + '%'"
              @update:model-value="handleIntensityInput"
            />
            <span class="ai-enhance-drawer__slider-val">{{ Math.round(fxIntensity * 100) }}%</span>
          </label>

          <template v-if="fxPreset === 'slowed-reverb'">
            <label class="ai-enhance-drawer__slider-row">
              <span class="ai-enhance-drawer__slider-label">慢放倍速</span>
              <base-slider
                class="ai-enhance-drawer__range"
                :min="0.78"
                :max="0.94"
                :step="0.01"
                :model-value="playbackRate"
                :readout="playbackRate.toFixed(2) + 'x'"
                @update:model-value="handleRateInput"
              />
              <span class="ai-enhance-drawer__slider-val">{{ playbackRate.toFixed(2) }}x</span>
            </label>
            <p class="ai-enhance-drawer__sync-note">
              {{ slowedDurationHint }}
            </p>
          </template>
        </div>
      </div>

      <div class="ai-enhance-drawer__section ai-enhance-drawer__section--divided">
        <div class="ai-enhance-drawer__section-head">
          <div class="ai-enhance-drawer__section-title">
            <base-icon icon="Film" :size="13" aria-hidden="true" />
            <span>电影后期与虚拟镜头</span>
          </div>
          <span class="ai-enhance-drawer__active-pill">
            {{ activePostFxMeta.label }}
          </span>
        </div>

        <div class="ai-enhance-drawer__postfx-grid" role="radiogroup" aria-label="电影后期档位选择">
          <button
            v-for="item in postFxPresets"
            :key="item.id"
            type="button"
            class="ai-enhance-drawer__postfx-card"
            :class="{ 'ai-enhance-drawer__postfx-card--active': postFx.preset === item.id }"
            :aria-pressed="postFx.preset === item.id"
            @click="handleSelectPostFxPreset(item.id)"
          >
            <span class="ai-enhance-drawer__fx-name">{{ item.label }}</span>
            <span class="ai-enhance-drawer__fx-desc">{{ item.subtitle }}</span>
          </button>
        </div>

        <div v-if="postFx.preset !== 'clean'" class="ai-enhance-drawer__postfx-sliders">
          <label class="ai-enhance-drawer__mini-slider">
            <div class="ai-enhance-drawer__mini-slider-top">
              <span class="ai-enhance-drawer__slider-label">光学泛光</span>
              <span class="ai-enhance-drawer__slider-val">{{ Math.round(postFx.bloom * 100) }}%</span>
            </div>
            <base-slider
              class="ai-enhance-drawer__range"
              :min="0"
              :max="1"
              :step="0.02"
              :model-value="postFx.bloom"
              :readout="Math.round(postFx.bloom * 100) + '%'"
              @update:model-value="handlePostFxSliderInput('bloom', $event)"
            />
          </label>

          <label class="ai-enhance-drawer__mini-slider">
            <div class="ai-enhance-drawer__mini-slider-top">
              <span class="ai-enhance-drawer__slider-label">35mm 颗粒</span>
              <span class="ai-enhance-drawer__slider-val">{{ Math.round(postFx.grain * 100) }}%</span>
            </div>
            <base-slider
              class="ai-enhance-drawer__range"
              :min="0"
              :max="1"
              :step="0.02"
              :model-value="postFx.grain"
              :readout="Math.round(postFx.grain * 100) + '%'"
              @update:model-value="handlePostFxSliderInput('grain', $event)"
            />
          </label>

          <label class="ai-enhance-drawer__mini-slider">
            <div class="ai-enhance-drawer__mini-slider-top">
              <span class="ai-enhance-drawer__slider-label">强拍色散</span>
              <span class="ai-enhance-drawer__slider-val">{{ Math.round(postFx.chromaticOnBeat * 100) }}%</span>
            </div>
            <base-slider
              class="ai-enhance-drawer__range"
              :min="0"
              :max="1"
              :step="0.02"
              :model-value="postFx.chromaticOnBeat"
              :readout="Math.round(postFx.chromaticOnBeat * 100) + '%'"
              @update:model-value="handlePostFxSliderInput('chromaticOnBeat', $event)"
            />
          </label>

          <label class="ai-enhance-drawer__mini-slider">
            <div class="ai-enhance-drawer__mini-slider-top">
              <span class="ai-enhance-drawer__slider-label">镜头脉冲</span>
              <span class="ai-enhance-drawer__slider-val">{{ Math.round(postFx.cameraPunch * 100) }}%</span>
            </div>
            <base-slider
              class="ai-enhance-drawer__range"
              :min="0"
              :max="1"
              :step="0.02"
              :model-value="postFx.cameraPunch"
              :readout="Math.round(postFx.cameraPunch * 100) + '%'"
              @update:model-value="handlePostFxSliderInput('cameraPunch', $event)"
            />
          </label>
        </div>
      </div>

      <div class="ai-enhance-drawer__section ai-enhance-drawer__section--divided">
        <div class="ai-enhance-drawer__section-head">
          <div class="ai-enhance-drawer__section-title">
            <base-icon icon="Image" :size="13" aria-hidden="true" />
            <span>智能封面与 AI 择位</span>
          </div>
          <div class="ai-enhance-drawer__head-right">
            <span
              class="ai-enhance-drawer__active-pill"
              :class="{ 'ai-enhance-drawer__active-pill--muted': !cover.enabled }"
            >
              {{ cover.enabled ? coverSourceLabel : '默认关闭' }}
            </span>
            <button
              v-if="cover.enabled"
              type="button"
              class="ai-enhance-drawer__ghost-pill"
              @click="emit('disableCover')"
            >
              关闭
            </button>
          </div>
        </div>

        <input
          ref="coverUploadInputRef"
          type="file"
          accept="image/png,image/jpeg,image/webp"
          hidden
          @change="handleCoverFileChange"
        />

        <div v-if="!cover.enabled" class="ai-enhance-drawer__gate">
          <p class="ai-enhance-drawer__gate-desc">
            <template v-if="canEnableSmartCover">
              完整保留当前原背景光影。开启后自动 4 级零 Key 找图（内嵌 / 曲库 / CC 意境图），并由 AI
              感知暗区与安全区智能择位叠加前景封面。
            </template>
            <template v-else>
              默认保持纯净 WebGL2 光影舞台；请先导入本地歌曲并完成首次画面渲染，再按需开启智能封面与 AI 择位。
            </template>
          </p>
          <div class="ai-enhance-drawer__gate-actions">
            <base-button
              variant="primary"
              size="sm"
              class="ai-enhance-drawer__primary-btn ai-enhance-drawer__cover-enable-btn"
              :class="{ 'ai-enhance-drawer__primary-btn--loading': isResolvingCover }"
              :disabled="!canEnableSmartCover || isResolvingCover"
              :aria-busy="isResolvingCover"
              @click="emit('enableSmartCover')"
            >
              <base-loading v-if="isResolvingCover" :size="13" color="currentColor" />
              <base-icon v-else icon="Sparkles" :size="13" aria-hidden="true" />
              <span>{{ isResolvingCover ? '正在寻图与 AI 择位…' : '开启智能封面 · AI 择位' }}</span>
            </base-button>
            <button
              v-if="!hasAudioTrack"
              type="button"
              class="ai-enhance-drawer__sub-btn"
              @click="emit('requestAudioPick')"
            >
              <base-icon icon="Music" :size="12" aria-hidden="true" />
              <span>导入歌曲</span>
            </button>
          </div>
          <p v-if="isResolvingCover || coverStatusMessage" class="ai-enhance-drawer__status-bar" role="status">
            <base-loading v-if="isResolvingCover" :size="12" />
            <span>{{ coverStatusMessage || '正在感知当前画布暗区与寻图…' }}</span>
          </p>
        </div>

        <div v-else class="ai-enhance-drawer__cover-panel">
          <div class="ai-enhance-drawer__cover-summary">
            <img
              v-if="cover.dataUrl"
              :src="cover.dataUrl"
              alt="当前智能封面预览"
              class="ai-enhance-drawer__cover-thumb"
            />
            <div class="ai-enhance-drawer__cover-meta">
              <div class="ai-enhance-drawer__cover-meta-top">
                <span class="ai-enhance-drawer__cover-mode-tag">
                  {{ cover.placementMode === 'auto-ai' ? 'AI 智能择位' : '手动微调位置' }}
                </span>
                <span v-if="isResolvingCover" class="ai-enhance-drawer__inline-loading">
                  <base-loading :size="11" />
                  <span>刷新中…</span>
                </span>
              </div>
              <p class="ai-enhance-drawer__cover-reason">
                {{ cover.placement.reason || '已结合当前画幅与主视觉焦区完成避让落位' }}
              </p>
              <div class="ai-enhance-drawer__cover-actions">
                <button
                  type="button"
                  class="ai-enhance-drawer__mini-action"
                  :disabled="isResolvingCover"
                  @click="emit('recomputeCoverPlacement')"
                >
                  <base-loading v-if="isResolvingCover" :size="11" color="currentColor" />
                  <base-icon v-else icon="Crosshair" :size="11" aria-hidden="true" />
                  <span>AI 重选位置</span>
                </button>
                <button type="button" class="ai-enhance-drawer__mini-action" @click="handleTriggerCoverUpload">
                  <base-icon icon="Upload" :size="11" aria-hidden="true" />
                  <span>本地换图</span>
                </button>
                <button
                  v-if="cover.extractedPalette"
                  type="button"
                  class="ai-enhance-drawer__mini-action ai-enhance-drawer__mini-action--accent"
                  @click="emit('applyCoverPalette')"
                >
                  <base-icon icon="Palette" :size="11" aria-hidden="true" />
                  <span>同步配色</span>
                </button>
              </div>
            </div>
          </div>

          <div class="ai-enhance-drawer__cover-style-grid" role="radiogroup" aria-label="智能封面前景融合形态选择">
            <button
              v-for="item in coverStylePresets"
              :key="item.id"
              type="button"
              class="ai-enhance-drawer__cover-style-card"
              :class="{ 'ai-enhance-drawer__cover-style-card--active': cover.style === item.id }"
              :aria-pressed="cover.style === item.id"
              @click="emit('selectCoverStyle', item.id)"
            >
              <span class="ai-enhance-drawer__fx-name">{{ item.label }}</span>
              <span class="ai-enhance-drawer__fx-desc">{{ item.subtitle }}</span>
            </button>
          </div>

          <div class="ai-enhance-drawer__cover-position-box">
            <div class="ai-enhance-drawer__anchor-row" role="group" aria-label="封面位置锚点">
              <span class="ai-enhance-drawer__slider-label">落位</span>
              <div class="ai-enhance-drawer__anchor-pills">
                <button
                  v-for="opt in coverAnchorOptions"
                  :key="opt.id"
                  type="button"
                  class="ai-enhance-drawer__anchor-pill"
                  :class="{ 'ai-enhance-drawer__anchor-pill--active': cover.placement.anchor === opt.id }"
                  @click="emit('selectCoverAnchor', opt.id)"
                >
                  {{ opt.label }}
                </button>
              </div>
            </div>

            <label class="ai-enhance-drawer__slider-row">
              <span class="ai-enhance-drawer__slider-label">封面大小</span>
              <base-slider
                class="ai-enhance-drawer__range"
                :min="0.65"
                :max="1.35"
                :step="0.05"
                :model-value="cover.placement.scale"
                @update:model-value="handleCoverScaleInput"
              />
              <span class="ai-enhance-drawer__slider-val">{{ Math.round(cover.placement.scale * 100) }}%</span>
            </label>
          </div>

          <div class="ai-enhance-drawer__cover-search-row">
            <base-input
              v-model="coverSearchInput"
              type="text"
              size="sm"
              class="ai-enhance-drawer__cover-search-input"
              placeholder="搜免费 CC 意境图（如：雨夜霓虹 / midnight sea）"
              maxlength="60"
              @keydown.enter.prevent="handleSubmitCoverSearch"
            />
            <button
              type="button"
              class="ai-enhance-drawer__cover-search-btn"
              :disabled="isResolvingCover"
              @click="handleSubmitCoverSearch"
            >
              <base-loading v-if="isResolvingCover" :size="12" color="currentColor" />
              <base-icon v-else icon="Search" :size="12" aria-hidden="true" />
              <span>{{ isResolvingCover ? '搜索中' : '搜图' }}</span>
            </button>
          </div>

          <div v-if="coverCandidates.length > 1" class="ai-enhance-drawer__candidate-strip" aria-label="候选封面图">
            <button
              v-for="cand in coverCandidates"
              :key="cand.id"
              type="button"
              class="ai-enhance-drawer__candidate-btn"
              :class="{ 'ai-enhance-drawer__candidate-btn--active': cand.dataUrl === cover.dataUrl }"
              :title="cand.attribution || cand.title"
              @click="emit('selectCoverCandidate', cand)"
            >
              <img :src="cand.dataUrl" :alt="cand.title" class="ai-enhance-drawer__candidate-img" />
            </button>
          </div>

          <p v-if="isResolvingCover || coverStatusMessage" class="ai-enhance-drawer__status-bar" role="status">
            <base-loading v-if="isResolvingCover" :size="12" />
            <span>{{ coverStatusMessage || '正在处理封面资源…' }}</span>
          </p>
          <p v-if="cover.attribution" class="ai-enhance-drawer__cover-attr">来源署名：{{ cover.attribution }}</p>
        </div>
      </div>

      <div class="ai-enhance-drawer__section ai-enhance-drawer__section--divided">
        <div class="ai-enhance-drawer__section-head">
          <div class="ai-enhance-drawer__section-title">
            <base-icon icon="Clapperboard" :size="13" aria-hidden="true" />
            <span>{{
              storyboard.mode === 'image-cinema'
                ? '原图运镜分镜'
                : storyboard.mode === 'song-custom-3d'
                  ? '3D 舞台分镜'
                  : storyboard.mode === 'song-custom'
                    ? '曲目专属分镜'
                    : 'AI 整曲情绪分镜'
            }}</span>
          </div>
          <div class="ai-enhance-drawer__head-right">
            <span
              class="ai-enhance-drawer__active-pill"
              :class="{ 'ai-enhance-drawer__active-pill--muted': !storyboard.enabled }"
            >
              <template v-if="storyboard.enabled">
                {{ storyboard.advisor === 'ai-director' ? 'AI 导演编排' : '能量节拍编排' }} ·
                {{ storyboard.sections.length }} 段
              </template>
              <template v-else>未启用</template>
            </span>
            <button
              v-if="storyboard.enabled"
              type="button"
              class="ai-enhance-drawer__ghost-pill"
              @click="emit('disableStoryboard')"
            >
              关闭
            </button>
            <button
              v-else-if="storyboard.sections.length"
              type="button"
              class="ai-enhance-drawer__ghost-pill ai-enhance-drawer__storyboard-resume"
              :disabled="!hasAudioTrack || isPlanningStoryboard"
              @click="emit('resumeStoryboard')"
            >
              继续原分镜
            </button>
          </div>
        </div>

        <div v-if="!storyboard.enabled" class="ai-enhance-drawer__gate">
          <p class="ai-enhance-drawer__gate-desc">
            <template v-if="hasAudioTrack">
              离线分析整曲低频能量曲线与鼓点，自动切分前奏 / 主歌 / 副歌 Drop，并联动切换 WebGL2
              背景光影、电影后期与歌词排版，导出 MP4 逐帧同构。
            </template>
            <template v-else>
              请先导入本地歌曲，即可按真实波形能量起伏一键编排整曲多段 MV 分镜与强拍闪切转场。
            </template>
          </p>
          <div class="ai-enhance-drawer__gate-actions">
            <base-button
              variant="primary"
              size="sm"
              class="ai-enhance-drawer__primary-btn ai-enhance-drawer__storyboard-btn"
              :class="{ 'ai-enhance-drawer__primary-btn--loading': isPlanningStoryboard }"
              :disabled="!hasAudioTrack || isPlanningStoryboard"
              :aria-busy="isPlanningStoryboard"
              @click="emit('generateStoryboard')"
            >
              <base-loading v-if="isPlanningStoryboard" :size="13" color="currentColor" />
              <base-icon v-else icon="Clapperboard" :size="13" aria-hidden="true" />
              <span>{{ isPlanningStoryboard ? '正在切分段落与编排分镜…' : '一键生成整曲分镜剧本' }}</span>
            </base-button>
            <button
              v-if="!hasAudioTrack"
              type="button"
              class="ai-enhance-drawer__sub-btn"
              @click="emit('requestAudioPick')"
            >
              <base-icon icon="Music" :size="12" aria-hidden="true" />
              <span>导入歌曲</span>
            </button>
          </div>
          <p v-if="isPlanningStoryboard || storyboardStatusMessage" class="ai-enhance-drawer__status-bar" role="status">
            <base-loading v-if="isPlanningStoryboard" :size="12" />
            <span>{{ storyboardStatusMessage || '正在分析整曲低频能量曲线与鼓点边界…' }}</span>
          </p>
        </div>

        <div v-else class="ai-enhance-drawer__storyboard-panel">
          <div class="ai-enhance-drawer__storyboard-summary-bar">
            <p class="ai-enhance-drawer__storyboard-summary-text">
              {{ storyboard.summary || '已开启整曲情绪分镜，点击任意段落可直达预览对应视觉切景' }}
            </p>
            <button
              type="button"
              class="ai-enhance-drawer__mini-action ai-enhance-drawer__storyboard-btn"
              :disabled="isPlanningStoryboard"
              :aria-busy="isPlanningStoryboard"
              @click="emit('generateStoryboard')"
            >
              <base-loading v-if="isPlanningStoryboard" :size="11" color="currentColor" />
              <base-icon v-else icon="RotateCw" :size="11" aria-hidden="true" />
              <span>{{ isPlanningStoryboard ? '编排中…' : '重新编排' }}</span>
            </button>
          </div>

          <div class="ai-enhance-drawer__storyboard-list" role="list" aria-label="整曲分镜段落列表">
            <div
              v-for="(item, idx) in storyboardSectionRows"
              :key="item.section.id"
              class="ai-enhance-drawer__storyboard-row"
              :class="{ 'ai-enhance-drawer__storyboard-row--active': item.section.id === activeStoryboardSectionId }"
              role="listitem"
            >
              <button
                type="button"
                class="ai-enhance-drawer__storyboard-jump"
                @click="emit('seekStoryboardSection', item.section)"
              >
                <span class="ai-enhance-drawer__storyboard-dot" :style="{ background: item.color }" />
                <div class="ai-enhance-drawer__storyboard-info">
                  <div class="ai-enhance-drawer__storyboard-top">
                    <span class="ai-enhance-drawer__storyboard-name">{{ item.section.label }}</span>
                    <span class="ai-enhance-drawer__storyboard-time">{{ item.timeLabel }}</span>
                  </div>
                  <div class="ai-enhance-drawer__storyboard-meta">
                    <span>{{ item.shaderLabel }}</span>
                    <span v-if="item.lyricLabel">· {{ item.lyricLabel }}</span>
                  </div>
                </div>
              </button>

              <button
                v-if="idx > 0"
                type="button"
                class="ai-enhance-drawer__storyboard-trans-btn"
                title="点击切换入段转场效果（溶解 / 闪切 / 推拉）"
                @click="emit('cycleStoryboardTransition', item.section.id)"
              >
                {{ item.transitionLabel }}
              </button>
              <span v-else class="ai-enhance-drawer__storyboard-start-tag">起势</span>
            </div>
          </div>

          <p v-if="isPlanningStoryboard || storyboardStatusMessage" class="ai-enhance-drawer__status-bar" role="status">
            <base-loading v-if="isPlanningStoryboard" :size="12" />
            <span>{{ storyboardStatusMessage || 'AI 导演正在重新编排分镜…' }}</span>
          </p>
        </div>
      </div>
    </div>
  </base-drawer>
</template>

<script setup lang="ts">
import {
  MUSIC_AUDIO_FX_PRESETS,
  MUSIC_COVER_ANCHOR_OPTIONS,
  MUSIC_COVER_STYLE_PRESETS,
  MUSIC_POST_FX_PRESETS,
  MUSIC_SECTION_KIND_META,
} from '@prism-reel/shared';
import type {
  MusicAudioFxPreset,
  MusicAudioFxPresetMeta,
  MusicCoverAnchor,
  MusicCoverCandidate,
  MusicCoverStyle,
  MusicPostFxConfig,
  MusicPostFxPreset,
  MusicPostFxPresetMeta,
  MusicStoryboardSection,
  MusicTransitionStyle,
  MusicVisualCoverAsset,
  MusicVisualLyricStyle,
  MusicVisualStoryboard,
} from '@prism-reel/shared';

import { resolveExportedClipDurationSec } from '@/engine';

import { formatStoryboardSectionBackground, formatTimecode } from '../../../utils/format-helpers';
import type { PostFxNumericField } from '@/types';

const LYRIC_STYLE_SHORT_LABELS: Record<MusicVisualLyricStyle, string> = {
  'focus-depth': '三行景深',
  'cinema-line': '电影单行',
  'editorial-kinetic': '杂志爆发',
  hidden: '无歌词',
};

const TRANSITION_SHORT_LABELS: Record<MusicTransitionStyle, string> = {
  crossfade: '溶解',
  'beat-flash': '闪切',
  'zoom-cut': '推拉',
};

const visible = defineModel<boolean>({ default: false });

const props = defineProps<{
  /**
   * 当前激活的多维空间/氛围声场预设
   */
  fxPreset: MusicAudioFxPreset;

  /**
   * 声场强度（0~1）
   */
  fxIntensity: number;

  /**
   * Slowed + Reverb 播放倍速（0.78~0.94）
   */
  playbackRate: number;

  /**
   * 8D 实时方位读数（仅 8D 模式展示）
   */
  panReadout: string;

  /**
   * 当前裁剪起点与终点（秒），用于计算 Slowed 同步后的实际成片时长
   */
  trimStartSec: number;
  trimEndSec: number;

  /**
   * 当前 WebGL2 2-Pass FBO 电影后期与虚拟镜头配置
   */
  postFx: MusicPostFxConfig;

  /**
   * 当前按需开启的智能封面资产与构图落点配置
   */
  cover: MusicVisualCoverAsset;

  /**
   * 是否已选择/载入真实本地音频
   */
  hasAudioTrack: boolean;

  /**
   * 舞台画布是否已完成首次渲染
   */
  hasFirstFrame: boolean;

  /**
   * 是否正在检索封面或执行 AI 择位
   */
  isResolvingCover: boolean;

  /**
   * 当前封面解析或搜图状态提示文案
   */
  coverStatusMessage: string;

  /**
   * 4 级封面瀑布流或 Openverse 返回的可切换候选图列表
   */
  coverCandidates: readonly MusicCoverCandidate[];

  /**
   * 当前整曲情绪分镜配置
   */
  storyboard: MusicVisualStoryboard;

  /**
   * 是否正在执行音频情绪段落切分或 AI 分镜剧本编排
   */
  isPlanningStoryboard: boolean;

  /**
   * 分镜编排状态提示文案
   */
  storyboardStatusMessage: string;

  /**
   * 当前播放头命中的分镜段落 ID
   */
  activeStoryboardSectionId: string | null;
}>();

const emit = defineEmits<{
  selectPreset: [preset: MusicAudioFxPreset];
  updateIntensity: [intensity: number];
  updatePlaybackRate: [rate: number];
  selectPostFxPreset: [preset: MusicPostFxPreset];
  updatePostFx: [patch: Partial<MusicPostFxConfig>];
  enableSmartCover: [];
  disableCover: [];
  recomputeCoverPlacement: [];
  selectCoverStyle: [style: MusicCoverStyle];
  selectCoverAnchor: [anchor: MusicCoverAnchor];
  updateCoverScale: [scale: number];
  selectCoverCandidate: [candidate: MusicCoverCandidate];
  searchCover: [query: string];
  uploadCustomCover: [file: File];
  applyCoverPalette: [];
  generateStoryboard: [];
  disableStoryboard: [];
  resumeStoryboard: [];
  seekStoryboardSection: [section: MusicStoryboardSection];
  cycleStoryboardTransition: [sectionId: string];
  requestAudioPick: [];
  peekStage: [];
}>();

const coverUploadInputRef = useTemplateRef<HTMLInputElement>('coverUploadInputRef');
const coverSearchInput = ref('');

const presets = MUSIC_AUDIO_FX_PRESETS;
const postFxPresets = MUSIC_POST_FX_PRESETS;
const coverStylePresets = MUSIC_COVER_STYLE_PRESETS;
const coverAnchorOptions = MUSIC_COVER_ANCHOR_OPTIONS;

const activeMeta = computed<MusicAudioFxPresetMeta>(() => {
  return presets.find((item) => item.id === props.fxPreset) ?? presets[0]!;
});

const activePostFxMeta = computed<MusicPostFxPresetMeta>(() => {
  return postFxPresets.find((item) => item.id === props.postFx.preset) ?? postFxPresets[1]!;
});

const canEnableSmartCover = computed<boolean>(() => props.hasAudioTrack && props.hasFirstFrame);

const storyboardSectionRows = computed(() =>
  props.storyboard.sections.map((section) => {
    const meta = MUSIC_SECTION_KIND_META[section.kind];
    const shaderLabel = formatStoryboardSectionBackground(section);
    const lyricLabel = section.scenePatch.lyricStyle ? LYRIC_STYLE_SHORT_LABELS[section.scenePatch.lyricStyle] : '';
    return {
      section,
      color: meta.color,
      timeLabel: `${formatTimecode(section.startSec)}–${formatTimecode(section.endSec)}`,
      shaderLabel,
      lyricLabel,
      transitionLabel: TRANSITION_SHORT_LABELS[section.transition],
    };
  })
);

const coverSourceLabel = computed<string>(() => {
  switch (props.cover.source) {
    case 'embedded':
      return '内嵌封面';
    case 'sibling':
      return '同目录封面';
    case 'itunes':
      return '曲库封面';
    case 'openverse':
      return 'CC 意境图';
    case 'custom':
      return '本地自选';
    default:
      return '艺术封套';
  }
});

const slowedDurationHint = computed<string>(() => {
  const sourceSpan = Math.max(0.5, props.trimEndSec - props.trimStartSec);
  const outputSpan = resolveExportedClipDurationSec(
    props.trimStartSec,
    props.trimEndSec,
    'slowed-reverb',
    props.playbackRate
  );
  return `原片段 ${sourceSpan.toFixed(1)}s → 慢放成片 ${outputSpan.toFixed(1)}s（歌词、波形与导出自动锁相）`;
});

/**
 * 切换目标声场预设
 */
const handleSelectPreset = (preset: MusicAudioFxPreset): void => {
  emit('selectPreset', preset);
};

/**
 * 响应声场强度滑块拖拽
 */
const handleIntensityInput = (nextVal: number): void => {
  emit('updateIntensity', Math.round(nextVal * 100) / 100);
};

/**
 * 响应 Slowed + Reverb 倍速滑块拖拽
 */
const handleRateInput = (nextVal: number): void => {
  emit('updatePlaybackRate', Math.round(nextVal * 100) / 100);
};

/**
 * 切换电影后期与虚拟镜头预设档位
 */
const handleSelectPostFxPreset = (preset: MusicPostFxPreset): void => {
  emit('selectPostFxPreset', preset);
};

/**
 * 响应电影后期四维光学滑块拖拽微调
 */
const handlePostFxSliderInput = (field: PostFxNumericField, nextVal: number): void => {
  emit('updatePostFx', { [field]: Math.round(nextVal * 100) / 100 });
};

/**
 * 响应封面缩放滑块拖拽微调
 */
const handleCoverScaleInput = (nextVal: number): void => {
  emit('updateCoverScale', Math.round(nextVal * 100) / 100);
};

/**
 * 打开本地封面图片文件选择器
 */
const handleTriggerCoverUpload = (): void => {
  coverUploadInputRef.value?.click();
};

/**
 * 读取用户选择的本地封面图片文件并交给父级压缩落盘
 */
const handleCoverFileChange = (event: Event): void => {
  const input = event.target as HTMLInputElement | null;
  const file = input?.files?.[0];
  if (!file) {
    return;
  }
  emit('uploadCustomCover', file);
  if (input) {
    input.value = '';
  }
};

/**
 * 提交意境检索词至免 Key Openverse CC 图库
 */
const handleSubmitCoverSearch = (): void => {
  emit('searchCover', coverSearchInput.value.trim());
};
</script>

<style lang="scss" src="./ai-enhance-drawer.scss" scoped></style>
