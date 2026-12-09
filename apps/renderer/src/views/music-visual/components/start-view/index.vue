<template>
  <div class="music-start">
    <base-scrollbar>
      <div class="music-start__container">
        <section class="music-start__hero" :class="{ 'music-start__hero--empty': projectList.length === 0 }">
          <h1 class="music-start__heading">为音乐赋予动态画面</h1>

          <prompt-composer
            ref="composerRef"
            v-model="draftPrompt"
            class="music-start__composer"
            :accept="audioAcceptRules"
            :max-files="1"
            placeholder="描述你想要的画面氛围与光影，或直接拖入一首 MP3 / WAV…（Enter 开始创作）"
            drop-hint-text="松开鼠标，立即附加这首音频开始创作"
            submit-label="开始创作"
            clear-on-submit
            @submit="handleComposerSubmit"
            @files-change="handleFilesChange"
          >
            <template #toolbar-left>
              <button type="button" class="music-start__chip" @click="handleTriggerAudioPick">
                <lucide-icon icon="Music" :size="13" aria-hidden="true" />
                <span>导入音频</span>
              </button>

              <button
                type="button"
                class="music-start__chip"
                :title="draftAspectRatio === '16:9' ? '切换为 9:16 竖屏' : '切换为 16:9 横屏'"
                @click="handleToggleAspectRatio"
              >
                <lucide-icon
                  :icon="draftAspectRatio === '16:9' ? 'Monitor' : 'Smartphone'"
                  :size="13"
                  aria-hidden="true"
                />
                <span>{{ draftAspectRatio }}</span>
              </button>

              <button
                type="button"
                class="music-start__chip"
                :class="{ 'music-start__chip--active': isDraft8DEnabled }"
                :aria-pressed="isDraft8DEnabled"
                @click="isDraft8DEnabled = !isDraft8DEnabled"
              >
                <lucide-icon icon="Headphones" :size="13" aria-hidden="true" />
                <span>8D 环绕</span>
              </button>
            </template>
          </prompt-composer>

          <input ref="audioInputRef" type="file" :accept="audioInputAccept" hidden @change="handleAudioFileChange" />

          <div class="music-start__hints" aria-label="快速灵感词">
            <button
              v-for="item in inspirations"
              :key="item.id"
              type="button"
              class="music-start__hint-link"
              @click="handleApplyHint(item)"
            >
              {{ item.title }}
            </button>
          </div>

          <div v-if="errorMessage" class="music-start__error" role="status">
            <lucide-icon icon="CircleAlert" :size="15" aria-hidden="true" />
            <span>{{ errorMessage }}</span>
          </div>
        </section>

        <section class="music-start__library" aria-label="灵感与本地项目库">
          <div class="music-start__tabs" role="tablist">
            <div class="music-start__tabs-group">
              <button
                type="button"
                role="tab"
                class="music-start__tab"
                :class="{ 'music-start__tab--active': activeTab === 'inspirations' }"
                :aria-selected="activeTab === 'inspirations'"
                @click="activeTab = 'inspirations'"
              >
                <span>场景灵感</span>
                <span class="music-start__tab-count">{{ inspirations.length }}</span>
              </button>

              <button
                type="button"
                role="tab"
                class="music-start__tab"
                :class="{ 'music-start__tab--active': activeTab === 'projects' }"
                :aria-selected="activeTab === 'projects'"
                @click="activeTab = 'projects'"
              >
                <span>最近项目</span>
                <span class="music-start__tab-count">{{ projectList.length }}</span>
              </button>

              <button
                type="button"
                role="tab"
                class="music-start__tab"
                :class="{ 'music-start__tab--active': activeTab === 'templates' }"
                :aria-selected="activeTab === 'templates'"
                @click="activeTab = 'templates'"
              >
                <span>我的模板</span>
                <span class="music-start__tab-count">{{ templateList.length }}</span>
              </button>
            </div>

            <span class="music-start__tabs-sub">{{ activeTabDescription }}</span>
          </div>

          <div v-if="activeTab === 'inspirations'" class="music-start__grid music-start__grid--inspirations">
            <article v-for="item in inspirations" :key="item.id" class="music-start__tile">
              <button type="button" class="music-start__tile-trigger" @click="handleStartFromInspiration(item)">
                <div
                  class="music-start__preview"
                  :style="inspirationThumbs[item.id] ? undefined : buildAmbientPreviewStyle(item.scene.palette)"
                >
                  <img
                    v-if="inspirationThumbs[item.id]"
                    :src="inspirationThumbs[item.id]"
                    :alt="item.title"
                    class="music-start__preview-img"
                  />
                </div>
                <div class="music-start__tile-body">
                  <h3 class="music-start__tile-title">{{ item.title }}</h3>
                  <p class="music-start__tile-desc">{{ item.subtitle }}</p>
                </div>
              </button>
            </article>
          </div>

          <div v-else-if="activeTab === 'projects'">
            <div v-if="isLoading" class="music-start__state">
              <circle-loading :size="20" />
              <span>正在读取本地项目…</span>
            </div>

            <div v-else-if="projectList.length === 0" class="music-start__empty">
              <p class="music-start__empty-title">还没有本地音乐视效项目</p>
              <p class="music-start__empty-desc">
                在上方输入画面氛围、拖入一首音乐，或直接点选一套真实 WebGL2 场景灵感即可立刻开始创作。
              </p>
            </div>

            <div v-else class="music-start__grid music-start__grid--projects">
              <article v-for="project in projectList" :key="project.id" class="music-start__tile">
                <button type="button" class="music-start__tile-trigger" @click="handleOpenProject(project.id)">
                  <div
                    class="music-start__preview"
                    :style="resolveProjectThumb(project) ? undefined : buildAmbientPreviewStyle(project.scene.palette)"
                  >
                    <img
                      v-if="resolveProjectThumb(project)"
                      :src="resolveProjectThumb(project)"
                      :alt="project.name"
                      class="music-start__preview-img"
                    />
                  </div>
                </button>

                <div class="music-start__tile-footer">
                  <div class="music-start__tile-meta">
                    <h3 class="music-start__tile-title" :title="project.name">{{ project.name }}</h3>
                    <p class="music-start__tile-sub">
                      <span>{{ project.scene.aspectRatio }}</span>
                      <span>·</span>
                      <span>{{ getShaderDisplayName(project.scene.shaderId) }}</span>
                      <template v-if="project.audio?.enable8D">
                        <span>·</span>
                        <span>8D</span>
                      </template>
                      <span>·</span>
                      <span>{{ formatRelativeTime(project.updatedAt) }}</span>
                    </p>
                  </div>

                  <div class="music-start__tile-actions">
                    <button
                      v-if="pendingDeleteProjectId === project.id"
                      type="button"
                      class="music-start__confirm-delete"
                      @click="handleConfirmDeleteProject(project.id)"
                    >
                      确认删除
                    </button>
                    <button
                      v-else
                      type="button"
                      class="music-start__icon-btn"
                      title="删除项目"
                      aria-label="删除项目"
                      @click="pendingDeleteProjectId = project.id"
                    >
                      <lucide-icon icon="Trash2" :size="14" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              </article>
            </div>
          </div>

          <div v-else>
            <div v-if="templateList.length === 0" class="music-start__empty">
              <p class="music-start__empty-title">还没有个人专属模板</p>
              <p class="music-start__empty-desc">
                进入任意制作页调出满意的视觉风格后，点击顶部「存为模板」，后续日更换歌一键复用。
              </p>
            </div>

            <div v-else class="music-start__grid music-start__grid--projects">
              <article v-for="tpl in templateList" :key="tpl.id" class="music-start__tile">
                <button type="button" class="music-start__tile-trigger" @click="handleStartFromTemplate(tpl)">
                  <div
                    class="music-start__preview"
                    :style="resolveTemplateThumb(tpl) ? undefined : buildAmbientPreviewStyle(tpl.scene.palette)"
                  >
                    <img
                      v-if="resolveTemplateThumb(tpl)"
                      :src="resolveTemplateThumb(tpl)"
                      :alt="tpl.name"
                      class="music-start__preview-img"
                    />
                  </div>
                </button>

                <div class="music-start__tile-footer">
                  <div class="music-start__tile-meta">
                    <h3 class="music-start__tile-title" :title="tpl.name">{{ tpl.name }}</h3>
                    <p class="music-start__tile-sub">
                      <span>{{ tpl.scene.aspectRatio }}</span>
                      <span>·</span>
                      <span>{{ getShaderDisplayName(tpl.scene.shaderId) }}</span>
                      <template v-if="tpl.enable8D">
                        <span>·</span>
                        <span>默认 8D</span>
                      </template>
                    </p>
                  </div>

                  <div class="music-start__tile-actions">
                    <button
                      v-if="pendingDeleteTemplateId === tpl.id"
                      type="button"
                      class="music-start__confirm-delete"
                      @click="handleConfirmDeleteTemplate(tpl.id)"
                    >
                      确认删除
                    </button>
                    <button
                      v-else
                      type="button"
                      class="music-start__icon-btn"
                      title="删除模板"
                      aria-label="删除模板"
                      @click="pendingDeleteTemplateId = tpl.id"
                    >
                      <lucide-icon icon="Trash2" :size="14" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              </article>
            </div>
          </div>
        </section>
      </div>
    </base-scrollbar>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, shallowRef, useTemplateRef, watch } from 'vue';
