<template>
  <aside class="director-panel" aria-label="AI 视觉导演">
    <div class="director-panel__head">
      <div class="director-panel__head-left">
        <lucide-icon icon="Sparkles" :size="15" class="director-panel__head-icon" aria-hidden="true" />
        <span class="director-panel__title">AI 视觉导演</span>
      </div>

      <div class="director-panel__head-actions">
        <button
          type="button"
          class="director-panel__ghost-btn"
          :title="isQuickPresetsOpen ? '收起快捷预设' : '展开 6 套首发背景预设'"
          @click="isQuickPresetsOpen = !isQuickPresetsOpen"
        >
          <span>{{ isQuickPresetsOpen ? '收起预设' : '快捷预设' }}</span>
          <lucide-icon :icon="isQuickPresetsOpen ? 'ChevronDown' : 'ChevronRight'" :size="13" aria-hidden="true" />
        </button>

        <button
          v-if="messages.length > 0 && !isGenerating"
          type="button"
          class="director-panel__icon-btn"
          title="清空对话历史"
          aria-label="清空对话历史"
          @click="emit('clearHistory')"
        >
          <lucide-icon icon="Trash2" :size="14" aria-hidden="true" />
        </button>
      </div>
    </div>

    <div class="director-panel__pinned">
      <div v-if="isQuickPresetsOpen" class="director-panel__preset-strip">
        <div class="director-panel__preset-grid">
          <button
            v-for="item in inspirations"
            :key="item.id"
            type="button"
            class="director-panel__preset-btn"
            :class="{ 'director-panel__preset-btn--active': currentShaderId === item.scene.shaderId }"
            @click="emit('selectPreset', item)"
          >
            {{ item.title }}
          </button>
        </div>
      </div>

      <div class="director-panel__audio-card">
        <div class="director-panel__audio-meta">
          <lucide-icon icon="Music" :size="15" class="director-panel__audio-icon" aria-hidden="true" />
          <div class="director-panel__audio-copy">
            <span class="director-panel__audio-title">{{ audioTitle }}</span>
            <span
              class="director-panel__audio-sub"
              :class="{ 'director-panel__audio-sub--error': hasAudioError }"
              :title="audioSubtitle"
            >
              {{ audioSubtitle }}
            </span>
          </div>
        </div>

        <button type="button" class="director-panel__audio-btn" @click="emit('requestAudioPick')">
          {{ hasAudioMeta ? '更换音频' : '导入音频' }}
        </button>
      </div>
    </div>

    <base-scrollbar ref="streamScrollRef" class="director-panel__scroll">
      <div class="director-panel__stream">
        <div v-if="messages.length === 0 && !isGenerating" class="director-panel__welcome">
          <p class="director-panel__welcome-title">描述你想要的画面氛围、配色或全新特效</p>
          <p class="director-panel__welcome-desc">
            支持直接微调内置电影级着色器，也可让本地大模型为你编写全新的自定义 WebGL2 GLSL 300 es
            动态背景（自动编译自检，出错静默修复）。
          </p>

          <div class="director-panel__chips">
            <button
              v-for="chip in starterPromptChips"
              :key="chip.label"
              type="button"
              class="director-panel__chip"
              @click="handleApplyStarterChip(chip.prompt)"
            >
              <span>{{ chip.label }}</span>
              <lucide-icon icon="ArrowUp" :size="12" aria-hidden="true" />
            </button>
          </div>
        </div>

        <article
          v-for="msg in messages"
          :key="msg.id"
          class="director-panel__msg"
          :class="`director-panel__msg--${msg.role}`"
        >
          <div v-if="msg.role === 'user'" class="director-panel__user-bubble">
            {{ msg.content }}
          </div>

          <div v-else class="director-panel__ai-turn">
            <details v-if="msg.reasoning" class="director-panel__reasoning">
              <summary class="director-panel__reasoning-summary">查看导演思考过程</summary>
              <p class="director-panel__reasoning-body">{{ msg.reasoning }}</p>
            </details>

            <p class="director-panel__ai-text">{{ msg.content }}</p>

            <div
              v-if="msg.sceneSnapshot"
              class="director-panel__version-card"
              :class="{ 'director-panel__version-card--active': activeVersionId === msg.id }"
            >
              <div class="director-panel__version-info">
                <span class="director-panel__swatch" :style="buildSwatchStyle(msg.sceneSnapshot)" />
                <div class="director-panel__version-meta">
                  <span class="director-panel__version-name">
                    {{ msg.versionLabel ? `${msg.versionLabel} · ` : '' }}{{ msg.versionTitle || '视觉场景版本' }}
                  </span>
                  <span class="director-panel__version-sub">
                    {{ formatShaderStatusLabel(msg.shaderStatus) }} · 律动 {{ msg.sceneSnapshot.intensity.toFixed(1) }}x
                    <template v-if="msg.modelName"> · {{ msg.modelName }}</template>
                  </span>
                </div>
              </div>

              <button
                type="button"
                class="director-panel__restore-btn"
                :disabled="activeVersionId === msg.id || isGenerating"
                @click="emit('restoreVersion', msg)"
              >
                {{ activeVersionId === msg.id ? '当前版本' : '恢复此版本' }}
              </button>
            </div>
          </div>
        </article>

        <article v-if="isGenerating" class="director-panel__msg director-panel__msg--assistant">
          <div class="director-panel__ai-turn director-panel__ai-turn--streaming">
            <div class="director-panel__status-pill">
              <circle-loading :size="13" />
              <span>{{ streamingStatus || 'AI 视觉导演思考中…' }}</span>
            </div>

            <div v-if="streamingReasoning" class="director-panel__reasoning-live">
              {{ streamingReasoning }}
            </div>

            <p v-if="streamingText" class="director-panel__ai-text">
              {{ streamingText }}
            </p>
          </div>
        </article>

        <div v-if="directorError" class="director-panel__error" role="alert">
          <div class="director-panel__error-copy">
            <lucide-icon icon="CircleAlert" :size="14" aria-hidden="true" />
            <span>{{ directorError }}</span>
          </div>
          <button
            v-if="canOpenModelSettings"
            type="button"
            class="director-panel__error-btn"
            @click="emit('openModelSettings')"
          >
            去配置模型
          </button>
        </div>
      </div>
    </base-scrollbar>

    <div class="director-panel__composer">
      <prompt-composer
        ref="composerRef"
        v-model="promptDraft"
        :accept="audioAcceptRules"
        :max-files="1"
        :min-rows="2"
        :is-generating="isGenerating"
        placeholder="描述你想调整的光影、色板，或要求生成全新 WebGL2 特效…"
        submit-label="发送导演"
        clear-on-submit
        @submit="handleSubmit"
        @stop="emit('stop')"
      />
    </div>
  </aside>
