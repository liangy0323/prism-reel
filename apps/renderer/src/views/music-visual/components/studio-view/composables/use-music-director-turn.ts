import {
  equalDirectorDraftValue,
  isDirectorThreeSceneRequest,
  getMusicDirectorAudioSnapshot,
} from '@prism-reel/shared';
import type {
  AgentChatHistoryTurn,
  MusicVisualStoryboard,
  DirectorActionTraceItem,
  MusicCoverCandidate,
  MusicDirectorMessage,
} from '@prism-reel/shared';
import { observeDirectorImage, renderSceneThumbnail } from '@/engine';
import type { StudioDirectorInputs } from '@/types';
import { AgentRequestError, runAgentMusicRequest, toIpcPayload } from '@/utils';
import { waitForDirectorOperation } from '@/utils/modules/agent-turn-runner';
import {
  buildSanitizedExternalSearchQuery,
  hasDirectImageReferenceInPrompt,
  isExplicitImageSearchRequest,
  isNetworkSearchRejectedPrompt,
  isRejectingImageBackgroundPrompt,
  resolveDirectorSceneIntent,
  resolveExplicitImageBackgroundIntent,
} from './director-intent';
import { collectDirectorCalls, settleDirectorReflection } from './director-reflection';
import { getDirectorSceneChange } from './director-action-validation';
import { createDirectorActionDraft } from './use-director-action-draft';
import { useDirectorStoryboard } from './use-director-storyboard';
import { formatDirectorError, getMusicVisualApi, type useDirectorSession } from './use-director-session';

/**
 * 3D 格式诊断用于自动修正，修正失败后由动作轨迹展示简短结果。
 */
const isThreeSceneRejection = (item: DirectorActionTraceItem): boolean =>
  item.status === 'rejected' && item.tool === 'update_scene' && Boolean(item.detail?.includes('scene-3d'));

/**
 * 每次从模型原文和当前轨迹组装消息。成功动作由轨迹展示，仅补充异常结论或缺少正文时的摘要。
 */
const composeDirectorReply = (
  markdown: string,
  trace: readonly DirectorActionTraceItem[],
  importWarnings: readonly string[]
): string => {
  const hasProse = Boolean(markdown.trim());
  const results = trace
    .filter(
      (item) => item.status !== 'running' && item.label !== '3D 舞台未应用' && (!hasProse || item.status !== 'applied')
    )
    .map((item) =>
      item.detail ? `${item.label}（${item.detail.trim().replace(/[。.!！?？；;]+$/, '')}）` : item.label
    );
  const paragraphs = hasProse ? [markdown] : [];
  if (results.length) paragraphs.push(results.join('；') + '。');
  if (importWarnings.length) paragraphs.push(importWarnings.join('；'));
  return paragraphs.join('\n\n') || '已收到。';
};

/**
 * 在音乐视效执行已授权的模型动作，以作用域、项目草稿和数据库返回值约束舞台更新。
 */