import { storeToRefs } from 'pinia';
import { DEFAULT_MUSIC_VISUAL_SCENE, MUSIC_AUDIO_ACCEPT_RULES, MUSIC_VISUAL_INSPIRATIONS } from '@prism-reel/shared';
import type {
  AspectRatio,
  MusicVisualInspiration,
  MusicVisualProject,
  MusicVisualScene,
  MusicVisualTemplate,
} from '@prism-reel/shared';

import BaseScrollbar from '@/components/base/base-scrollbar/index.vue';
import CircleLoading from '@/components/base/circle-loading/index.vue';
import LucideIcon from '@/components/base/lucide-icon/index.vue';
import PromptComposer from '@/components/business/prompt-composer/index.vue';
import { renderSceneThumbnail } from '@/engine';
import { useModelStore, useMusicVisualStore } from '@/stores';
import type { ComposerAttachment, ComposerSubmitPayload } from '@/types';

import {
  buildAmbientPreviewStyle,
  buildAudioMetaFromAttachment,
  formatRelativeTime,
  getShaderDisplayName,
} from '../../utils/format-helpers';

/**
 * 起始页下半区资源标签类型
 */
type LibraryTabId = 'inspirations' | 'projects' | 'templates';

const musicVisualStore = useMusicVisualStore();
const { projectList, templateList, isLoading, isLoaded, errorMessage } = storeToRefs(musicVisualStore);
const { createAndOpenProject, openProject, deleteProject, deleteTemplate, stagePendingAudioFile } = musicVisualStore;

