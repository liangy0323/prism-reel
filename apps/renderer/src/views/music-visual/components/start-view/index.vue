<template>
  <div class="music-start">
    <base-scrollbar>
      <div class="music-start__container">
        <section class="music-start__hero">
          <div class="music-start__header">
            <h1 class="music-start__heading">为音乐赋予动态画面</h1>
            <p class="music-start__subheading">拖入本地音乐或描述画面氛围，WebGL2 实时渲染电影级音乐视觉</p>
          </div>

          <prompt-composer
            ref="composerRef"
            v-model="draftPrompt"
            class="music-start__composer"
            :min-rows="4"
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
            </template>
          </prompt-composer>

          <input ref="audioInputRef" type="file" :accept="audioInputAccept" hidden @change="handleAudioFileChange" />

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
            <article v-for="item in inspirations" :key="item.id" class="music-start__tile music-start__tile--gallery">
              <button type="button" class="music-start__gallery-card" @click="handleStartFromInspiration(item)">
                <div
                  class="music-start__preview music-start__preview--cinema"
                  :style="inspirationThumbs[item.id] ? undefined : buildAmbientPreviewStyle(item.scene.palette)"
                >
                  <img
                    v-if="inspirationThumbs[item.id]"
                    :src="inspirationThumbs[item.id]"
                    :alt="item.title"
                    class="music-start__preview-img"
                  />

                  <span class="music-start__genre">
                    <span
                      class="music-start__genre-dot"
                      :style="{ backgroundColor: item.scene.palette.accent }"
                      aria-hidden="true"
                    />
                    <span>{{ item.tag }}</span>
                  </span>

                  <div class="music-start__overlay">
                    <div class="music-start__overlay-meta">
                      <h3 class="music-start__overlay-title">{{ item.title }}</h3>
                      <p class="music-start__overlay-desc">{{ item.subtitle }}</p>
                    </div>
                    <span class="music-start__overlay-cta" aria-hidden="true">以此创作 →</span>
                  </div>
                </div>
              </button>
            </article>
          </div>

          <div v-else-if="activeTab === 'projects'">
            <div v-if="isLoading" class="music-start__state">
              <circle-loading :size="20" />
              <span>正在读取本地项目…</span>
            </div>

            <base-empty
              v-else-if="projectList.length === 0"
              variant="music"
              title="还没有本地音乐视效项目"
              description="在上方输入画面氛围、拖入一首音乐，或直接点选一套真实 WebGL2 场景灵感即可立刻开始创作。"
            />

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
            <base-empty
              v-if="templateList.length === 0"
              variant="template"
              title="还没有个人专属模板"
              description="进入任意制作页调出满意的视觉风格后，点击顶部「存为模板」，后续日更换歌一键复用。"
            />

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
import { computed, onBeforeUnmount, ref, shallowRef, useTemplateRef, watch } from 'vue';
import { storeToRefs } from 'pinia';
import { DEFAULT_MUSIC_VISUAL_SCENE, MUSIC_AUDIO_ACCEPT_RULES, MUSIC_VISUAL_INSPIRATIONS } from '@prism-reel/shared';
import type {
  AspectRatio,
  MusicVisualInspiration,
  MusicVisualProject,
  MusicVisualScene,
  MusicVisualTemplate,
} from '@prism-reel/shared';

import BaseEmpty from '@/components/base/base-empty/index.vue';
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
import { getStaticInspirationThumb, INSPIRATION_THUMB_MAP } from '../../utils/inspiration-thumbs';

/**
 * 起始页下半区资源标签类型
 */
type LibraryTabId = 'inspirations' | 'projects' | 'templates';

const musicVisualStore = useMusicVisualStore();
const { projectList, templateList, isLoading, errorMessage } = storeToRefs(musicVisualStore);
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
const draftAttachments = ref<ComposerAttachment[]>([]);
const activeTab = ref<LibraryTabId>('inspirations');
const pendingDeleteProjectId = ref<string | null>(null);
const pendingDeleteTemplateId = ref<string | null>(null);
const inspirationThumbs = INSPIRATION_THUMB_MAP;
const asyncThumbMap = shallowRef<Record<string, string>>({});
let thumbHydrationRaf = 0;
let thumbHydrationSeq = 0;

