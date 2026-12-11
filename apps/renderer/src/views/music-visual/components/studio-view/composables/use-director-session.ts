import { equalDirectorDraftValue, getMusicAudioSourceKey, getMusicDirectorAudioSnapshot } from '@prism-reel/shared';
import type {
  AgentMusicAudioContext,
  AppendMusicDirectorMessageInput,
  DirectorProgressStepItem,
  MusicCoverCandidate,
  MusicDirectorMessage,
  MusicProjectImageAssetSummary,
  MusicVisualScene,
  MusicVisualAudioMeta,
  MusicDirectorAudioSnapshot,
} from '@prism-reel/shared';
import { renderSceneThumbnail } from '@/engine';
import type { PendingStudioDirectorPrompt, StudioDirectorInputs, DirectorImageClarification } from '@/types';
import { toIpcPayload } from '@/utils';
import { matchesDirectorVersion, matchesRestoredDirectorScene } from './music-director-tools';
import { createAgentTurnRunner, createDirectorProgress, mergeDirectorDraft } from '@/utils/modules/agent-turn-runner';

/**
 * 安全读取主进程音乐视效 IPC 桥接（兼容纯 Node 测试或非桌面浏览器预览态）
 */
export const getMusicVisualApi = () => (typeof window !== 'undefined' ? window.electronAPI?.musicVisual : undefined);

/**
 * 格式化主进程/IPC 异常文案，剥离远程调用前缀
 */
export const formatDirectorError = (error: unknown, fallback: string): string => {
  if (error instanceof Error && error.message) {
    const cleaned = error.message
      .trim()
      .replace(/^Error invoking remote method '[^']+':\s*/i, '')
      .replace(/^(?:[A-Za-z]*Error:\s*)+/i, '')
      .trim();
    return cleaned || fallback;
  }
  return fallback;
};

/**
 * 集中管理同一制作页的回合、历史消息与模型就绪状态，供对话执行和项目切换共享。
 */