const modelStore = useModelStore();
const { activeModel } = storeToRefs(modelStore);

const composerRef = useTemplateRef<InstanceType<typeof PromptComposer>>('composerRef');
const audioInputRef = useTemplateRef<HTMLInputElement>('audioInputRef');

const inspirations = MUSIC_VISUAL_INSPIRATIONS;
const audioAcceptRules = [...MUSIC_AUDIO_ACCEPT_RULES];
const audioInputAccept = MUSIC_AUDIO_ACCEPT_RULES.join(',');

const draftPrompt = ref('');
const draftAspectRatio = ref<AspectRatio>('16:9');
const isDraft8DEnabled = ref(true);
const selectedInspiration = ref<MusicVisualInspiration | null>(null);
const draftAttachments = ref<ComposerAttachment[]>([]);
const activeTab = ref<LibraryTabId>('inspirations');
const hasInitializedTab = ref(false);
const pendingDeleteProjectId = ref<string | null>(null);
const pendingDeleteTemplateId = ref<string | null>(null);
const inspirationThumbs = shallowRef<Record<string, string>>({});

const activeTabDescription = computed(() => {
  if (activeTab.value === 'inspirations') {
    return '点击任意真实 WebGL2 画面，直接以此风格开始创作';
  }
  if (activeTab.value === 'projects') {
    return '全部保存在本地 SQLite，编辑过程自动保存';
  }
  return '复用你沉淀的个人视觉风格，换歌即可快速出片';
});

