import { equalDirectorDraftValue, getMusicAudioSourceKey } from '@prism-reel/shared';
import type {
  AppendMusicDirectorMessageInput,
  MusicDirectorMessage,
  MusicVisualAudioMeta,
  MusicVisualScene,
  MusicVisualStoryboard,
} from '@prism-reel/shared';
import { renderSceneThumbnail } from '@/engine';
import type { StudioDirectorInputs } from '@/types';
import { matchesDirectorVersion } from './music-director-tools';
import { formatDirectorError, type useDirectorSession } from './use-director-session';

/**
 * 独立保存导演生成的分镜。编排期间基准变化时，待用户明确确认后在最新场景上应用。
 */
export const useDirectorStoryboard = (inputs: StudioDirectorInputs, session: ReturnType<typeof useDirectorSession>) => {
  const pendingStoryboardIds = shallowRef<string[]>([]);
  const pending = new Map<string, () => Promise<void>>();

  /**
   * 按当前项目和音源重新确认一个待应用的分镜草稿。
   */
  const applyPendingStoryboard = async (messageId: string): Promise<void> => {
    const apply = pending.get(messageId);
    if (!apply) return;
    await apply();
  };

  /**
   * 切换项目时丢弃仅驻留当前制作页的分镜草稿。
   */
  const clearPendingStoryboards = (): void => {
    pending.clear();
    pendingStoryboardIds.value = [];
  };

  /**
   * 返回分镜是否保存或等待确认。发布版本前再次验证音轨身份，发布完成后保留在途手动编辑。
   */
  const publishStoryboard = async (
    parent: MusicDirectorMessage | undefined,
    projectId: string,
    plannedAudio: MusicVisualAudioMeta,
    baseline: MusicVisualScene,
    storyboard: MusicVisualStoryboard,
    modelName: string,
    isCurrent: () => boolean,
    savePendingParent: () => Promise<MusicDirectorMessage>,
    presentation: () => Pick<AppendMusicDirectorMessageInput, 'content' | 'reasoning' | 'actionTrace'>
  ): Promise<MusicDirectorMessage | 'pending' | 'stale'> => {
    const sourceKey = getMusicAudioSourceKey(plannedAudio);
    const sameSource = () =>
      inputs.activeProject.value?.id === projectId &&
      getMusicAudioSourceKey(inputs.readAudioDraft?.() ?? null) === sourceKey;
    if (!isCurrent() || !sameSource()) return 'stale';

    const save = async (keepPresentation = false): Promise<MusicDirectorMessage> => {
      const before = inputs.cloneSceneDraft(inputs.liveScene.value);
      const next = { ...before, storyboard };
      const saved = await inputs.commitDirectorTurn(
        {
          projectId,
          role: 'assistant',
          content: `已生成 ${storyboard.sections.length} 段整曲分镜。`,
          sceneSnapshot: next,
          versionTitle:
            storyboard.mode === 'image-cinema'
              ? '原图运镜分镜'
              : storyboard.mode === 'song-custom'
                ? '曲目专属分镜'
                : storyboard.mode === 'song-custom-3d'
                  ? '3D 舞台分镜'
                  : '整曲情绪分镜',
          modelName,
          actionTrace: [{ tool: 'plan_storyboard', status: 'applied', label: '应用整曲分镜' }],
          ...(keepPresentation ? presentation() : {}),
        },
        { scene: next, coverDataUrl: renderSceneThumbnail(next, 480, 300, inputs.getBackgroundImageForScene(next)) }
      );
      if (inputs.activeProject.value?.id !== projectId) return saved;
      session.directorMessages.value = [...session.directorMessages.value, saved];
      session.activeVersionId.value = saved.id;
      const reconciled = session.reconcileCommittedScene(projectId, before, saved.sceneSnapshot ?? next);
      inputs.startShaderTransition(before, 'crossfade');
      await reconciled;
      return saved;
    };
    const sameClip = equalDirectorDraftValue(plannedAudio.trim, inputs.readAudioDraft?.()?.trim);
    if (sameClip && matchesDirectorVersion(baseline, inputs.liveScene.value)) {
      return save(!parent);
    }

    const messageId = (parent ?? (await savePendingParent())).id;
    if (!isCurrent() || !sameSource()) return 'stale';
    pending.set(messageId, async () => {
      if (!sameSource()) {
        session.directorErrorMessage.value = '当前音轨已更换，请为新音轨重新生成分镜。';
      } else {
        try {
          await save();
        } catch (error) {
          session.directorErrorMessage.value = formatDirectorError(error, '分镜保存失败，请重试。');
          return;
        }
      }
      pending.delete(messageId);
      pendingStoryboardIds.value = [...pending.keys()];
    });
    pendingStoryboardIds.value = [...pending.keys()];
    return 'pending';
  };

  return { pendingStoryboardIds, applyPendingStoryboard, clearPendingStoryboards, publishStoryboard };
};
