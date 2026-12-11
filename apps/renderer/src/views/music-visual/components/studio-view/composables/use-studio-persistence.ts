import type { AppendMusicDirectorMessageInput } from '@prism-reel/shared';
import { toIpcPayload } from '@/utils';
import { useMusicVisualStore } from '@/stores';
import type { StudioPendingSave, StudioProjectPatch } from '@/types';

/**
 * 短时间内合并连续输入，避免每次滑块和文本变化都触发 IPC。
 */
const AUTO_SAVE_DEBOUNCE_MS = 320;

/**
 * 为制作页提供同项目的防抖保存与立即提交。待保存草稿记录归属，切换项目后不会带入新的草稿。
 *
 * @returns 持久化操作与顶栏保存状态文案。
 */
export const useStudioPersistence = () => {
  const store = useMusicVisualStore();
  const { activeProject, saveStatus, errorMessage } = storeToRefs(store);
  const { updateActiveProject } = store;
  let pendingSave: StudioPendingSave | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const saveStatusLabel = computed(() => {
    if (saveStatus.value === 'saving') return '保存中…';
    if (saveStatus.value === 'error') return errorMessage.value || '保存失败';
    return '已自动保存';
  });

  /**
   * 清空定时器并取出当前草稿，调用方负责按项目编号提交。
   */
  const takePendingSave = (): StudioPendingSave | null => {
    clearTimeout(timer);
    timer = undefined;
    const save = pendingSave;
    pendingSave = null;
    return save;
  };

  /**
   * 将指定项目的补丁交给 Store。保存错误由 Store 写入顶栏反馈，并返回本次写入是否成功落盘。
   *
   * @param projectId 补丁产生时打开的项目编号。
   * @param patch 要保存的项目字段。
   */
  const savePatch = async (projectId: string, patch: StudioProjectPatch): Promise<boolean> => {
    try {
      const saved = await updateActiveProject(patch, projectId);
      return saved !== null;
    } catch {
      // 保存失败已由 Store 同步至顶栏。
      return false;
    }
  };

  /**
   * 提交仍属于当前项目的防抖草稿，用于定时落盘或返回项目列表前的同步。
   */
  const flushPendingSave = async (): Promise<boolean> => {
    const save = takePendingSave();
    if (!save) return true;
    return savePatch(save.projectId, save.patch);
  };

  /**
   * 合并当前项目的短时间编辑。旧项目的草稿不会参与合并。
   *
   * @param patch 当前编辑产生的字段。
   */
  const scheduleDebouncedSave = (patch: StudioProjectPatch): void => {
    const projectId = activeProject.value?.id;
    if (!projectId) return;

    const pending = takePendingSave();
    pendingSave = { projectId, patch: { ...(pending?.projectId === projectId ? pending.patch : {}), ...patch } };
    timer = setTimeout(() => void flushPendingSave(), AUTO_SAVE_DEBOUNCE_MS);
  };

  /**
   * 合并同一项目的防抖草稿后立即保存。过期的异步调用不影响当前草稿，并返回是否成功持久化。
   *
   * @param patch 优先写入的最新字段。
   * @param expectedProjectId 异步操作开始时的项目编号。
   */
  const commitProjectPatchNow = async (patch: StudioProjectPatch, expectedProjectId?: string): Promise<boolean> => {
    const projectId = activeProject.value?.id;
    if (!projectId || (expectedProjectId && expectedProjectId !== projectId)) return false;

    const pending = takePendingSave();
    return savePatch(projectId, { ...(pending?.projectId === projectId ? pending.patch : {}), ...patch });
  };

  /**
   * 合并尚未落盘的手动编辑并一次写入作品和导演版本。事务失败时将手动草稿放回保存队列。
   */
  const commitDirectorTurn = async (message: AppendMusicDirectorMessageInput, patch: StudioProjectPatch) => {
    const projectId = message.projectId;
    if (activeProject.value?.id !== projectId) throw new Error('项目已切换');
    const pending = takePendingSave();
    const draft = pending?.projectId === projectId ? pending.patch : undefined;
    try {
      const api = window.electronAPI?.musicVisual;
      if (!api) throw new Error('请在桌面端保存导演版本。');
      const saved = await api.commitDirectorTurn(
        toIpcPayload({
          message,
          patch: { ...draft, ...patch },
        })
      );
      if (activeProject.value?.id === projectId) activeProject.value = saved.project;
      store.upsertProjectInList(saved.project);
      return saved.message;
    } catch (error) {
      if (draft && activeProject.value?.id === projectId) {
        const newer = takePendingSave();
        scheduleDebouncedSave({ ...draft, ...newer?.patch });
      }
      throw error;
    }
  };

  onScopeDispose(takePendingSave);

  return { saveStatusLabel, flushPendingSave, scheduleDebouncedSave, commitProjectPatchNow, commitDirectorTurn };
};
