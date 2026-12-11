import { DEFAULT_MUSIC_VISUAL_SCENE } from '@prism-reel/shared';
import type {
  CreateMusicProjectInput,
  MusicVisualProject,
  MusicVisualScene,
  MusicVisualTemplate,
  SaveMusicTemplateInput,
  UpdateMusicProjectInput,
} from '@prism-reel/shared';

import type { MusicProjectSaveStatus, PendingDirectorPrompt } from '@/types';
import { toIpcPayload } from '@/utils';

/**
 * 提取面向用户的简明异常文案，剥离 Electron IPC 远程调用前缀
 */
const formatWorkspaceError = (error: unknown, fallback: string): string => {
  if (error instanceof Error && error.message) {
    const cleaned = error.message.replace(/^Error invoking remote method '[^']+':\s*(Error:\s*)?/i, '').trim();
    return cleaned || fallback;
  }
  return fallback;
};

/**
 * 深拷贝场景配置，防止响应式引用在列表、模板与编辑态之间串写
 */
const cloneScene = (scene?: Partial<MusicVisualScene>): MusicVisualScene => ({
  ...DEFAULT_MUSIC_VISUAL_SCENE,
  ...scene,
  palette: {
    ...DEFAULT_MUSIC_VISUAL_SCENE.palette,
    ...scene?.palette,
  },
  ...(scene?.backgroundImage
    ? {
        backgroundImage: {
          ...scene.backgroundImage,
          ...(scene.backgroundImage.attribution ? { attribution: { ...scene.backgroundImage.attribution } } : {}),
        },
      }
    : {}),
});

/**
 * 音乐视效低频状态 Store
 *
 * 仅管理项目列表、模板列表、当前打开项目与持久化状态。
 * 60fps 渲染时钟与频谱数据严禁进入此 Store，统一留在纯 TS `engine/` 内部驱动。
 */