</template>

<script setup lang="ts">
import { nextTick, ref, useTemplateRef, watch } from 'vue';
import type { CSSProperties } from 'vue';
import { MUSIC_AUDIO_ACCEPT_RULES, MUSIC_VISUAL_INSPIRATIONS } from '@prism-reel/shared';
import type {
  MusicDirectorMessage,
  MusicDirectorShaderStatus,
  MusicVisualInspiration,
  MusicVisualScene,
  MusicVisualShaderId,
} from '@prism-reel/shared';

import BaseScrollbar from '@/components/base/base-scrollbar/index.vue';
import CircleLoading from '@/components/base/circle-loading/index.vue';
import LucideIcon from '@/components/base/lucide-icon/index.vue';
import PromptComposer from '@/components/business/prompt-composer/index.vue';
import type { ComposerSubmitPayload } from '@/types';

interface StarterPromptChip {
  label: string;
  prompt: string;
}

const props = defineProps<{
  /**
   * 当前激活的背景着色器标识
   */
  currentShaderId: MusicVisualShaderId;

  /**
   * 是否已绑定音频元信息
   */
  hasAudioMeta: boolean;

  /**
   * 音频卡片主标题
   */
  audioTitle: string;

  /**
   * 音频卡片副标题（时长 / BPM / 报错文案）
   */
  audioSubtitle: string;

  /**
   * 音频卡片是否处于错误态
   */
  hasAudioError: boolean;

  /**
   * 持久化历史对话与版本记录
   */
  messages: readonly MusicDirectorMessage[];

  /**
   * 当前画布对应的激活版本消息 ID
   */
  activeVersionId: string | null;

  /**
   * 是否处于 AI 导演流式生成或自愈修复中
   */
  isGenerating: boolean;

  /**
   * 流式阶段进度提示
   */
  streamingStatus: string;

  /**
   * 流式思考链增量内容
   */
  streamingReasoning: string;

  /**
   * 流式正文增量内容
   */
  streamingText: string;

  /**
   * 最近一次导演调用失败提示
   */
  directorError: string;

  /**
   * 失败原因是否需要引导打开设置页模型面板
   */
  canOpenModelSettings: boolean;
}>();

