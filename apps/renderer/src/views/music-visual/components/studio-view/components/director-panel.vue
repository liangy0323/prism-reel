<template>
  <aside
    class="director-panel"
    :class="{ 'director-panel--collapsed': isCollapsed }"
    :aria-hidden="isCollapsed || undefined"
    aria-label="AI 视觉导演"
  >
    <div class="director-panel__head">
      <div class="director-panel__head-left">
        <base-icon icon="Sparkles" :size="15" class="director-panel__head-icon" aria-hidden="true" />
        <span class="director-panel__title">AI 视觉导演</span>
      </div>

      <div class="director-panel__head-actions">
        <button
          type="button"
          class="director-panel__ghost-btn"
          :title="isQuickPresetsOpen ? '收起快捷预设' : '展开 8 套流派背景预设'"
          @click="isQuickPresetsOpen = !isQuickPresetsOpen"
        >
          <span>{{ isQuickPresetsOpen ? '收起预设' : '快捷预设' }}</span>
          <base-icon :icon="isQuickPresetsOpen ? 'ChevronDown' : 'ChevronRight'" :size="13" aria-hidden="true" />
        </button>

        <button
          v-if="messages.length > 0 && !isGenerating"
          type="button"
          class="director-panel__icon-btn"
          title="清空对话历史"
          aria-label="清空对话历史"
          @click="emits('clearHistory')"
        >
          <base-icon icon="Trash2" :size="14" aria-hidden="true" />
        </button>

        <button
          type="button"
          class="director-panel__icon-btn director-panel__icon-btn--neutral"
          title="收起导演栏，扩大舞台预览"
          aria-label="收起导演栏"
          @click="emits('collapse')"
        >
          <base-icon icon="ChevronLeft" :size="15" aria-hidden="true" />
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
            @click="emits('selectPreset', item)"
          >
            {{ item.title }}
          </button>
        </div>
      </div>

      <div class="director-panel__audio-card" :class="{ 'director-panel__audio-card--analyzing': isAnalyzingAudio }">
        <div class="director-panel__audio-meta">
          <span class="director-panel__audio-icon-slot" aria-hidden="true">
            <base-loading v-if="isAnalyzingAudio" :size="15" />
            <base-icon v-else icon="Music" :size="15" class="director-panel__audio-icon" />
          </span>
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

        <button
          type="button"
          class="director-panel__audio-btn"
          :disabled="isAnalyzingAudio"
          @click="emits('requestAudioPick')"
        >
          {{ isAnalyzingAudio ? '解析中…' : hasAudioMeta ? '更换音频' : '导入音频' }}
        </button>
      </div>

      <div v-if="storyboardActive" class="director-panel__layer-banner" role="status">
        <div class="director-panel__layer-top">
          <span class="director-panel__layer-tag">
            <base-icon icon="Clapperboard" :size="12" aria-hidden="true" />
            <span>分镜接管中</span>
          </span>
          <span v-if="activeStoryboardSummary" class="director-panel__layer-seg" :title="activeStoryboardSummary">
            {{ activeStoryboardSummary }}
          </span>
          <button
            type="button"
            class="director-panel__layer-pause"
            title="暂停整曲分镜，直接预览项目基准画面"
            @click="emits('disableStoryboard')"
          >
            暂停分镜
          </button>
        </div>
        <p class="director-panel__layer-desc">
          {{
            baseEditFeedback || '切预设、发送指令或恢复版本将更新「项目基准」，各段落分镜会按时间轴优先覆盖对应时段。'
          }}
        </p>
      </div>
    </div>

    <p v-if="baseEditFeedback && !storyboardActive" class="director-panel__layer-desc" role="status">
      {{ baseEditFeedback }}
    </p>

    <base-scrollbar ref="streamScrollRef" class="director-panel__scroll" @scroll="rememberScrollPosition">
      <div ref="streamBodyRef" class="director-panel__stream">
        <div v-if="messages.length === 0 && !isGenerating" class="director-panel__welcome">
          <p class="director-panel__welcome-title">描述你想为这首歌创作的画面</p>
          <p class="director-panel__welcome-desc">
            可以围绕原图编排镜头、为曲目创作原创 WebGL2 光影，或搭建可运镜的 3D 舞台。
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
              <base-icon icon="ArrowUp" :size="12" aria-hidden="true" />
            </button>
          </div>
        </div>

        <article
          v-for="{ key, msg, current } in conversationRows"
          :key="key"
          class="director-panel__msg"
          :class="`director-panel__msg--${msg?.role ?? 'assistant'}`"
        >
          <div v-if="msg?.role === 'user'" class="director-panel__user-bubble">
            {{ msg.content }}
          </div>

          <div v-else class="director-panel__ai-turn" :class="{ 'director-panel__ai-turn--streaming': current }">
            <director-progress-steps v-if="current" :steps="props.progressSteps" />
            <div v-if="current && !msg && streamingReasoning" class="director-panel__reasoning-live">
              {{ streamingReasoning }}
            </div>
            <details v-if="msg?.reasoning" class="director-panel__reasoning">
              <summary class="director-panel__reasoning-summary">查看导演思考过程</summary>
              <p class="director-panel__reasoning-body">{{ msg.reasoning }}</p>
            </details>

            <director-message-markdown
              v-if="msg || streamingText"
              :content="msg?.content ?? streamingText"
              :streaming="current && !msg"
            />
            <director-action-trace v-if="msg?.actionTrace?.length" :items="msg.actionTrace" />
            <button
              v-if="msg && pendingStoryboardIds?.includes(msg.id)"
              type="button"
              class="director-panel__restore-btn"
              :disabled="isGenerating || Boolean(applyingSuggestionId)"
              @click="emits('applyPendingStoryboard', msg.id)"
            >
              应用已生成的分镜
            </button>

            <div
              v-if="msg && imageSuggestions?.[msg.id]?.length"
              class="director-panel__suggestions"
              aria-label="开源 CC 意境配图推荐"
            >
              <div class="director-panel__suggestions-head">
                <base-icon icon="Image" :size="13" aria-hidden="true" />
                <span>开源 CC 意境配图（按许可署名 · 点击设为背景）</span>
              </div>
              <div class="director-panel__suggestions-grid">
                <button
                  v-for="candidate in imageSuggestions[msg.id]"
                  :key="candidate.id"
                  type="button"
                  class="director-panel__suggestion-card"
                  :disabled="isGenerating || applyingSuggestionId !== null"
                  :title="formatCandidateTooltip(candidate)"
                  @click="emits('applySuggestedImage', candidate)"
                >
                  <div class="director-panel__suggestion-media">
                    <img
                      :src="candidate.dataUrl"
                      :alt="candidate.title"
                      class="director-panel__suggestion-img"
                      loading="lazy"
                    />
                    <span class="director-panel__suggestion-badge">
                      {{ formatCandidateSourceLabel(candidate.source) }}
                      <template v-if="candidate.license"> · {{ candidate.license }}</template>
                    </span>
                  </div>
                  <span class="director-panel__suggestion-bar">
                    <span class="director-panel__suggestion-title">{{ candidate.title }}</span>
                    <span class="director-panel__suggestion-cta">
                      {{ applyingSuggestionId === candidate.id ? '应用中…' : '设为背景' }}
                    </span>
                  </span>
                </button>
              </div>
            </div>

            <div
              v-if="msg?.sceneSnapshot"
              class="director-panel__version-card"
              :class="{ 'director-panel__version-card--active': activeVersionId === msg.id }"
            >
              <div class="director-panel__version-info">
                <span
                  class="director-panel__swatch"
                  :class="{ 'director-panel__swatch--image': msg.sceneSnapshot.shaderId === 'image-backdrop' }"
                  :style="buildSwatchStyle(msg.sceneSnapshot)"
                  :title="msg.sceneSnapshot.shaderId === 'image-backdrop' ? '本地图片背景版本' : undefined"
                >
                  <base-icon
                    v-if="msg.sceneSnapshot.shaderId === 'image-backdrop'"
                    icon="Image"
                    :size="14"
                    class="director-panel__swatch-icon"
                    aria-hidden="true"
                  />
                </span>
                <div class="director-panel__version-meta">
                  <span class="director-panel__version-name">
                    {{ msg.versionLabel ? `${msg.versionLabel} · ` : '' }}{{ msg.versionTitle || '视觉场景版本' }}
                  </span>
                  <span class="director-panel__version-sub">
                    <template v-if="isStoryboardVersion(msg)">
                      {{ msg.sceneSnapshot.storyboard?.sections.length }} 段整曲分镜
                    </template>
                    <template v-else>
                      {{ formatShaderStatusLabel(msg.shaderStatus) }} · 律动
                      {{ msg.sceneSnapshot.intensity.toFixed(1) }}x
                    </template>
                    <template v-if="msg.modelName"> · {{ msg.modelName }}</template>
                  </span>
                  <span
                    v-if="msg.sceneSnapshot.backgroundImage?.attribution"
                    class="director-panel__version-credit"
                    :title="formatAssetAttributionTooltip(msg.sceneSnapshot.backgroundImage.attribution)"
                  >
                    {{ formatAssetAttributionLabel(msg.sceneSnapshot.backgroundImage.attribution) }}
                  </span>
                </div>
              </div>

              <button
                type="button"
                class="director-panel__restore-btn"
                :disabled="activeVersionId === msg.id || isGenerating || Boolean(applyingSuggestionId)"
                :title="storyboardActive && !isStoryboardVersion(msg) ? '恢复基准时暂停当前整曲分镜' : undefined"
                @click="emits('restoreVersion', msg)"
              >
                {{
                  activeVersionId === msg.id
                    ? storyboardActive
                      ? isStoryboardVersion(msg)
                        ? '当前分镜版本'
                        : '项目基准版本'
                      : '当前版本'
                    : '恢复此版本'
                }}
              </button>
            </div>
          </div>
        </article>

        <div v-if="directorError" class="director-panel__error" role="alert">
          <div class="director-panel__error-copy">
            <base-icon icon="CircleAlert" :size="14" aria-hidden="true" />
            <span>{{ directorError }}</span>
          </div>
          <button
            v-if="canOpenModelSettings"
            type="button"
            class="director-panel__error-btn"
            @click="emits('openModelSettings')"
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
        :accept="composerAcceptRules"
        :max-files="4"
        :min-rows="2"
        :is-generating="isGenerating"
        :resume-scope-key="props.projectId || 'studio'"
        placeholder="描述你想调整的画面、构图与律动，或选文件 / 拖入本地图片与音频…"
        drop-hint-text="松开鼠标，立即添加到导演指令"
        submit-label="发送导演"
        clear-on-submit
        @submit="handleSubmit"
        @stop="emits('stop')"
      />
    </div>
  </aside>