export const useMusicVisualStore = defineStore('music-visual', () => {
  const projectList = shallowRef<MusicVisualProject[]>([]);
  const templateList = shallowRef<MusicVisualTemplate[]>([]);
  const activeProject = shallowRef<MusicVisualProject | null>(null);
  const pendingAudioFile = shallowRef<File | null>(null);
  const pendingDirectorPrompt = shallowRef<PendingDirectorPrompt | null>(null);
  const isLoading = ref(false);
  const isLoaded = ref(false);
  const saveStatus = ref<MusicProjectSaveStatus>('idle');
  const errorMessage = ref('');

  let previewSeq = 0;

  const isInStudio = computed<boolean>(() => activeProject.value !== null);

  /**
   * 同步更新项目列表中的指定项并按最近更新时间重排
   */
  const upsertProjectInList = (project: MusicVisualProject): void => {
    const others = projectList.value.filter((item) => item.id !== project.id);
    projectList.value = [project, ...others].sort((left, right) => right.updatedAt - left.updatedAt);
  };

  /**
   * 同步更新模板列表中的指定项并按最近更新时间重排
   */
  const upsertTemplateInList = (template: MusicVisualTemplate): void => {
    const others = templateList.value.filter((item) => item.id !== template.id);
    templateList.value = [template, ...others].sort((left, right) => right.updatedAt - left.updatedAt);
  };

  /**
   * 拉取本地 SQLite 保存的全部音乐视效项目与个人模板
   *
   * @param force 是否忽略已加载标记强制刷新
   */
  const loadWorkspace = async (force = false): Promise<void> => {
    if (isLoaded.value && !force) {
      return;
    }
    if (isLoading.value) {
      return;
    }

    const api = window.electronAPI?.musicVisual;
    if (!api) {
      isLoaded.value = true;
      return;
    }

    isLoading.value = true;
    errorMessage.value = '';
    try {
      const [projects, templates] = await Promise.all([api.listProjects(), api.listTemplates()]);
      projectList.value = projects;
      templateList.value = templates;
      isLoaded.value = true;
    } catch (error) {
      errorMessage.value = formatWorkspaceError(error, '读取音乐视效项目失败，请重试');
      throw error;
    } finally {
      isLoading.value = false;
    }
  };

  /**
   * 新建音乐视效项目并直接进入第 2 级沉浸式制作页
   *
   * @param input 初始名称、自然语言氛围、音频元信息或场景配置
   */
  const createAndOpenProject = async (input: CreateMusicProjectInput = {}): Promise<MusicVisualProject> => {
    errorMessage.value = '';
    saveStatus.value = 'saving';
    try {
      const api = window.electronAPI?.musicVisual;
      let created: MusicVisualProject;

      if (api) {
        created = await api.createProject(toIpcPayload(input));
      } else {
        previewSeq += 1;
        const now = Date.now();
        const scene = cloneScene(input.scene);
        if (input.prompt && !scene.moodPrompt) {
          scene.moodPrompt = input.prompt.trim();
        }
        const fallbackName =
          input.name?.trim() ||
          input.audio?.trackTitle?.trim() ||
          input.prompt?.trim().slice(0, 24) ||
          '未命名音乐视效';

        created = {
          id: `preview-project-${now}-${previewSeq}`,
          name: fallbackName,
          scene,
          audio: input.audio ?? null,
          lyrics: input.lyrics ? [...input.lyrics] : [],
          coverDataUrl: input.coverDataUrl ?? '',
          lastModelId: input.lastModelId ?? null,
          createdAt: now,
          updatedAt: now,
        };
      }

      upsertProjectInList(created);
      activeProject.value = created;
      saveStatus.value = 'saved';
      return created;
    } catch (error) {
      saveStatus.value = 'error';
      errorMessage.value = formatWorkspaceError(error, '创建项目失败，请重试');
      throw error;
    }
  };

  /**
   * 按项目 ID 打开已有项目并进入沉浸式制作页
   *
   * @param id 目标项目 ID
   */
  const openProject = async (id: string): Promise<MusicVisualProject | null> => {
    errorMessage.value = '';
    const api = window.electronAPI?.musicVisual;

    try {
      const loaded = api ? await api.getProject(id) : (projectList.value.find((item) => item.id === id) ?? null);
      if (!loaded) {
        errorMessage.value = '未找到该项目，可能已被删除';
        return null;
      }

      upsertProjectInList(loaded);
      pendingDirectorPrompt.value = null;
      activeProject.value = loaded;
      saveStatus.value = 'saved';
      return loaded;
    } catch (error) {
      errorMessage.value = formatWorkspaceError(error, '打开项目失败，请重试');
      throw error;
    }
  };

  /**
   * 增量持久化当前打开项目的变更（标题、场景参数、音频、歌词等）
   *
   * @param patch 需要更新的局部字段
   * @param expectedProjectId 可选归属项目 ID；若传入且与当前打开项目不一致则静默丢弃，杜绝异步竞态跨项目误写
   */
  const updateActiveProject = async (
    patch: Omit<UpdateMusicProjectInput, 'id'>,
    expectedProjectId?: string
  ): Promise<MusicVisualProject | null> => {
    const current = activeProject.value;
    if (!current) {
      return null;
    }
    if (expectedProjectId && current.id !== expectedProjectId) {
      return null;
    }

    const targetId = current.id;
    errorMessage.value = '';
    saveStatus.value = 'saving';
    try {
      const api = window.electronAPI?.musicVisual;
      let updated: MusicVisualProject;

      if (api) {
        updated = await api.updateProject(toIpcPayload({ id: targetId, ...patch }));
      } else {
        updated = {
          ...current,
          name: patch.name !== undefined ? patch.name.trim() || current.name : current.name,
          scene: patch.scene !== undefined ? cloneScene(patch.scene) : current.scene,
          audio: patch.audio !== undefined ? patch.audio : current.audio,
          lyrics: patch.lyrics !== undefined ? [...patch.lyrics] : current.lyrics,
          coverDataUrl: patch.coverDataUrl !== undefined ? patch.coverDataUrl : current.coverDataUrl,
          lastModelId: patch.lastModelId !== undefined ? patch.lastModelId : current.lastModelId,
          updatedAt: Date.now(),
        };
      }

      // 仅当用户仍停留在同一项目时刷新编辑态引用，避免切回大厅或切换项目后被过期响应覆盖。
      if (activeProject.value?.id === updated.id) {
        activeProject.value = updated;
        saveStatus.value = 'saved';
      }
      upsertProjectInList(updated);
      return updated;
    } catch (error) {
      if (activeProject.value?.id === targetId) {
        saveStatus.value = 'error';
        errorMessage.value = formatWorkspaceError(error, '保存项目失败，请重试');
      }
      throw error;
    }
  };

  /**
   * 删除指定音乐视效项目，若恰为当前打开项目则自动退回起始页
   *
   * @param id 待删除的项目 ID
   */
  const deleteProject = async (id: string): Promise<void> => {
    errorMessage.value = '';
    try {
      const api = window.electronAPI?.musicVisual;
      if (api) {
        await api.deleteProject(id);
      }

      projectList.value = projectList.value.filter((item) => item.id !== id);
      if (activeProject.value?.id === id) {
        activeProject.value = null;
        saveStatus.value = 'idle';
      }
    } catch (error) {
      errorMessage.value = formatWorkspaceError(error, '删除项目失败，请重试');
      throw error;
    }
  };

  /**
   * 将指定场景配置保存为个人可复用模板
   *
   * @param input 模板名称、说明、场景与默认 8D 设置
   */
  const saveTemplate = async (input: SaveMusicTemplateInput): Promise<MusicVisualTemplate> => {
    errorMessage.value = '';
    try {
      const api = window.electronAPI?.musicVisual;
      let saved: MusicVisualTemplate;

      if (api) {
        saved = await api.saveTemplate(toIpcPayload(input));
      } else {
        previewSeq += 1;
        const now = Date.now();
        saved = {
          id: input.id ?? `preview-template-${now}-${previewSeq}`,
          name: input.name.trim(),
          description: input.description?.trim() ?? '',
          scene: cloneScene(input.scene),
          enable8D: input.enable8D === true,
          coverDataUrl: input.coverDataUrl ?? '',
          createdAt: now,
          updatedAt: now,
        };
      }

      upsertTemplateInList(saved);
      return saved;
    } catch (error) {
      errorMessage.value = formatWorkspaceError(error, '保存个人模板失败，请重试');
      throw error;
    }
  };

  /**
   * 删除指定 ID 的个人专属模板
   *
   * @param id 待删除的模板 ID
   */
  const deleteTemplate = async (id: string): Promise<void> => {
    errorMessage.value = '';
    try {
      const api = window.electronAPI?.musicVisual;
      if (api) {
        await api.deleteTemplate(id);
      }
      templateList.value = templateList.value.filter((item) => item.id !== id);
    } catch (error) {
      errorMessage.value = formatWorkspaceError(error, '删除模板失败，请重试');
      throw error;
    }
  };

  /**
   * 暂存从起始页刚选择的本地音频 File 对象，供制作页零额外磁盘读取直接解码分析
   *
   * @param file 用户刚附加的浏览器 File 对象
   */
  const stagePendingAudioFile = (file: File | null): void => {
    pendingAudioFile.value = file;
  };

  /**
   * 一次性取出并清空起始页暂存的本地音频 File 对象
   */
  const consumePendingAudioFile = (): File | null => {
    const file = pendingAudioFile.value;
    pendingAudioFile.value = null;
    return file;
  };

  /**
   * 暂存从起始页提交的自然语言提示词与模型选择，供制作页初始化完成后自动触发首轮 AI 导演生成
   *
   * @param payload 待执行的提示词与可选模型 ID；为空或空白提示词时清空暂存
   */
  const stagePendingDirectorPrompt = (payload: PendingDirectorPrompt | null): void => {
    const trimmed = payload?.prompt.trim() ?? '';
    const attachments = payload?.attachments ? [...payload.attachments] : [];
    pendingDirectorPrompt.value =
      trimmed || attachments.length > 0
        ? {
            prompt: trimmed,
            modelId: payload?.modelId ?? null,
            ...(attachments.length > 0 ? { attachments } : {}),
          }
        : null;
  };

  /**
   * 一次性取出并清空起始页暂存的自然语言导演任务
   */
  const consumePendingDirectorPrompt = (): PendingDirectorPrompt | null => {
    const staged = pendingDirectorPrompt.value;
    pendingDirectorPrompt.value = null;
    return staged;
  };

  /**
   * 退出沉浸式制作页并返回音乐视效起始页
   */
  const exitStudio = (): void => {
    activeProject.value = null;
    pendingAudioFile.value = null;
    pendingDirectorPrompt.value = null;
    saveStatus.value = 'idle';
    errorMessage.value = '';
  };

  return {
    projectList,
    templateList,
    activeProject,
    isInStudio,
    isLoading,
    isLoaded,
    saveStatus,
    errorMessage,
    loadWorkspace,
    createAndOpenProject,
    openProject,
    updateActiveProject,
    upsertProjectInList,
    deleteProject,
    saveTemplate,
    deleteTemplate,
    stagePendingAudioFile,
    consumePendingAudioFile,
    stagePendingDirectorPrompt,
    consumePendingDirectorPrompt,
    exitStudio,
  };
});