export const useDirectorSession = (inputs: StudioDirectorInputs) => {
  const directorMessages = shallowRef<MusicDirectorMessage[]>([]);
  const messageImageSuggestions = shallowRef<Record<string, MusicCoverCandidate[]>>({});
  const applyingSuggestionId = ref<string | null>(null);
  const activeVersionId = ref<string | null>(null);
  const isDirectorGenerating = ref(false);
  const directorProgressSteps = shallowRef<DirectorProgressStepItem[]>([]);
  const progress = createDirectorProgress((steps) => {
    directorProgressSteps.value = steps;
  });

  const directorStreamingReasoning = ref('');
  const directorStreamingText = ref('');
  const directorErrorMessage = ref('');
  const directorErrorNeedsModelConfig = ref(false);
  const scope = {
    turns: createAgentTurnRunner(),
    resume: null as PendingStudioDirectorPrompt | null,
    clarification: null as DirectorImageClarification | null,
  };

  /**
   * 将已提交的版本与事务期间的手动编辑合并到舞台。若有并发编辑，立即用合并结果替换防抖队列中的旧场景。
   * 版本快照保留提交时的内容，后续草稿保存失败时单独提示。
   */
  const reconcileCommittedScene = async (
    projectId: string,
    beforeCommit: MusicVisualScene,
    savedScene: MusicVisualScene,
    beforeAudio?: MusicVisualAudioMeta | null,
    audioSnapshot?: MusicDirectorAudioSnapshot
  ): Promise<void> => {
    if (inputs.activeProject.value?.id !== projectId) return;
    const sequence = scope.turns.sequence;
    const live = mergeDirectorDraft(beforeCommit, savedScene, inputs.liveScene.value).state;
    inputs.liveScene.value = live;
    const editedScene = !matchesDirectorVersion(savedScene, live);
    const currentAudio = beforeAudio && audioSnapshot ? inputs.readAudioDraft?.() : null;
    let editedAudio: MusicVisualAudioMeta | undefined;
    if (
      currentAudio &&
      beforeAudio &&
      audioSnapshot &&
      getMusicAudioSourceKey(currentAudio) === audioSnapshot.audioSourceKey
    ) {
      const savedAudio = { ...beforeAudio, ...audioSnapshot.audioFx, trim: audioSnapshot.trim };
      const mergedAudio = mergeDirectorDraft(beforeAudio, savedAudio, currentAudio).state;
      inputs.applyAudioDraft?.(mergedAudio);
      if (
        !equalDirectorDraftValue(getMusicDirectorAudioSnapshot(savedAudio), getMusicDirectorAudioSnapshot(mergedAudio))
      ) {
        editedAudio = mergedAudio;
      }
    }
    void inputs.syncCoverImageCache(live.cover?.enabled ? live.cover.dataUrl : '');
    if (!editedScene && !editedAudio) return;
    const saved = await inputs.commitProjectPatchNow(
      {
        ...(editedScene
          ? { scene: live, coverDataUrl: renderSceneThumbnail(live, 480, 300, inputs.getBackgroundImageForScene(live)) }
          : {}),
        ...(editedAudio ? { audio: editedAudio } : {}),
      },
      projectId
    );
    if (!saved && scope.turns.sequence === sequence && inputs.activeProject.value?.id === projectId) {
      directorErrorMessage.value = '版本已保存，随后手动调整的草稿保存失败。';
    }
  };

  /**
   * 获取当前项目尚未完成的多图澄清有序候选列表
   */
  const getActiveClarificationCandidates = (
    projectId: string
  ): readonly MusicProjectImageAssetSummary[] | undefined => {
    if (!scope.clarification || scope.clarification.projectId !== projectId) {
      return undefined;
    }
    return scope.clarification.candidates;
  };

  /**
   * 从本地 SQLite 加载当前项目的 AI 导演历史对话与版本记录
   */
  const loadDirectorHistoryForProject = async (projectId: string): Promise<void> => {
    directorMessages.value = [];
    messageImageSuggestions.value = {};
    applyingSuggestionId.value = null;
    scope.clarification = null;
    activeVersionId.value = null;
    directorErrorMessage.value = '';
    directorErrorNeedsModelConfig.value = false;

    const api = getMusicVisualApi();
    if (!api?.listDirectorMessages) {
      return;
    }

    try {
      const history = await api.listDirectorMessages(projectId);
      if (inputs.activeProject.value?.id !== projectId) {
        return;
      }
      directorMessages.value = history;
      const currentScene = inputs.activeProject.value.scene;
      for (let index = history.length - 1; index >= 0; index--) {
        const message = history[index];
        if (
          message?.sceneSnapshot &&
          matchesRestoredDirectorScene(message.sceneSnapshot, currentScene) &&
          (!message.audioSnapshot ||
            equalDirectorDraftValue(
              message.audioSnapshot,
              getMusicDirectorAudioSnapshot(inputs.activeProject.value.audio)
            ))
        ) {
          activeVersionId.value = message.id;
          break;
        }
      }
    } catch {
      // 历史加载失败不阻塞主编辑体验。
    }
  };

  /**
   * 持久化并追加一条 AI 导演对话消息到当前项目流
   */
  const appendDirectorMessageToStore = async (
    input: AppendMusicDirectorMessageInput
  ): Promise<MusicDirectorMessage> => {
    const api = getMusicVisualApi();
    if (api?.appendDirectorMessage) {
      const saved = await api.appendDirectorMessage(toIpcPayload(input));
      if (inputs.activeProject.value?.id === input.projectId) {
        directorMessages.value = [...directorMessages.value, saved];
      }
      return saved;
    }

    const fallback: MusicDirectorMessage = {
      id: `local-dir-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      projectId: input.projectId,
      role: input.role,
      content: input.content,
      ...(input.reasoning ? { reasoning: input.reasoning } : {}),
      versionLabel: input.versionLabel ?? '',
      versionTitle: input.versionTitle ?? '',
      sceneSnapshot: input.sceneSnapshot ? inputs.cloneSceneDraft(input.sceneSnapshot) : null,
      shaderStatus: input.shaderStatus ?? 'none',
      modelName: input.modelName ?? '',
      actionTrace: input.actionTrace ?? [],
      createdAt: Date.now(),
    };
    if (inputs.activeProject.value?.id === input.projectId) {
      directorMessages.value = [...directorMessages.value, fallback];
    }
    return fallback;
  };

  /**
   * 校验当前是否存在已配置凭据的可用本地模型（本地 Ollama 允许无 API Key）
   */
  const resolveReadyModelProfile = (preferredModelId: string | null) => {
    const target =
      (preferredModelId ? inputs.modelList.value.find((item) => item.id === preferredModelId) : null) ??
      inputs.activeModel.value;
    if (!target) {
      return null;
    }
    if (target.provider !== 'ollama' && !target.hasApiKey) {
      return null;
    }
    return target;
  };

  /**
   * 从播放器当前草稿提取曲目、声场与裁剪摘要。显式区分真实音轨，并且只传创作所需字段。
   */
  const buildAgentAudioContext = (): AgentMusicAudioContext => {
    const hasAudio =
      inputs.hasRealAudioTrack.value || Boolean(!inputs.readAudioDraft && inputs.activeProject.value?.audio);
    const audio = hasAudio
      ? inputs.readAudioDraft
        ? inputs.readAudioDraft()
        : inputs.activeProject.value?.audio
      : null;
    const lyricSnippet = inputs.liveLyrics.value
      .slice(0, 4)
      .map((line) => line.text)
      .join(' / ');

    return {
      hasRealAudio: hasAudio,
      trackTitle: hasAudio ? inputs.liveTrackTitle.value || inputs.activeProject.value?.name || '未命名曲目' : '',
      artist: hasAudio ? inputs.liveArtist.value : '',
      durationSec: hasAudio
        ? inputs.analyzedDurationSec.value || inputs.activeProject.value?.audio?.durationSec || 0
        : 0,
      bpm: hasAudio ? inputs.analyzedBpm.value || 120 : 120,
      enable8D: hasAudio ? (audio?.enable8D ?? inputs.liveEnable8D.value) : false,
      ...(audio
        ? {
            fxPreset: audio.fxPreset ?? (audio.enable8D ? '8d-orbit' : 'off'),
            fxIntensity: audio.fxIntensity,
            playbackRate: audio.playbackRate,
            trim: { ...audio.trim },
          }
        : {}),
      ...(lyricSnippet ? { lyricSnippet } : {}),
    };
  };
  return {
    scope,
    directorMessages,
    messageImageSuggestions,
    applyingSuggestionId,
    activeVersionId,
    isDirectorGenerating,
    directorProgressSteps,
    progress,
    directorStreamingReasoning,
    directorStreamingText,
    directorErrorMessage,
    directorErrorNeedsModelConfig,
    getActiveClarificationCandidates,
    loadDirectorHistoryForProject,
    reconcileCommittedScene,
    appendDirectorMessageToStore,
    resolveReadyModelProfile,
    buildAgentAudioContext,
  };
};