const activeTabDescription = computed(() => {
  if (activeTab.value === 'inspirations') {
    return '8 大流派真实 WebGL2 实时画面，点击任意卡片即刻以此风格创作';
  }
  if (activeTab.value === 'projects') {
    return '全部保存在本地 SQLite，编辑过程自动保存';
  }
  return '复用你沉淀的个人视觉风格，换歌即可快速出片';
});

/**
 * 取消挂起中的分帧离屏缩略图补齐任务
 */
const cancelPendingThumbHydration = (): void => {
  thumbHydrationSeq += 1;
  if (thumbHydrationRaf !== 0) {
    cancelAnimationFrame(thumbHydrationRaf);
    thumbHydrationRaf = 0;
  }
};

/**
 * 按帧异步补齐缺省封面的自定义或旧版着色器缩略图，严禁在模板渲染或首屏挂载期间同步阻塞主线程
 */
const scheduleMissingThumbs = (items: ReadonlyArray<{ id: string; scene: MusicVisualScene }>): void => {
  cancelPendingThumbHydration();
  const pending = items.filter((item) => !asyncThumbMap.value[item.id]);
  if (pending.length === 0) {
    return;
  }

  const seq = thumbHydrationSeq;
  let index = 0;

  const step = (): void => {
    if (seq !== thumbHydrationSeq || index >= pending.length) {
      thumbHydrationRaf = 0;
      return;
    }
    const target = pending[index]!;
    index += 1;
    const dataUrl = renderSceneThumbnail(target.scene, 480, 270);
    if (dataUrl && seq === thumbHydrationSeq) {
      asyncThumbMap.value = {
        ...asyncThumbMap.value,
        [target.id]: dataUrl,
      };
    }
    if (index < pending.length && seq === thumbHydrationSeq) {
      thumbHydrationRaf = requestAnimationFrame(step);
    } else {
      thumbHydrationRaf = 0;
    }
  };

  thumbHydrationRaf = requestAnimationFrame(step);
};

/**
 * 解析项目卡片缩略图：优先已持久化封面，其次复用预烘焙流派实景图与异步补齐缓存，零同步 WebGL 阻塞
 */
const resolveProjectThumb = (project: MusicVisualProject): string => {
  return project.coverDataUrl || asyncThumbMap.value[project.id] || getStaticInspirationThumb(project.scene.shaderId);
};

/**
 * 解析个人模板卡片缩略图：优先已持久化封面，其次复用预烘焙流派实景图与异步补齐缓存，零同步 WebGL 阻塞
 */
const resolveTemplateThumb = (template: MusicVisualTemplate): string => {
  return (
    template.coverDataUrl || asyncThumbMap.value[template.id] || getStaticInspirationThumb(template.scene.shaderId)
  );
};

watch(
  [activeTab, projectList, templateList],
  ([tab, projects, templates]) => {
    if (tab === 'projects') {
      const missing = projects.filter(
        (item) => !item.coverDataUrl && !getStaticInspirationThumb(item.scene.shaderId) && !asyncThumbMap.value[item.id]
      );
      scheduleMissingThumbs(missing);
      return;
    }
    if (tab === 'templates') {
      const missing = templates.filter(
        (item) => !item.coverDataUrl && !getStaticInspirationThumb(item.scene.shaderId) && !asyncThumbMap.value[item.id]
      );
      scheduleMissingThumbs(missing);
      return;
    }
    cancelPendingThumbHydration();
  },
  { immediate: true }
);

/**
 * 根据用户输入文本中的音乐流派与意象关键词自动挑选最贴合的 8 大流派 WebGL2 场景
 */