/**
 * 为尚未持久化封面截图的项目实时生成真实 WebGL2 缩略图
 */
const resolveProjectThumb = (project: MusicVisualProject): string => {
  return project.coverDataUrl || renderSceneThumbnail(project.scene);
};

/**
 * 为尚未持久化封面截图的个人模板实时生成真实 WebGL2 缩略图
 */
const resolveTemplateThumb = (template: MusicVisualTemplate): string => {
  return template.coverDataUrl || renderSceneThumbnail(template.scene);
};

/**
 * 根据用户输入文本中的意象关键词自动挑选最贴合的首发 WebGL2 场景
 */
const matchInspirationByPrompt = (prompt: string): MusicVisualInspiration => {
  if (/声浪|拓扑|雷达|山脊|波形|示波|线框|赛博|科幻|terrain|waveform|lidar|radar/i.test(prompt)) {
    return inspirations.find((item) => item.id === 'sonic-terrain') ?? inspirations[0];
  }
  if (/频谱|声谱|均衡器|柱阵|矩阵|科技|全息|电子|激光|EDM|spectrum|equalizer/i.test(prompt)) {
    return inspirations.find((item) => item.id === 'spectrum-matrix') ?? inspirations[0];
  }
  if (/雨|玻璃|霓虹|黑胶|赛博|城市/.test(prompt)) {
    return inspirations.find((item) => item.id === 'rain-glass') ?? inspirations[0];
  }
  if (/日蚀|黑洞|星环|暖金|太阳|日冕/.test(prompt)) {
    return inspirations.find((item) => item.id === 'vinyl-orbit') ?? inspirations[0];
  }
  if (/极光|丝绸|流体|弥散|棱镜|光轨/.test(prompt)) {
    return inspirations.find((item) => item.id === 'prism-aurora') ?? inspirations[0];
  }
  return inspirations[0];
};

/**
 * 离屏渲染全部首发 WebGL2 电影级场景缩略图（仅挂载执行一次，零空转 GPU 开销）
 */
const hydrateInspirationThumbnails = (): void => {
  const nextMap: Record<string, string> = {};
  for (const item of inspirations) {
    nextMap[item.id] = renderSceneThumbnail(item.scene);
  }
  inspirationThumbs.value = nextMap;
};

/**
 * 触发隐藏音频文件选择器
 */
const handleTriggerAudioPick = (): void => {
  audioInputRef.value?.click();
};

/**
 * 将本地选择的文件转交给通用输入框的附件队列统一校验与展示
 */
const handleAudioFileChange = (event: Event): void => {
  const input = event.target as HTMLInputElement | null;
  if (!input?.files || input.files.length === 0) {
    return;
  }
  const added = composerRef.value?.addFiles(input.files) ?? [];
  if (added.length > 0) {
    draftAttachments.value = [...draftAttachments.value, ...added].slice(0, 1);
  }
  input.value = '';
};

/**
 * 同步通用输入框内的拖拽附件列表快照
 */
const handleFilesChange = (attachments: ComposerAttachment[]): void => {
  draftAttachments.value = attachments;
};

/**
 * 在横屏 16:9 与竖屏 9:16 之间快速切换初始画幅
 */
const handleToggleAspectRatio = (): void => {
  draftAspectRatio.value = draftAspectRatio.value === '16:9' ? '9:16' : '16:9';
};

/**
 * 点击输入框下方的快速灵感词，填充提示词并记录对应预设
 */
const handleApplyHint = (inspiration: MusicVisualInspiration): void => {
  selectedInspiration.value = inspiration;
  draftPrompt.value = inspiration.prompt;
  draftAspectRatio.value = inspiration.scene.aspectRatio;
  composerRef.value?.focus();
};