</template>

<script setup lang="ts">
import type { CSSProperties } from 'vue';
import { MUSIC_COMPOSER_ACCEPT_RULES, MUSIC_VISUAL_INSPIRATIONS } from '@prism-reel/shared';
import type {
  DirectorProgressStepItem,
  MusicAssetAttribution,
  MusicCoverCandidate,
  MusicCoverSource,
  MusicDirectorMessage,
  MusicDirectorShaderStatus,
  MusicVisualInspiration,
  MusicVisualScene,
  MusicVisualShaderId,
} from '@prism-reel/shared';

import type BaseScrollbar from '@/components/base/base-scrollbar/index.vue';
import DirectorActionTrace from '@/components/business/director-action-trace/index.vue';
import DirectorMessageMarkdown from '@/components/business/director-message-markdown/index.vue';
import DirectorProgressSteps from '@/components/business/director-progress-steps/index.vue';
import PromptComposer from '@/components/business/prompt-composer/index.vue';
import type { ComposerSubmitPayload, StarterPromptChip } from '@/types';

/**
 * AI 视觉导演面板组件输入参数
 */
interface Props {
  /**
   * 当前打开的项目 ID（用于未配置模型自动续发时的跨项目作用域隔离）
   */
  projectId?: string;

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
   * 是否正在后台 Web Worker 解码与分析音频波形
   */
  isAnalyzingAudio: boolean;