const matchInspirationByPrompt = (prompt: string): MusicVisualInspiration => {
  if (/电音|激光|光柱|舞台|打击|电子|EDM|techno|house|club/i.test(prompt)) {
    return inspirations.find((item) => item.id === 'neon-stage') ?? inspirations[0]!;
  }
  if (/R&B|rnb|soul|微醺|勃艮第|酒红|丝绒|散景|slowed|深夜/i.test(prompt)) {
    return inspirations.find((item) => item.id === 'velvet-bokeh') ?? inspirations[0]!;
  }
  if (/嘻哈|说唱|熔金|黑曜|火山|岩浆|火星|808|hip-?hop|trap|rap|燃/i.test(prompt)) {
    return inspirations.find((item) => item.id === 'molten-obsidian') ?? inspirations[0]!;
  }
  if (/民谣|吉他|日落|黄昏|丁达尔|云海|治愈|温暖|folk|acoustic/i.test(prompt)) {
    return inspirations.find((item) => item.id === 'golden-dusk') ?? inspirations[0]!;
  }
  if (/摇滚|后摇|史诗|黑洞|星环|深空|宇宙|引力|rock|interstellar|ost/i.test(prompt)) {
    return inspirations.find((item) => item.id === 'cosmic-nebula') ?? inspirations[0]!;
  }
  if (/国风|水墨|山水|古筝|钢琴|古典|轻音乐|月|江南|青绿|墨/i.test(prompt)) {
    return inspirations.find((item) => item.id === 'ink-landscape') ?? inspirations[0]!;
  }
  if (/港风|复古|雨街|霓虹|爵士|胶片|王家卫|lo-?fi|jazz|city-?pop|retro/i.test(prompt)) {
    return inspirations.find((item) => item.id === 'neon-rain-street') ?? inspirations[0]!;
  }
  return inspirations[0]!;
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
 * 提交创作指令与可选音频附件，立即在 SQLite 创建项目并带着真实 WebGL2 封面进入制作页
 */
const handleComposerSubmit = async (payload: ComposerSubmitPayload): Promise<void> => {
  const matched = matchInspirationByPrompt(payload.prompt);
  const baseScene: MusicVisualScene = {
    ...DEFAULT_MUSIC_VISUAL_SCENE,
    ...matched.scene,
    palette: { ...matched.scene.palette },
    aspectRatio: draftAspectRatio.value,
    moodPrompt: payload.prompt || matched.scene.moodPrompt,
  };
  const firstAudio = payload.attachments[0];
  const audioMeta = firstAudio ? buildAudioMetaFromAttachment(firstAudio, false) : null;
  stagePendingAudioFile(firstAudio?.file ?? null);

  await createAndOpenProject({
    prompt: payload.prompt,
    scene: baseScene,
    audio: audioMeta,
    coverDataUrl: getStaticInspirationThumb(baseScene.shaderId) ? '' : renderSceneThumbnail(baseScene, 480, 270),
    lastModelId: payload.modelId ?? activeModel.value?.id ?? null,
  });

  draftAttachments.value = [];
};

/**
 * 从首发场景灵感直接新建并进入制作页，若当前已附加音频则一并带入
 */
const handleStartFromInspiration = async (inspiration: MusicVisualInspiration): Promise<void> => {
  const firstAudio = draftAttachments.value[0];
  const audioMeta = firstAudio ? buildAudioMetaFromAttachment(firstAudio, false) : null;
  stagePendingAudioFile(firstAudio?.file ?? null);
  const scene: MusicVisualScene = {
    ...inspiration.scene,
    palette: { ...inspiration.scene.palette },
    aspectRatio: draftAspectRatio.value,
  };

  await createAndOpenProject({
    name: audioMeta?.trackTitle || inspiration.title,
    prompt: inspiration.prompt,
    scene,
    audio: audioMeta,
    coverDataUrl: '',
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
    coverDataUrl:
      template.coverDataUrl || (getStaticInspirationThumb(scene.shaderId) ? '' : renderSceneThumbnail(scene, 480, 270)),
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

onBeforeUnmount(() => {
  cancelPendingThumbHydration();
});
</script>

<style lang="scss" src="./index.scss" scoped></style>
