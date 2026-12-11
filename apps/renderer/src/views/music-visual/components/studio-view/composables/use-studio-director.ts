import { getMusicAudioSourceKey } from '@prism-reel/shared';
import type {
  MusicAssetAttribution,
  MusicCoverCandidate,
  MusicDirectorMessage,
  MusicVisualScene,
} from '@prism-reel/shared';
import { confirmDialog } from '@/composables/use-confirm';
import { loadThreeModule, renderSceneThumbnail, sceneUsesThree } from '@/engine';
import type { ComposerAttachment, ComposerSubmitPayload, StudioDirectorInputs } from '@/types';
import { resolveExplicitImageBackgroundIntent } from './director-intent';
import { mergeDirectorDraft } from '@/utils/modules/agent-turn-runner';
import { formatDirectorError, getMusicVisualApi, useDirectorSession } from './use-director-session';
import { useMusicDirectorTurn } from './use-music-director-turn';

/**
 * 将 `data:image/...;base64,...` 转换为浏览器 `File` 对象，供免 Key 意境配图走受控资产导入闭环
 */
const dataUrlToImageFile = (dataUrl: string, rawTitle: string): File => {
  const matched = /^data:(image\/(?:png|jpeg|webp));base64,([a-z0-9+/=]+)$/i.exec(dataUrl.trim());
  if (!matched) {
    throw new Error('候选配图数据格式不受支持，无法设为舞台背景。');
  }
  const mimeType = matched[1]!.toLowerCase();
  const binaryStr = atob(matched[2]!);
  const bytes = new Uint8Array(binaryStr.length);
  for (let i = 0; i < binaryStr.length; i += 1) {
    bytes[i] = binaryStr.charCodeAt(i);
  }
  const ext = mimeType === 'image/jpeg' ? 'jpg' : mimeType === 'image/webp' ? 'webp' : 'png';
  const safeBase =
    rawTitle
      .replace(/[<>:"/\\|?*]+/g, ' ')
      .replace(/\s+/g, '-')
      .trim()
      .slice(0, 40) || 'suggested-backdrop';
  return new File([bytes], `${safeBase}.${ext}`, { type: mimeType });
};

/**
 * 管理导演请求、附件图片导入验证、冲突拦截、GLSL 自检修复、免 Key 意境配图推荐、原子化版本快照与对话状态。
 *
 * @param inputs 当前工坊的共享状态及跨模块操作。
 * @returns 项目生命周期与界面所用的状态和事件处理入口。
 */
export const useStudioDirector = (inputs: StudioDirectorInputs) => {
  const session = useDirectorSession(inputs);
  const {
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
  } = session;
  const { executeDirectorPrompt, pendingStoryboardIds, applyPendingStoryboard, clearPendingStoryboards } =
    useMusicDirectorTurn(inputs, session);
  let versionOperation: symbol | null = null;

  /**
   * 选择推荐图和恢复版本共享写入权。旧项目的回调不能释放新项目持有的锁。
   */
  const runVersionOperation = async (operation: () => Promise<void>): Promise<void> => {
    if (versionOperation || isDirectorGenerating.value) return;
    const token = Symbol();
    versionOperation = token;
    try {
      await operation();
    } finally {
      if (versionOperation === token) versionOperation = null;
    }
  };
  /**
   * 响应通用创作输入框提交：分拣音频与图片附件、执行宿主素材校验落盘，再交由 AI 导演执行
   */
  const ingestDirectorPrompt = async (payload: ComposerSubmitPayload): Promise<void> => {
    const current = inputs.activeProject.value;
    if (!current) return;
    const projectId = current.id;
    const sessionSeq = scope.turns.sequence;
    const baseline = inputs.cloneSceneDraft(inputs.liveScene.value);
    const isCurrent = () => sessionSeq === scope.turns.sequence && inputs.activeProject.value?.id === projectId;
    const audioAttachments = payload.attachments.filter((item) => item.kind === 'audio');
    const imageAttachments = payload.attachments.filter((item) => item.kind === 'image');

    // 1. 优先导入新附加的本地音频文件
    for (const audioItem of audioAttachments) {
      if (!isCurrent()) return;
      if (audioItem.file) {
        await inputs.importAudioFileToStudio(audioItem.file);
      }
    }

    if (!isCurrent()) {
      return;
    }

    // 2. 逐一校验并落盘导入图片附件（带真解码验证，严禁提前污染当前舞台背景）
    const importedAssetIds: string[] = [];
    const importErrors: string[] = [];

    for (const [index, imageItem] of imageAttachments.entries()) {
      if (!isCurrent()) return;
      progress.enter('ingesting-assets', `图片校验与压缩中（${index + 1}/${imageAttachments.length}）…`);
      try {
        const imported = await inputs.importImageAttachmentToProject(projectId, imageItem);
        importedAssetIds.push(imported.asset.assetId);
      } catch (error) {
        importErrors.push(formatDirectorError(error, `图片「${imageItem.name}」读取失败，请重新选择图片。`));
      }
    }

    if (!isCurrent()) {
      return;
    }

    const rawPrompt = payload.prompt.trim();

    // 3. 若本次提交了图片附件但全部读取/解码失败，如实向用户反馈失败原因并保留原画面，绝不创建版本卡。
    if (imageAttachments.length > 0 && importedAssetIds.length === 0) {
      const errorSummary = importErrors.join('\n');
      const userLine = rawPrompt || `尝试导入图片：${imageAttachments.map((item) => item.name).join('、')}`;
      await appendDirectorMessageToStore({
        projectId,
        role: 'user',
        content: userLine,
      });
      if (!isCurrent()) return;
      await appendDirectorMessageToStore({
        projectId,
        role: 'assistant',
        content: `${errorSummary}\n\n原画面与当前版本均已保留，请点击输入框左下角「选文件」重新选择有效的 PNG / JPG / WebP 图片。`,
        sceneSnapshot: null,
        shaderStatus: 'none',
      });
      directorErrorMessage.value = importErrors[0] ?? '图片导入失败，请重新选择图片。';
      return;
    }

    const effectivePrompt = rawPrompt || (importedAssetIds.length > 0 ? '请将我刚导入的这张图片设为舞台背景。' : '');
    if (!effectivePrompt) {
      return;
    }

    // 4. 若本轮已存在明确多图歧义，无需依赖模型，直接由宿主先发起澄清
    const precheckIntent = resolveExplicitImageBackgroundIntent(
      effectivePrompt,
      importedAssetIds,
      inputs.projectImageAssets.value,
      inputs.liveScene.value,
      importedAssetIds.length > 0 ? undefined : getActiveClarificationCandidates(projectId)
    );
    if (precheckIntent.kind === 'ambiguous') {
      await executeDirectorPrompt(effectivePrompt, payload.modelId ?? null, importedAssetIds, importErrors, baseline);
      return;
    }

    await inputs.loadModels(true).catch(() => undefined);
    if (!isCurrent()) return;
    const preferredModelId = payload.modelId ?? inputs.activeModel.value?.id ?? null;
    const readyModel = resolveReadyModelProfile(preferredModelId);

    if (!readyModel) {
      scope.resume = {
        projectId,
        prompt: effectivePrompt,
        modelId: preferredModelId,
        attachments: payload.attachments,
        attachedImageAssetIds: [...importedAssetIds],
      };
      directorErrorNeedsModelConfig.value = true;
      directorErrorMessage.value =
        '请先配置一个可用的本地 AI 模型（如 DeepSeek 或 Ollama），保存关闭后将自动续发刚才指令。';
      inputs.openSettings('models');
      return;
    }

    await executeDirectorPrompt(effectivePrompt, readyModel.id, importedAssetIds, importErrors, baseline);
  };

  /**
   * 从附件处理起占用当前回合，直到持久化和异步推荐结束。项目切换后旧回调无权释放新回合。
   */
  const runTurn = async (operation: () => Promise<void>): Promise<void> => {
    if (isDirectorGenerating.value || versionOperation) return;
    const sequence = scope.turns.start();
    progress.reset();
    isDirectorGenerating.value = true;
    try {
      await operation();
    } catch (error) {
      if (sequence === scope.turns.sequence)
        directorErrorMessage.value = formatDirectorError(error, '导演操作失败，请重试。');
    } finally {
      if (sequence === scope.turns.sequence) isDirectorGenerating.value = false;
    }
  };

  const handleDirectorSubmit = (payload: ComposerSubmitPayload): Promise<void> =>
    runTurn(() => ingestDirectorPrompt(payload));

  /**
   * 将导演推荐的免版权意境配图导入为项目受控图片资产、确认保存成功后切换为舞台背景并生成版本卡
   */
  const applySuggestedImage = async (candidate: MusicCoverCandidate): Promise<void> => {
    const current = inputs.activeProject.value;
    if (!current) return;

    const projectId = current.id;
    const sessionSeq = scope.turns.sequence;
    const isCurrent = () => sessionSeq === scope.turns.sequence && inputs.activeProject.value?.id === projectId;
    const baseline = inputs.cloneSceneDraft(inputs.liveScene.value);
    applyingSuggestionId.value = candidate.id;
    directorErrorMessage.value = '';

    try {
      const file = dataUrlToImageFile(candidate.dataUrl, candidate.title);
      const attachment: ComposerAttachment = {
        id: `suggest-${candidate.id}`,
        kind: 'image',
        name: file.name,
        size: file.size,
        mimeType: file.type,
        file,
        localPath: null,
      };

      const attribution: MusicAssetAttribution = {
        source:
          candidate.source === 'wikimedia'
            ? 'wikimedia'
            : candidate.source === 'openverse'
              ? 'openverse'
              : candidate.source === 'itunes'
                ? 'itunes'
                : 'local',
        title: candidate.title,
        ...(candidate.creator ? { creator: candidate.creator } : {}),
        ...(candidate.license ? { license: candidate.license } : {}),
        ...(candidate.sourcePageUrl ? { sourcePageUrl: candidate.sourcePageUrl } : {}),
      };

      const imported = await inputs.importImageAttachmentToProject(projectId, attachment, attribution);
      if (!isCurrent()) return;

      const savedAttribution = imported.asset.attribution ?? attribution;
      const proposed: MusicVisualScene = {
        ...baseline,
        shaderId: 'image-backdrop',
        foregroundMode: baseline.foregroundMode === 'sound-rail' ? 'minimal-cinema' : baseline.foregroundMode,
        backgroundImage: {
          assetId: imported.asset.assetId,
          fileName: imported.asset.fileName,
          width: imported.asset.width,
          height: imported.asset.height,
          fitMode: 'cover',
          focalX: 0.5,
          focalY: 0.46,
          zoom: 1.04,
          dim: 0.34,
          blur: 0.04,
          drift: 0.28,
          beatZoom: 0.35,
          panParallax: 0.3,
          attribution: { ...savedAttribution },
        },
      };
      delete proposed.customFragmentShader;
      delete proposed.custom3dScene;
      const beforeCommit = inputs.cloneSceneDraft(inputs.liveScene.value);
      const merged = mergeDirectorDraft(baseline, proposed, beforeCommit);
      const nextScene = merged.state;
      if (
        nextScene.shaderId !== 'image-backdrop' ||
        nextScene.backgroundImage?.assetId !== imported.asset.assetId ||
        merged.conflicts.some((path) => path === 'backgroundImage' || path.startsWith('backgroundImage.'))
      ) {
        directorErrorMessage.value = '导入期间背景已手动调整，已保留最新背景。';
        return;
      }

      const cleanTitle = candidate.title.trim().slice(0, 14) || '推荐意境图';
      const sourceLabel =
        savedAttribution.source === 'wikimedia'
          ? 'Wikimedia Commons'
          : savedAttribution.source === 'openverse'
            ? 'Openverse'
            : '开源图库';
      const creditParts = [
        savedAttribution.creator ? `作者：${savedAttribution.creator}` : '',
        savedAttribution.license ? `许可：${savedAttribution.license}` : '',
        `来源：${sourceLabel}`,
      ].filter(Boolean);
      const savedMsg = await inputs.commitDirectorTurn(
        {
          projectId,
          role: 'assistant',
          content: `已将开源 CC 配图「${candidate.title}」导入项目并设为当前舞台背景（${creditParts.join(' · ')}）。你可以继续让我调整构图焦点、暗场压暗或律动强弱。`,
          versionTitle: `意境背景 · ${cleanTitle}`,
          sceneSnapshot: nextScene,
          shaderStatus: 'image-backdrop',
          actionTrace: [
            { tool: 'update_scene', status: 'applied', label: '应用开源配图' },
            ...(merged.conflicts.length
              ? [
                  {
                    tool: 'update_scene',
                    status: 'skipped' as const,
                    label: '保留手动设置',
                    detail: merged.conflicts.join('、'),
                  },
                ]
              : []),
          ],
        },
        { scene: nextScene, coverDataUrl: renderSceneThumbnail(nextScene, 480, 300, imported.image) }
      );
      if (!isCurrent()) return;
      directorMessages.value = [...directorMessages.value, savedMsg];
      const savedScene = savedMsg.sceneSnapshot ?? nextScene;
      const reconciled = reconcileCommittedScene(projectId, beforeCommit, savedScene);
      inputs.startShaderTransition(beforeCommit, 'crossfade');
      activeVersionId.value = savedMsg.id;
      await reconciled;
    } catch (error) {
      if (isCurrent()) directorErrorMessage.value = formatDirectorError(error, '应用推荐配图失败，请重试。');
    } finally {
      if (isCurrent() && applyingSuggestionId.value === candidate.id) {
        applyingSuggestionId.value = null;
      }
    }
  };

  /**
   * 主动中止当前进行中的 AI 视觉导演流式生成
   */
  const handleStopDirector = (): void => {
    scope.turns.cancel();
    isDirectorGenerating.value = false;
    directorStreamingReasoning.value = '';
    directorStreamingText.value = '';
    directorErrorMessage.value = '已停止本次生成。';
  };

  /**
   * 一键恢复历史对话中的某一个场景版本快照，先确认背景图可用并持久化到 SQLite，成功后更新舞台
   */
  const restoreVersion = async (message: MusicDirectorMessage): Promise<void> => {
    const current = inputs.activeProject.value;
    if (!current || !message.sceneSnapshot || isDirectorGenerating.value) {
      return;
    }

    const projectId = current.id;
    const sequence = scope.turns.sequence;
    const isCurrent = () => scope.turns.sequence === sequence && inputs.activeProject.value?.id === projectId;
    let restored = inputs.cloneSceneDraft(message.sceneSnapshot);

    if (sceneUsesThree(restored)) {
      try {
        await loadThreeModule();
      } catch {
        if (isCurrent()) directorErrorMessage.value = '3D 舞台加载失败，无法恢复该版本。';
        return;
      }
      if (!isCurrent()) return;
    }

    let restoredBgImage: HTMLImageElement | null = null;
    if (restored.shaderId === 'image-backdrop') {
      const targetAssetId = restored.backgroundImage?.assetId ?? '';
      restoredBgImage = await inputs.syncBackgroundImageCache(projectId, targetAssetId);
      if (!isCurrent()) {
        return;
      }
      if (!restoredBgImage) {
        directorErrorMessage.value = '该版本引用的本地背景图片已缺失，无法恢复原图画面，请重新导入图片。';
        return;
      }
    }

    if (restored.storyboard?.enabled) {
      const decoded = await Promise.all(
        (restored.storyboard.imageAssets ?? []).map((image) =>
          inputs.syncBackgroundImageCache(projectId, image.assetId)
        )
      );
      if (!isCurrent()) return;
      if (decoded.some((image) => !image)) {
        directorErrorMessage.value = '该分镜引用的本地图片已缺失，无法恢复，请重新导入图片。';
        return;
      }
    }

    const beforeCommit = inputs.cloneSceneDraft(inputs.liveScene.value);
    const retainedStoryboard = beforeCommit.storyboard;
    const pausesStoryboard = Boolean(retainedStoryboard?.enabled && !restored.storyboard?.enabled);
    if (retainedStoryboard?.sections.length && !restored.storyboard?.enabled) {
      restored = { ...restored, storyboard: { ...retainedStoryboard, enabled: false } };
    }
    const activeAudio = inputs.hasRealAudioTrack.value ? (inputs.readAudioDraft?.() ?? null) : null;
    const snapshot = message.audioSnapshot;
    const restoresAudio = Boolean(
      snapshot && activeAudio && snapshot.audioSourceKey === getMusicAudioSourceKey(activeAudio)
    );
    const audioPatch =
      restoresAudio && snapshot && activeAudio
        ? { ...activeAudio, ...snapshot.audioFx, trim: { ...snapshot.trim } }
        : null;
    const savedProject = await inputs.commitProjectPatchNow(
      {
        scene: restored,
        ...(audioPatch ? { audio: audioPatch } : {}),
        coverDataUrl: renderSceneThumbnail(
          restored,
          480,
          300,
          restored.shaderId === 'image-backdrop' ? restoredBgImage : null
        ),
      },
      projectId
    );
    if (!isCurrent()) {
      return;
    }
    if (!savedProject) {
      directorErrorMessage.value = '恢复版本保存失败，当前画面与版本保持不变，请重试。';
      return;
    }

    const reconciled = reconcileCommittedScene(
      projectId,
      beforeCommit,
      restored,
      activeAudio,
      restoresAudio ? snapshot : undefined
    );
    activeVersionId.value = message.id;
    directorErrorMessage.value = '';
    const feedback: string[] = [];
    if (pausesStoryboard) {
      feedback.push(`已恢复至 ${message.versionLabel || '历史版本'}，原有分镜已暂停，可随时在分镜面板重新开启。`);
    } else if (restored.storyboard?.enabled && restored.storyboard.sections.length) {
      feedback.push(`已恢复至 ${message.versionLabel || '历史版本'}，分镜继续按段落播放。`);
    }
    if (snapshot && !restoresAudio) feedback.push('当前音轨与该版本不一致，已跳过旧裁剪区间和声场。');
    inputs.directorBaseFeedback.value = feedback.join(' ');
    await reconciled;
    if (!isCurrent()) return;
    inputs.startShaderTransition(beforeCommit, 'crossfade');
  };

  /**
   * 经统一确认弹框后清空当前项目的 AI 导演对话历史
   */
  const handleClearDirectorHistory = async (): Promise<void> => {
    const current = inputs.activeProject.value;
    if (!current || isDirectorGenerating.value) {
      return;
    }

    await confirmDialog({
      title: '清空 AI 导演历史',
      message: '确定清空当前项目的全部对话记录与版本快照吗？当前正在预览的画面状态会被保留。',
      type: 'danger',
      confirmText: '确认清空',
      cancelText: '取消',
      beforeConfirm: async () => {
        await getMusicVisualApi()?.clearDirectorMessages?.(current.id);
        directorMessages.value = [];
        clearPendingStoryboards();
        messageImageSuggestions.value = {};
        scope.clarification = null;
        activeVersionId.value = null;
        directorErrorMessage.value = '';
        directorErrorNeedsModelConfig.value = false;
      },
    });
  };

  /**
   * 快捷跳转设置弹窗「模型」配置页
   */
  const handleOpenModelSettings = (): void => {
    inputs.openSettings('models');
  };

  /**
   * 离开项目时取消旧请求并作废回调，防止流式状态写入已切换的项目。
   */
  const resetDirectorSession = (): void => {
    clearPendingStoryboards();
    versionOperation = null;
    scope.turns.cancel();
    scope.resume = null;
    progress.reset();
    scope.clarification = null;
    messageImageSuggestions.value = {};
    applyingSuggestionId.value = null;
    isDirectorGenerating.value = false;
    directorStreamingReasoning.value = '';
    directorStreamingText.value = '';
  };

  watch(inputs.isSettingsOpen, async (open) => {
    const stashed = scope.resume;
    if (open || !stashed) return;
    scope.resume = null;
    const sequence = scope.turns.sequence;
    await inputs.loadModels(true).catch(() => undefined);
    if (sequence !== scope.turns.sequence || inputs.activeProject.value?.id !== stashed.projectId) return;

    const readyModel = resolveReadyModelProfile(stashed.modelId);
    if (!readyModel) return;
    directorErrorMessage.value = '';
    directorErrorNeedsModelConfig.value = false;
    await runTurn(() => executeDirectorPrompt(stashed.prompt, readyModel.id, stashed.attachedImageAssetIds ?? []));
  });

  onScopeDispose(resetDirectorSession);

  return {
    directorMessages,
    pendingStoryboardIds,
    handleApplyPendingStoryboard: (messageId: string) => runVersionOperation(() => applyPendingStoryboard(messageId)),
    messageImageSuggestions,
    applyingSuggestionId,
    activeVersionId,
    isDirectorGenerating,
    directorProgressSteps,
    directorStreamingReasoning,
    directorStreamingText,
    directorErrorMessage,
    directorErrorNeedsModelConfig,
    resetDirectorSession,
    loadDirectorHistoryForProject,
    resolveReadyModelProfile,
    buildAgentAudioContext,
    handleDirectorSubmit,
    handleApplySuggestedImage: (candidate: MusicCoverCandidate) =>
      runVersionOperation(() => applySuggestedImage(candidate)),
    handleStopDirector,
    handleRestoreVersion: (message: MusicDirectorMessage) => runVersionOperation(() => restoreVersion(message)),
    handleClearDirectorHistory,
    handleOpenModelSettings,
  };
};