const emit = defineEmits<{
  selectPreset: [inspiration: MusicVisualInspiration];
  requestAudioPick: [];
  submit: [payload: ComposerSubmitPayload];
  stop: [];
  restoreVersion: [message: MusicDirectorMessage];
  clearHistory: [];
  openModelSettings: [];
}>();

const streamScrollRef = useTemplateRef<InstanceType<typeof BaseScrollbar>>('streamScrollRef');
const composerRef = useTemplateRef<InstanceType<typeof PromptComposer>>('composerRef');

const inspirations = MUSIC_VISUAL_INSPIRATIONS;
const audioAcceptRules = [...MUSIC_AUDIO_ACCEPT_RULES];

const promptDraft = ref('');
const isQuickPresetsOpen = ref(true);

const starterPromptChips: readonly StarterPromptChip[] = [
  {
    label: '深紫霓虹雨夜 + 拟物黑胶，强化低频律动',
    prompt: '把场景切换为深紫与洋红交织的午夜雨窗氛围，换上拟物黑胶唱片主体，低频鼓点律动增强到 1.35',
  },
  {
    label: '全新生成：暗夜赛博樱花粒子雨 WebGL2 着色器',
    prompt:
      '请为我编写一个全新的自定义 WebGL2 着色器：暗夜极黑星空下飘落的发光樱花光瓣与柔和星尘，随低音鼓点呼吸闪烁并随 8D 声像微微漂移',
  },
  {
    label: '暖金电影质感 + 纯净电影排版与单行字幕',
    prompt: '把整体色调调成克制的暗金电影质感，切换为纯净电影前景与底部电影单行歌词，流速放缓更沉静',
  },
] as const;

/**
 * 构造版本卡片左侧的色板渐变微缩预览色块
 */
const buildSwatchStyle = (scene: MusicVisualScene): CSSProperties => ({
  backgroundImage: `linear-gradient(135deg, ${scene.palette.bg} 0%, ${scene.palette.c1} 55%, ${scene.palette.c2} 100%)`,
});

/**
 * 映射着色器状态标记为简短中文描述
 */
const formatShaderStatusLabel = (status: MusicDirectorShaderStatus): string => {
  if (status === 'custom-ok') {
    return 'AI 自定义 GLSL · 编译通过';
  }
  if (status === 'custom-repaired') {
    return 'AI 自定义 GLSL · 自愈通过';
  }
  if (status === 'custom-fallback') {
    return '自定义异常 · 已回退安全画面';
  }
  return 'WebGL2 实时渲染';
};

/**
 * 将对话列表滚动至底部，保证流式输出与新版本卡片始终可见
 */
const scrollStreamToBottom = (): void => {
  void nextTick(() => {
    const wrap = streamScrollRef.value?.wrapRef;
    if (wrap) {
      wrap.scrollTop = wrap.scrollHeight;
    }
  });
};

/**
 * 点击示例提示词芯片后直接填入输入框并触发发送
 */
const handleApplyStarterChip = (prompt: string): void => {
  promptDraft.value = prompt;
  composerRef.value?.focus();
};

/**
 * 转发通用输入框提交事件给 StudioView 编排
 */
const handleSubmit = (payload: ComposerSubmitPayload): void => {
  if (props.messages.length >= 1) {
    isQuickPresetsOpen.value = false;
  }
  emit('submit', payload);
};

watch(
  () => [props.messages.length, props.streamingText.length, props.streamingStatus, props.isGenerating],
  () => {
    scrollStreamToBottom();
  }
);

watch(
  () => props.messages.length,
  (count) => {
    if (count > 0) {
      isQuickPresetsOpen.value = false;
    }
  }
);
</script>

<style lang="scss" src="./director-panel.scss" scoped></style>