  /**
   * 音频卡片是否处于错误态
   */
  hasAudioError: boolean;

  /**
   * 持久化历史对话与版本记录
   */
  messages: readonly MusicDirectorMessage[];

  /**
   * 关联到指定助手消息 ID 的免版权意境配图候选列表
   */
  imageSuggestions?: Record<string, MusicCoverCandidate[]>;

  /**
   * 正在导入并应用为舞台背景的推荐配图候选 ID
   */
  applyingSuggestionId?: string | null;
  /**
   * 有分镜草稿等待用户确认的消息编号。
   */
  pendingStoryboardIds?: string[];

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
  progressSteps: readonly DirectorProgressStepItem[];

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

  /**
   * 是否折叠收起左侧导演栏（用于给右侧「AI 增强」抽屉腾出宽敞舞台预览空间）
   */
  isCollapsed?: boolean;

  /**
   * 当前是否开启了整曲情绪分镜覆盖层
   */
  storyboardActive?: boolean;

  /**
   * 当前时间点生效的分镜段落与着色器摘要
   */
  activeStoryboardSummary?: string;

  /**
   * 分镜接管状态下执行项目基准编辑后的即时说明文案
   */
  baseEditFeedback?: string;
}

/**
 * AI 视觉导演面板组件事件声明
 */