export const useMusicDirectorTurn = (inputs: StudioDirectorInputs, session: ReturnType<typeof useDirectorSession>) => {
  const {
    scope,
    directorMessages,
    messageImageSuggestions,
    activeVersionId,
    progress,
    directorStreamingReasoning,
    directorStreamingText,
    directorErrorMessage,
    directorErrorNeedsModelConfig,
    getActiveClarificationCandidates,
    appendDirectorMessageToStore,
    reconcileCommittedScene,
    buildAgentAudioContext,
  } = session;
  const invokeAgentRequest = inputs.runAgentRequest ?? runAgentMusicRequest;
  const storyboard = useDirectorStoryboard(inputs, session);
  const readAudio = () => (inputs.hasRealAudioTrack.value ? (inputs.readAudioDraft?.() ?? null) : null);

  /**
   * 执行一轮真实流式 AI 视觉导演调用，包含多图消歧、冲突拦截、原子保存确认、GLSL 自检修复与意境配图推荐
   */
  const executeDirectorPrompt = async (
    prompt: string,
    modelId: string | null,
    attachedImageAssetIds: readonly string[] = [],
    importWarnings: readonly string[] = [],
    baseSceneSnapshot = inputs.cloneSceneDraft(inputs.liveScene.value)
  ): Promise<void> => {
    const current = inputs.activeProject.value;
    const trimmedPrompt = prompt.trim();
    if (!current || !trimmedPrompt) {
      return;
    }

    const projectId = current.id;
    const sessionSeq = scope.turns.sequence;
    const signal = scope.turns.signal;
    const isCurrent = () => sessionSeq === scope.turns.sequence && inputs.activeProject.value?.id === projectId;
    directorErrorMessage.value = '';
    directorErrorNeedsModelConfig.value = false;

    const attachedNames = attachedImageAssetIds
      .map((id) => inputs.projectImageAssets.value.find((item) => item.assetId === id)?.fileName)
      .filter((name): name is string => Boolean(name));
    const userDisplayContent =
      attachedNames.length > 0 ? `${trimmedPrompt}\n（已附加图片：${attachedNames.join('、')}）` : trimmedPrompt;

    // 1. 宿主先执行联网边界判定、搜图意图识别与多图指代消歧（严格按先前展示给用户的澄清顺序匹配）
    const isNetworkRejected = isNetworkSearchRejectedPrompt(trimmedPrompt);
    const isImageSearchIntent =
      !isNetworkRejected &&
      isExplicitImageSearchRequest(trimmedPrompt, attachedImageAssetIds, inputs.projectImageAssets.value);
    const sceneIntent = resolveDirectorSceneIntent(trimmedPrompt, isImageSearchIntent);
    const activeClarification =
      attachedImageAssetIds.length > 0 ? undefined : getActiveClarificationCandidates(projectId);
    const bgIntent = resolveExplicitImageBackgroundIntent(
      trimmedPrompt,
      attachedImageAssetIds,
      inputs.projectImageAssets.value,
      inputs.liveScene.value,
      activeClarification
    );

    // 持久化用户指令到对话流与 SQLite。
    await appendDirectorMessageToStore({
      projectId,
      role: 'user',
      content: userDisplayContent,
    });

    if (!isCurrent()) return;
    if (bgIntent.kind === 'ambiguous') {
      scope.clarification = {
        projectId,
        candidates: bgIntent.candidates.map((item) => ({ ...item })),
      };
      const candidateNames = bgIntent.candidates.map((item, idx) => `${idx + 1}. ${item.fileName}`).join('\n');
      const warnSuffix = importWarnings.length > 0 ? `\n\n提示：${importWarnings.join('；')}` : '';
      await appendDirectorMessageToStore({
        projectId,
        role: 'assistant',
        content: `检测到多张可用图片素材，当前画面保持不变：\n${candidateNames}\n\n请告诉我你要将哪一张设为舞台背景（例如直接说“用第一张做背景”或“用 ${bgIntent.candidates[0]?.fileName ?? '第一张'} 做背景”）。${warnSuffix}`,
        sceneSnapshot: null,
        shaderStatus: 'none',
      });
      return;
    }

    const hasExplicitImageReference = hasDirectImageReferenceInPrompt(
      trimmedPrompt,
      attachedImageAssetIds,
      activeClarification ?? []
    );
    if (
      scope.clarification?.projectId === projectId &&
      (isRejectingImageBackgroundPrompt(trimmedPrompt, hasExplicitImageReference) ||
        /^(?:取消|放弃)(?:这次|本次)?(?:选图|换图|图片选择)[。！!?？]?$/.test(trimmedPrompt))
    ) {
      scope.clarification = null;
    }

    const requiredBackgroundAssetId = bgIntent.kind === 'target' ? bgIntent.assetId : undefined;

    const historyPayload: AgentChatHistoryTurn[] = directorMessages.value.slice(-9, -1).map((item) => ({
      role: item.role,
      content: item.content,
    }));

    directorStreamingReasoning.value = '';
    directorStreamingText.value = '';

    const requestId = `dir-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

    try {
      let pendingAudio = inputs.getPendingAudioReady?.();
      if (pendingAudio) {
        progress.enter('ingesting-assets', '等待音频解码与波形分析完成…');
        while (pendingAudio) {
          await waitForDirectorOperation(pendingAudio, signal);
          if (!isCurrent()) return;
          pendingAudio = inputs.getPendingAudioReady?.();
        }
      }
      const baseAudio = readAudio();
      const assetId =
        requiredBackgroundAssetId ??
        (baseSceneSnapshot.shaderId === 'image-backdrop' ? baseSceneSnapshot.backgroundImage?.assetId : undefined);
      let imageObservation;
      if (assetId) {
        const image = await waitForDirectorOperation(inputs.syncBackgroundImageCache(projectId, assetId), signal);
        if (!isCurrent()) return;
        if (image) {
          progress.enter('analyzing-vision', '正在分析参考图色彩与构图…');
          imageObservation = observeDirectorImage(image, assetId, {
            ...baseSceneSnapshot,
            aspectRatio: sceneIntent.aspectRatio ?? baseSceneSnapshot.aspectRatio,
            backgroundImage:
              baseSceneSnapshot.backgroundImage?.assetId === assetId ? baseSceneSnapshot.backgroundImage : undefined,
          });
        }
      }
      progress.enter('thinking', '正在连接 AI 视觉导演…');
      const outcome = await invokeAgentRequest(
        {
          type: 'music-direct',
          requestId,
          modelId,
          prompt: trimmedPrompt,
          history: historyPayload,
          currentScene: baseSceneSnapshot,
          storyboardContext: inputs.readStoryboardContext?.(),
          audioContext: buildAgentAudioContext(),
          ...(imageObservation ? { imageObservation } : {}),
          projectAssets: inputs.projectImageAssets.value.map((item) => ({ ...item })),
          ...(attachedImageAssetIds.length > 0 ? { attachedImageAssetIds: [...attachedImageAssetIds] } : {}),
        },
        {
          signal,
          onStatus: (message, _model, stage) => {
            if (isCurrent()) {
              if (stage) progress.enter(stage, message);
            }
          },
          onReasoningDelta: (chunk) => {
            if (isCurrent()) {
              directorStreamingReasoning.value += chunk;
            }
          },
          onTextDelta: (chunk) => {
            if (isCurrent()) {
              directorStreamingText.value += chunk;
            }
          },
        }
      );

      if (sessionSeq !== scope.turns.sequence || inputs.activeProject.value?.id !== projectId) {
        return;
      }

      if (outcome.aborted) {
        directorErrorMessage.value = '已停止本次生成。';
        return;
      }

      let markdown = outcome.replyText || directorStreamingText.value;
      const reflectBase = {
        type: 'studio-reflect' as const,
        studioId: 'music-visual' as const,
        modelId,
        originalPrompt: trimmedPrompt,
        currentScene: baseSceneSnapshot,
      };
      const calls = collectDirectorCalls(outcome);
      const sceneCreation =
        /(?:生成|创作|制作|做(?:一个|出)|设计|重做|建模).{0,40}(?:画面|视效|背景|舞台|模型|webgl|3d|意境|唱片机)|(?:3d|三维).{0,8}建模/i.test(
          trimmedPrompt
        );
      const requiredMedium =
        sceneIntent.allowsSceneEdit &&
        !requiredBackgroundAssetId &&
        baseSceneSnapshot.shaderId !== 'image-backdrop' &&
        sceneCreation &&
        !calls.some((call) => call.tool === 'plan_storyboard' && call.args.action === 'generate')
          ? isDirectorThreeSceneRequest(trimmedPrompt)
            ? 'custom-3d'
            : 'custom'
          : undefined;
      const draft = createDirectorActionDraft(inputs, {
        prompt: trimmedPrompt,
        projectId,
        signal,
        modelId,
        isCurrent,
        baseScene: baseSceneSnapshot,
        baseAudio,
        preferredAssetId: attachedImageAssetIds[0],
        requiredAssetId: requiredBackgroundAssetId,
        allowsSearch: isImageSearchIntent,
        allowsSceneEdit: sceneIntent.allowsSceneEdit,
        requiredMedium,
        repairCode: (failedShader, compileError, attempt) => {
          progress.enter('reflecting', `正在修复着色器（第 ${attempt} 次）…`);
          return invokeAgentRequest(
            {
              ...reflectBase,
              kind: 'code-compile',
              requestId: `${requestId}-code-${attempt}`,
              failedShader,
              compileError,
              attempt,
            },
            { signal }
          ).catch(() => null);
        },
        repairThree: (failedScene, compileError, attempt) => {
          progress.enter('reflecting', `正在修复 3D 舞台（第 ${attempt} 次）…`);
          return invokeAgentRequest(
            {
              ...reflectBase,
              kind: 'scene-3d-compile',
              failedScene,
              compileError,
              attempt,
              requestId: `${requestId}-three-${attempt}`,
            },
            { signal }
          ).catch(() => null);
        },
      });
      const trace = draft.trace;
      trace.push(...(outcome.rejectedActions ?? []).map(({ repairIndex: _repairIndex, ...diagnostic }) => diagnostic));
      let versionSummary = outcome.versionSummary || outcome.patch?.summary;
      let suggestedImageQuery = outcome.suggestedImageQuery;
      if (calls.length || trace.length) progress.enter('validating', '正在校验导演动作与素材…');
      for (const call of calls) {
        if (!isCurrent()) return;
        await draft.apply(call);
      }
      if (!isCurrent()) return;

      if (
        requiredMedium &&
        !trace.some((item) => item.tool === 'update_scene' && item.status === 'rejected') &&
        !calls.some((call) => call.tool === 'update_scene' && call.args.shaderId === requiredMedium)
      ) {
        trace.push({
          tool: 'update_scene',
          label: '原创画面',
          status: 'rejected',
          detail:
            requiredMedium === 'custom-3d'
              ? '请提供原创 custom-3d 和完整 scene-3d 围栏。'
              : '请提供为曲目原创的 custom 和完整 GLSL 围栏。',
        });
      }
      let scene3dRepairSource = outcome.scene3dRepairSource;
      const maxActionAttempts = requiredMedium === 'custom-3d' || trace.some(isThreeSceneRejection) ? 2 : 1;
      for (let attempt = 1; attempt <= maxActionAttempts; attempt += 1) {
        const rejected = trace.filter((item) => item.status === 'rejected');
        if (!rejected.length) break;
        progress.enter('reflecting', '正在自动修正未通过校验的导演动作…');
        const corrected = await invokeAgentRequest(
          {
            ...reflectBase,
            requestId: `${requestId}-validation-${attempt}`,
            kind: 'action-validation',
            attempt,
            validationErrors: rejected.map((item) => `${item.tool}：${item.detail}`),
            ...(scene3dRepairSource && rejected.some(isThreeSceneRejection) ? { scene3dRepairSource } : {}),
            requiredBackgroundAssetId,
            allowedImageAssetIds: inputs.projectImageAssets.value.map((item) => item.assetId),
            hasRealAudio: Boolean(baseAudio),
          },
          { signal }
        ).catch(() => null);
        if (!isCurrent()) return;
        if (!corrected || corrected.aborted) break;
        scene3dRepairSource = corrected.scene3dRepairSource ?? scene3dRepairSource;
        if (await settleDirectorReflection(corrected, rejected, trace, draft.apply, isCurrent)) {
          if (rejected.some((item) => item.detail?.includes('不可匹配快捷体验预设'))) {
            versionSummary = corrected.versionSummary || corrected.patch?.summary;
            markdown = corrected.replyText;
          } else {
            versionSummary ||= corrected.versionSummary || corrected.patch?.summary;
          }
          suggestedImageQuery ||= corrected.suggestedImageQuery;
        }
      }
      if (!isCurrent()) return;

      const beforeCommit = inputs.cloneSceneDraft(inputs.liveScene.value);
      const beforeAudio = readAudio();
      const result = draft.merge(beforeCommit, beforeAudio);
      if (trace.some(isThreeSceneRejection)) {
        if (result.scene.shaderId !== 'custom-3d' || equalDirectorDraftValue(beforeCommit, result.scene)) {
          markdown = '这次生成的 3D 舞台未能应用，当前舞台的 3D 场景未被替换。';
        }
        const firstThreeFailure = trace.findIndex(isThreeSceneRejection);
        for (let index = trace.length - 1; index > firstThreeFailure; index -= 1) {
          if (isThreeSceneRejection(trace[index])) trace.splice(index, 1);
        }
        trace[firstThreeFailure] = {
          ...trace[firstThreeFailure],
          label: '3D 舞台未应用',
          detail: '场景格式未通过校验。',
        };
      }
      const firstRejection = trace.find((item) => item.status === 'rejected' && item.label !== '3D 舞台未应用');
      if (firstRejection?.detail) directorErrorMessage.value = firstRejection.detail;
      const replyMarkdown =
        result.question && !markdown.includes(result.question)
          ? [markdown, result.question].filter(Boolean).join('\n\n')
          : markdown;
      const hasSceneChange = getDirectorSceneChange(beforeCommit, result.scene);
      const hasAudioChange = !equalDirectorDraftValue(
        getMusicDirectorAudioSnapshot(beforeAudio),
        getMusicDirectorAudioSnapshot(result.audio)
      );
      const pendingSearch = {
        tool: 'search_images',
        status: 'running',
        label: '检索开源配图',
      } satisfies DirectorActionTraceItem;
      const pendingPlan = {
        tool: 'plan_storyboard',
        status: 'running',
        label: '生成整曲分镜',
      } satisfies DirectorActionTraceItem;
      const pendingTrace = [
        ...trace,
        ...result.applied,
        ...(isImageSearchIntent ? [pendingSearch] : []),
        ...(result.storyboard ? [pendingPlan] : []),
      ];
      let versionMessage: MusicDirectorMessage | undefined;
      let persistFailed = false;
      if (hasSceneChange || hasAudioChange) {
        progress.enter('committing', '正在保存到本地项目…');
        const next = hasSceneChange ? result.scene : beforeCommit;
        try {
          versionMessage = await inputs.commitDirectorTurn(
            {
              projectId,
              role: 'assistant',
              content: composeDirectorReply(replyMarkdown, pendingTrace, importWarnings),
              reasoning: directorStreamingReasoning.value.trim(),
              versionTitle: versionSummary || trimmedPrompt.slice(0, 16),
              sceneSnapshot: next,
              shaderStatus: result.shaderStatus,
              modelName: outcome.modelName,
              actionTrace: pendingTrace,
            },
            {
              scene: next,
              ...(hasAudioChange && result.audio ? { audio: result.audio } : {}),
              coverDataUrl: renderSceneThumbnail(next, 480, 300, inputs.getBackgroundImageForScene(next)),
              lastModelId: modelId ?? current.lastModelId,
            }
          );
        } catch {
          persistFailed = true;
          if (isCurrent()) directorErrorMessage.value = '场景保存失败，请重试。';
          trace.push(
            ...result.applied.map((item) => ({ ...item, status: 'failed' as const, detail: '作品事务保存失败。' }))
          );
        }
        if (versionMessage && inputs.activeProject.value?.id === projectId) {
          trace.push(...result.applied);
          directorMessages.value = [...directorMessages.value, versionMessage];
          activeVersionId.value = versionMessage.id;
          const saved = versionMessage.sceneSnapshot ?? next;
          const synced = reconcileCommittedScene(
            projectId,
            beforeCommit,
            saved,
            beforeAudio,
            versionMessage.audioSnapshot
          );
          if (isCurrent()) {
            inputs.directorBaseFeedback.value = inputs.hasActiveStoryboard.value
              ? '已更新项目基准，暂停分镜可预览基准场景。'
              : '';
            if (hasSceneChange)
              inputs.startShaderTransition(
                beforeCommit,
                saved.shaderId !== beforeCommit.shaderId ? 'beat-flash' : 'crossfade'
              );
          }
          await synced;
          if (
            requiredBackgroundAssetId &&
            saved.backgroundImage?.assetId === requiredBackgroundAssetId &&
            scope.clarification?.projectId === projectId
          ) {
            scope.clarification = null;
          }
        }
      }
      if (!isCurrent() && !versionMessage) return;
      // 异步分镜和图库在事务返回后启动。
      const savePlainMessage = (items: DirectorActionTraceItem[]) =>
        appendDirectorMessageToStore({
          projectId,
          role: 'assistant',
          content: composeDirectorReply(replyMarkdown, items, importWarnings),
          reasoning: directorStreamingReasoning.value.trim(),
          modelName: outcome.modelName,
          actionTrace: items,
        });
      const planParent = versionMessage;
      const transition = result.storyboard?.transitionStyle;
      const storyboardMode = result.storyboard?.mode;
      const planAudio = readAudio();
      const planBaseline = inputs.cloneSceneDraft(inputs.liveScene.value);
      let finishPlan: ((status?: 'done' | 'warning' | 'error') => void) | undefined;
      const planTask =
        result.storyboard && !persistFailed && isCurrent() && planAudio
          ? (async (): Promise<MusicVisualStoryboard | DirectorActionTraceItem> => {
              finishPlan = progress.beginTask('planning-storyboard', '正在分析曲式能量段…');
              try {
                const prepare = inputs.prepareStudioStoryboard;
                const generated = prepare
                  ? await waitForDirectorOperation(
                      prepare(planBaseline, modelId, signal, {
                        mode: storyboardMode,
                        prompt: trimmedPrompt,
                        requiredImageAssetId: requiredBackgroundAssetId,
                        onStatus: (message) => progress.enter('planning-storyboard', message),
                      }),
                      signal
                    )
                  : null;
                if (!generated) {
                  return { ...pendingPlan, status: 'failed', detail: '未能生成可用的整曲分镜。' };
                }
                return transition
                  ? { ...generated, sections: generated.sections.map((section) => ({ ...section, transition })) }
                  : generated;
              } catch (error) {
                return {
                  ...pendingPlan,
                  status: signal.aborted ? 'skipped' : 'failed',
                  detail: formatDirectorError(error, '分镜编排失败。'),
                };
              }
            })()
          : null;
      if (result.storyboard && !planTask && !persistFailed)
        trace.push({ ...pendingPlan, status: 'skipped', detail: '本轮结束或音轨已更换。' });

      let suggestedCandidates: MusicCoverCandidate[] = [];
      if (isImageSearchIntent && !persistFailed && isCurrent()) {
        const finishSearch = progress.beginTask('searching-images', '正在检索开源 CC 意境配图…');
        let searchStatus: 'done' | 'warning' | 'error' = 'done';
        const search = getMusicVisualApi()?.searchCover;
        try {
          if (!search) throw new Error('当前环境无法连接开源图库');
          const query = buildSanitizedExternalSearchQuery(suggestedImageQuery, [
            trimmedPrompt,
            inputs.liveTrackTitle.value,
            ...inputs.liveLyrics.value.slice(0, 3).map((line) => line.text),
          ]);
          const result = await waitForDirectorOperation(search({ query, limit: 4 }), signal);
          if (!isCurrent()) throw new Error('本轮操作已中止');
          suggestedCandidates = result.candidates.slice(0, 4);
          trace.push(
            suggestedCandidates.length
              ? { tool: 'search_images', status: 'applied', label: `找到 ${suggestedCandidates.length} 张开源配图` }
              : {
                  tool: 'search_images',
                  status: 'skipped',
                  label: '检索开源配图',
                  detail: '没有找到符合许可条件的图片',
                }
          );
        } catch (error) {
          searchStatus = signal.aborted ? 'warning' : 'error';
          if (!isCurrent() && !versionMessage) return;
          trace.push({
            tool: 'search_images',
            status: 'failed',
            label: '检索开源配图',
            detail: formatDirectorError(error, '开源图库连接失败'),
          });
        } finally {
          finishSearch(searchStatus);
        }
      }
      if (!isCurrent() && !versionMessage) return;
      if (
        isImageSearchIntent &&
        !persistFailed &&
        !trace.some((item) => item.tool === 'search_images' && item.status !== 'rejected')
      ) {
        trace.push({ ...pendingSearch, status: 'skipped', detail: '本轮操作已结束。' });
      }
      if (versionMessage && !isImageSearchIntent && !result.storyboard) return;
      const finishMessage = async (items: DirectorActionTraceItem[]): Promise<MusicDirectorMessage> => {
        if (!versionMessage) return savePlainMessage(items);
        const content = composeDirectorReply(replyMarkdown, items, importWarnings);
        const update = getMusicVisualApi()?.updateDirectorMessageTrace;
        const message = update
          ? await update(toIpcPayload({ projectId, messageId: versionMessage.id, actionTrace: items, content }))
          : { ...versionMessage, actionTrace: items, content };
        if (inputs.activeProject.value?.id === projectId) {
          directorMessages.value = directorMessages.value.map((item) => (item.id === message.id ? message : item));
        }
        return message;
      };
      // 复合回合保留基准版本与并行搜图反馈；纯分镜等待生成后再保存同一条消息。
      let message = versionMessage;
      if (!planTask || (versionMessage && isImageSearchIntent)) {
        message = await finishMessage(planTask ? [...trace, pendingPlan] : trace);
      }
      if (message && suggestedCandidates.length && isCurrent()) {
        messageImageSuggestions.value = { ...messageImageSuggestions.value, [message.id]: suggestedCandidates };
      }

      if (planTask && planAudio) {
        const planned = await planTask;
        let planResult: DirectorActionTraceItem;
        let pendingMessage: MusicDirectorMessage | undefined;
        if ('sections' in planned) {
          const applied = { ...pendingPlan, status: 'applied', label: '已生成整曲分镜' } as const;
          const pending = {
            ...pendingPlan,
            status: 'skipped',
            detail: '生成期间项目基准已调整，请确认后应用。',
          } as const;
          try {
            if (isCurrent()) progress.enter('planning-storyboard', '正在保存分镜版本…');
            const saved = await storyboard.publishStoryboard(
              planParent,
              projectId,
              planAudio,
              planBaseline,
              planned,
              outcome.modelName,
              isCurrent,
              async () => (pendingMessage = await savePlainMessage([...trace, pending])),
              () => ({
                content: composeDirectorReply(replyMarkdown, [...trace, applied], importWarnings),
                reasoning: directorStreamingReasoning.value.trim(),
                actionTrace: [...trace, applied],
              })
            );
            if (typeof saved === 'object' && !planParent) {
              finishPlan?.('done');
              if (suggestedCandidates.length && isCurrent()) {
                messageImageSuggestions.value = { ...messageImageSuggestions.value, [saved.id]: suggestedCandidates };
              }
              return;
            }
            planResult =
              saved === 'pending'
                ? pending
                : saved === 'stale'
                  ? { ...pendingPlan, status: 'skipped', detail: '本轮结束或音轨已更换。' }
                  : { ...applied, label: '已生成独立分镜版本' };
          } catch (error) {
            planResult = { ...pendingPlan, status: 'failed', detail: formatDirectorError(error, '分镜保存失败。') };
          }
        } else {
          planResult = planned;
        }
        finishPlan?.(planResult.status === 'applied' ? 'done' : planResult.status === 'failed' ? 'error' : 'warning');
        if (!isCurrent() && !versionMessage) return;
        const savedMessage = pendingMessage ?? (await finishMessage([...trace, planResult]));
        if (suggestedCandidates.length && isCurrent()) {
          messageImageSuggestions.value = { ...messageImageSuggestions.value, [savedMessage.id]: suggestedCandidates };
        }
      }
    } catch (error) {
      if (sessionSeq !== scope.turns.sequence) {
        return;
      }
      if (error instanceof AgentRequestError && (error.code === 'NO_MODEL' || error.code === 'AUTH_ERROR')) {
        directorErrorNeedsModelConfig.value = true;
        if (error.code === 'NO_MODEL') {
          scope.resume = {
            projectId,
            prompt: trimmedPrompt,
            modelId,
            attachedImageAssetIds: [...attachedImageAssetIds],
          };
          inputs.openSettings('models');
        }
      }
      directorErrorMessage.value = formatDirectorError(error, 'AI 视觉导演调用失败，请稍后重试。');
    } finally {
      if (sessionSeq === scope.turns.sequence) {
        directorStreamingReasoning.value = '';
        directorStreamingText.value = '';
      }
    }
  };
  return { executeDirectorPrompt, ...storyboard };
};
