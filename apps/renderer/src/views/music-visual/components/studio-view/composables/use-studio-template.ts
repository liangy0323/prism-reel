import type { ComputedRef, Ref } from 'vue';
import type { MusicVisualScene } from '@prism-reel/shared';

import { toast } from '@/composables/use-toast';
import { renderSceneThumbnail } from '@/engine';
import { useMusicVisualStore } from '@/stores';

/**
 * 管理个人模板弹窗与场景快照的保存，失败时保留草稿以便重试。
 *
 * @param liveScene 正在编辑的场景草稿。
 * @param liveEnable8D 当前场景预览使用的环绕声设置。
 * @param cloneSceneDraft 将当前草稿转换为可独立保存的快照。
 * @returns 模板弹窗的状态及保存入口。
 */
export const useStudioTemplate = (
  liveScene: Ref<MusicVisualScene>,
  liveEnable8D: ComputedRef<boolean>,
  cloneSceneDraft: (scene: MusicVisualScene) => MusicVisualScene
) => {
  const store = useMusicVisualStore();
  const { activeProject } = storeToRefs(store);
  const { saveTemplate } = store;
  const isTemplateDialogOpen = ref(false);
  const isSavingTemplate = ref(false);
  const templateName = ref('');
  const templateDescription = ref('');
  const templateError = ref('');

  /**
   * 打开「存为个人模板」弹窗并预填项目名称
   */
  const openTemplateDialog = (): void => {
    const current = activeProject.value;
    if (!current) {
      return;
    }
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
      toast.success('模板已保存');
      isTemplateDialogOpen.value = false;
    } catch {
      templateError.value = '保存模板失败，请重试';
    } finally {
      isSavingTemplate.value = false;
    }
  };

  return {
    isTemplateDialogOpen,
    isSavingTemplate,
    templateName,
    templateDescription,
    templateError,
    openTemplateDialog,
    handleSaveTemplate,
  };
};