interface Emits {
  selectPreset: [inspiration: MusicVisualInspiration];
  requestAudioPick: [];
  submit: [payload: ComposerSubmitPayload];
  applySuggestedImage: [candidate: MusicCoverCandidate];
  applyPendingStoryboard: [messageId: string];
  stop: [];
  restoreVersion: [message: MusicDirectorMessage];
  clearHistory: [];
  openModelSettings: [];
  collapse: [];
  disableStoryboard: [];
}

/**
 * 分镜版本来自包含已执行分镜动作且保有剧本快照的助手记录。
 */
const isStoryboardVersion = (message: MusicDirectorMessage): boolean =>
  Boolean(
    message.sceneSnapshot?.storyboard?.enabled &&
    message.actionTrace?.some((item) => item.tool === 'plan_storyboard' && item.status === 'applied')
  );

const props = defineProps<Props>();
const emits = defineEmits<Emits>();

const streamScrollRef = useTemplateRef<InstanceType<typeof BaseScrollbar>>('streamScrollRef');
const streamBodyRef = useTemplateRef<HTMLElement>('streamBodyRef');
const composerRef = useTemplateRef<InstanceType<typeof PromptComposer>>('composerRef');

const inspirations = MUSIC_VISUAL_INSPIRATIONS;
const composerAcceptRules = [...MUSIC_COMPOSER_ACCEPT_RULES];

const promptDraft = ref('');
const isQuickPresetsOpen = ref(true);
const historyLengthAtStart = ref(0);

/**
 * 同一条用户消息对应的导演回复在流式、已提交和搜图回写阶段复用同一 DOM。
 * 附件预处理早于用户消息落盘，此时显示独立的临时进度行。
 */
const conversationRows = computed(() => {
  const rows = props.messages.map((msg, index) => {
    const previous = props.messages[index - 1];
    const reply = msg.role === 'assistant' && previous?.role === 'user';
    return {
      key: reply ? `reply-${previous.id}` : msg.id,
      msg: msg as MusicDirectorMessage | null,
      current:
        props.isGenerating && reply && index >= historyLengthAtStart.value && index === props.messages.length - 1,
    };
  });
  if (props.isGenerating && !rows.at(-1)?.current) {
    const latest = props.messages.at(-1);
    const key = latest?.role === 'user' ? `reply-${latest.id}` : 'director-input-progress';
    rows.push({ key, msg: null, current: true });
  }
  return rows;
});

watch(
  () => props.isGenerating,
  (generating) => {
    if (generating) historyLengthAtStart.value = props.messages.length;
  },
  { flush: 'sync' }
);

const starterPromptChips: readonly StarterPromptChip[] = [
  {
    label: '按歌曲原创光影',
    prompt: '根据歌曲、歌词意象和鼓点，生成一个符合这首歌意境的原创 WebGL2 画面',
  },
  {
    label: '复古 3D 黑胶唱片机',
    prompt: '做一个复古 3D 黑胶唱片机，胡桃木机身、旋转黑胶、弯曲的金属唱臂和暖光台灯，随鼓点缓慢推拉',
  },
  {
    label: '暗夜樱花粒子雨',
    prompt: '创作一幅原创 WebGL2 画面，让夜空的发光花瓣随低频鼓点呼吸，并随 8D 声像漂移',
  },
] as const;

/**
 * 构造版本卡片左侧的色板渐变微缩预览色块
 */
const buildSwatchStyle = (scene: MusicVisualScene): CSSProperties => ({
  backgroundImage: `linear-gradient(135deg, ${scene.palette.bg} 0%, ${scene.palette.c1} 55%, ${scene.palette.c2} 100%)`,
});

/**
 * 格式化开源候选图真实图源展示名
 */
const formatCandidateSourceLabel = (source: MusicCoverSource): string => {
  if (source === 'wikimedia') {
    return 'Wikimedia';
  }
  if (source === 'openverse') {
    return 'Openverse';
  }
  if (source === 'itunes') {
    return 'iTunes';
  }
  return '开源图库';
};