/**
 * 提交创作指令与可选音频附件，立即在 SQLite 创建项目并带着真实 WebGL2 封面进入制作页
 */
const handleComposerSubmit = async (payload: ComposerSubmitPayload): Promise<void> => {
  const matched = selectedInspiration.value ?? matchInspirationByPrompt(payload.prompt);
  const baseScene: MusicVisualScene = {
    ...DEFAULT_MUSIC_VISUAL_SCENE,
    ...matched.scene,
    palette: { ...matched.scene.palette },
    aspectRatio: draftAspectRatio.value,
    moodPrompt: payload.prompt || matched.scene.moodPrompt,
  };
  const firstAudio = payload.attachments[0];
  const audioMeta = firstAudio ? buildAudioMetaFromAttachment(firstAudio, isDraft8DEnabled.value) : null;
  stagePendingAudioFile(firstAudio?.file ?? null);

  await createAndOpenProject({
    prompt: payload.prompt,
    scene: baseScene,
    audio: audioMeta,
    coverDataUrl: renderSceneThumbnail(baseScene, 480, 300),
    lastModelId: payload.modelId ?? activeModel.value?.id ?? null,
  });

  selectedInspiration.value = null;
  draftAttachments.value = [];
};

/**
 * 从首发场景灵感直接新建并进入制作页，若当前已附加音频则一并带入
 */
const handleStartFromInspiration = async (inspiration: MusicVisualInspiration): Promise<void> => {
  const firstAudio = draftAttachments.value[0];
  const audioMeta = firstAudio ? buildAudioMetaFromAttachment(firstAudio, isDraft8DEnabled.value) : null;
  stagePendingAudioFile(firstAudio?.file ?? null);
  const scene: MusicVisualScene = {
    ...inspiration.scene,
    palette: { ...inspiration.scene.palette },
  };

  await createAndOpenProject({
    name: audioMeta?.trackTitle || inspiration.title,
    prompt: inspiration.prompt,
    scene,
    audio: audioMeta,
    coverDataUrl: renderSceneThumbnail(scene, 480, 300),
    lastModelId: activeModel.value?.id ?? null,
  });
};

/**
 * 从个人保存的专属模板新建并进入制作页
 */
const handleStartFromTemplate = async (template: MusicVisualTemplate): Promise<void> => {
  const firstAudio = draftAttachments.value[0];
  const audioMeta = firstAudio ? buildAudioMetaFromAttachment(firstAudio, template.enable8D) : null;
  stagePendingAudioFile(firstAudio?.file ?? null);
  const scene: MusicVisualScene = {
    ...template.scene,
    palette: { ...template.scene.palette },
  };

  await createAndOpenProject({
    name: audioMeta?.trackTitle || `${template.name} · 新作品`,
    prompt: template.scene.moodPrompt,
    scene,
    audio: audioMeta,
    coverDataUrl: template.coverDataUrl || renderSceneThumbnail(scene, 480, 300),
    lastModelId: activeModel.value?.id ?? null,
  });
};

/**
 * 打开已有本地项目进入制作页
 */
const handleOpenProject = async (id: string): Promise<void> => {
  pendingDeleteProjectId.value = null;
  await openProject(id);
};

/**
 * 二次确认后删除本地项目
 */
const handleConfirmDeleteProject = async (id: string): Promise<void> => {
  await deleteProject(id);
  pendingDeleteProjectId.value = null;
};

/**
 * 二次确认后删除个人模板
 */
const handleConfirmDeleteTemplate = async (id: string): Promise<void> => {
  await deleteTemplate(id);
  pendingDeleteTemplateId.value = null;
};

watch(
  [isLoaded, () => projectList.value.length],
  ([loaded, count]) => {
    if (!loaded || hasInitializedTab.value) {
      return;
    }
    hasInitializedTab.value = true;
    activeTab.value = count > 0 ? 'projects' : 'inspirations';
  },
  { immediate: true }
);

onMounted(() => {
  hydrateInspirationThumbnails();
});
</script>

<style lang="scss" src="./index.scss" scoped></style>