/**
 * 组装开源候选图完整悬停署名信息
 */
const formatCandidateTooltip = (candidate: MusicCoverCandidate): string => {
  const parts = [
    candidate.title,
    candidate.creator ? `作者：${candidate.creator}` : '',
    candidate.license ? `许可：${candidate.license}` : '',
    `图源：${formatCandidateSourceLabel(candidate.source)}`,
    candidate.sourcePageUrl ? `来源页：${candidate.sourcePageUrl}` : '',
  ].filter(Boolean);
  return parts.join(' | ');
};

/**
 * 格式化版本卡上持久化的背景图来源与许可摘要
 */
const formatAssetAttributionLabel = (attribution: MusicAssetAttribution): string => {
  const sourceName =
    attribution.source === 'wikimedia'
      ? 'Wikimedia'
      : attribution.source === 'openverse'
        ? 'Openverse'
        : attribution.source === 'itunes'
          ? 'iTunes'
          : '本地素材';
  return [sourceName, attribution.license, attribution.creator].filter(Boolean).join(' · ');
};

/**
 * 格式化版本卡署名悬停提示（含原始页面地址）
 */
const formatAssetAttributionTooltip = (attribution: MusicAssetAttribution): string => {
  const parts = [
    attribution.title ? `作品：${attribution.title}` : '',
    attribution.creator ? `作者：${attribution.creator}` : '',
    attribution.license ? `许可：${attribution.license}` : '',
    attribution.sourcePageUrl ? `来源页：${attribution.sourcePageUrl}` : '',
  ].filter(Boolean);
  return parts.join(' | ');
};

/**
 * 映射着色器状态标记为简短中文描述
 */
const formatShaderStatusLabel = (status: MusicDirectorShaderStatus): string => {
  if (status === 'image-backdrop') {
    return '本地图片背景 · 实时渲染';
  }
  if (status === 'custom-ok') {
    return 'AI 自定义 GLSL · 编译通过';
  }
  if (status === 'custom-repaired') {
    return 'AI 自定义 GLSL · 自愈通过';
  }
  if (status === 'custom-3d-ok') return 'Three.js 3D 舞台';
  if (status === 'custom-3d-repaired') return 'Three.js 3D 舞台 · 修复通过';
  if (status === 'custom-3d-fallback') return '3D 舞台校验失败 · 已保留画面';
  if (status === 'custom-fallback') {
    return '自定义异常 · 已回退安全画面';
  }
  return 'WebGL2 实时渲染';
};

/**
 * 在内容增高前记住用户的阅读位置。自身执行跟底后会同步记录位置，随后到达的滚动事件不会改变跟底意图。
 */
let followTail = true;
let previousScrollTop = 0;
let streamObserver: ResizeObserver | undefined;
const rememberScrollPosition = (): void => {
  const wrap = streamScrollRef.value?.wrapRef;
  if (!wrap || previousScrollTop === wrap.scrollTop) return;
  previousScrollTop = wrap.scrollTop;
  followTail = wrap.scrollHeight - wrap.clientHeight - wrap.scrollTop <= 64;
};

/**
 * Markdown 打字、候选图加载及容器尺寸变化均可能晚于 Vue 更新。在实际布局稳定后仅跟随已贴底的对话。
 */
const scrollStreamToBottom = (): void => {
  const wrap = streamScrollRef.value?.wrapRef;
  if (!wrap || !wrap.clientHeight) return;
  rememberScrollPosition();
  if (!followTail) return;
  wrap.scrollTop = wrap.scrollHeight;
  previousScrollTop = wrap.scrollTop;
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
  emits('submit', payload);
};

watch(
  () => props.messages.at(-1)?.id,
  () => {
    rememberScrollPosition();
    if (props.messages.at(-1)?.role === 'user') followTail = true;
    void nextTick(scrollStreamToBottom);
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

onMounted(() => {
  const wrap = streamScrollRef.value?.wrapRef;
  if (!wrap || !streamBodyRef.value) return;
  if (typeof ResizeObserver === 'function') {
    streamObserver = new ResizeObserver(scrollStreamToBottom);
    streamObserver.observe(wrap);
    streamObserver.observe(streamBodyRef.value);
  }
  scrollStreamToBottom();
});

onBeforeUnmount(() => streamObserver?.disconnect());
</script>

<style lang="scss" src="./director-panel.scss" scoped></style>
