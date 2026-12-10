import type {
  AgentChatHistoryTurn,
  AgentMusicAudioContext,
  MusicDirectorMessage,
  MusicDirectorScenePatch,
  MusicDirectorShaderStatus,
  MusicTransitionStyle,
  MusicVisualScene,
} from '@prism-reel/shared';
import { confirmDialog } from '@/composables/use-confirm';
import { renderSceneThumbnail } from '@/engine';
import type { ComposerSubmitPayload, PendingStudioDirectorPrompt } from '@/types';
import { AgentRequestError, cancelAgentRequest, runAgentMusicRequest, toIpcPayload } from '@/utils';
import type { StudioDirectorInputs } from '@/types';

/**
 * 管理导演请求、GLSL 自检修复、版本快照和对话状态。
 *
 * @param inputs 当前工坊的共享状态及跨模块操作。
 * @returns 项目生命周期与界面所用的状态和事件处理入口。
 */
export const useStudioDirector = (inputs: StudioDirectorInputs) => {
  /**
   * 自定义 GLSL 编译失败时的最大静默自动修复次数
   */
  const MAX_GLSL_REPAIR_ATTEMPTS = 2;

  const directorMessages = shallowRef<MusicDirectorMessage[]>([]);
  const activeVersionId = ref<string | null>(null);
  const isDirectorGenerating = ref(false);
  const directorStreamingStatus = ref('');
  const directorStreamingReasoning = ref('');
  const directorStreamingText = ref('');
  const directorErrorMessage = ref('');
  const directorErrorNeedsModelConfig = ref(false);

  let activeDirectorRequestId = '';
  let directorSessionSeq = 0;
  let pendingDirectorAfterSettings: PendingStudioDirectorPrompt | null = null;

  /**
   * 从本地 SQLite 加载当前项目的 AI 导演历史对话与版本记录
   */
  const loadDirectorHistoryForProject = async (projectId: string): Promise<void> => {
    directorMessages.value = [];
    activeVersionId.value = null;
    directorErrorMessage.value = '';
    directorErrorNeedsModelConfig.value = false;

    const api = window.electronAPI?.musicVisual;
    if (!api?.listDirectorMessages) {
      return;
    }

    try {
      const history = await api.listDirectorMessages(projectId);
      if (inputs.activeProject.value?.id !== projectId) {
        return;
      }
      directorMessages.value = history;
      const lastVersion = [...history].reverse().find((item) => item.sceneSnapshot !== null);
      activeVersionId.value = lastVersion?.id ?? null;
    } catch {
      // 历史加载失败不阻塞主编辑体验。
    }
  };

  /**
   * 持久化并追加一条 AI 导演对话消息到当前项目流
   */
  const appendDirectorMessageToStore = async (input: {
    projectId: string;
    role: 'user' | 'assistant';
    content: string;
    reasoning?: string;
    versionLabel?: string;
    versionTitle?: string;
    sceneSnapshot?: MusicVisualScene | null;
    shaderStatus?: MusicDirectorShaderStatus;
    modelName?: string;
  }): Promise<MusicDirectorMessage> => {
    const api = window.electronAPI?.musicVisual;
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
      createdAt: Date.now(),
    };
    if (inputs.activeProject.value?.id === input.projectId) {
      directorMessages.value = [...directorMessages.value, fallback];
    }
    return fallback;
  };

  /**
   * 将 AI 导演返回的结构化场景补丁合并到当前场景快照，并清理非 custom 模式下的旧自定义着色器
   */
  const mergeDirectorPatchIntoScene = (
    base: MusicVisualScene,
    patch: MusicDirectorScenePatch,
    prompt: string
  ): MusicVisualScene => {
    const nextShaderId = patch.shaderId ?? base.shaderId;
    const nextCustomShader =
      nextShaderId === 'custom' ? (patch.customFragmentShader ?? base.customFragmentShader) : undefined;

    return {
      ...inputs.cloneSceneDraft(base),
      shaderId: nextShaderId,
      ...(nextCustomShader ? { customFragmentShader: nextCustomShader } : {}),
      palette: {
        ...base.palette,
        ...(patch.palette ?? {}),
      },
      intensity: patch.intensity ?? base.intensity,
      speed: patch.speed ?? base.speed,
      foregroundMode: patch.foregroundMode ?? base.foregroundMode,
      lyricStyle: patch.lyricStyle ?? base.lyricStyle,
      moodPrompt: prompt.trim() || base.moodPrompt,
    };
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
   * 构造发往 AI 导演的当前曲目轻量化上下文
   */
  const buildAgentAudioContext = (): AgentMusicAudioContext => {
    const lyricSnippet = inputs.liveLyrics.value
      .slice(0, 4)
      .map((line) => line.text)
      .join(' / ');

    return {
      trackTitle: inputs.liveTrackTitle.value || inputs.activeProject.value?.name || '未命名音乐视效',
      artist: inputs.liveArtist.value,
      durationSec: inputs.analyzedDurationSec.value || inputs.activeProject.value?.audio?.durationSec || 180,
      bpm: inputs.analyzedBpm.value || 120,
      enable8D: inputs.liveEnable8D.value,
      ...(lyricSnippet ? { lyricSnippet } : {}),
    };
  };

  /**
   * 执行一轮真实流式 AI 视觉导演调用，包含自定义 GLSL 编译自检与最多 2 次静默自愈修复闭环
   */
  const executeDirectorPrompt = async (prompt: string, modelId: string | null): Promise<void> => {
    const current = inputs.activeProject.value;
    const trimmedPrompt = prompt.trim();
    if (!current || !trimmedPrompt || isDirectorGenerating.value) {
      return;
    }

    const projectId = current.id;
    const sessionSeq = ++directorSessionSeq;
    directorErrorMessage.value = '';
    directorErrorNeedsModelConfig.value = false;

    // 先持久化用户指令到对话流与 SQLite。
    await appendDirectorMessageToStore({
      projectId,
      role: 'user',
      content: trimmedPrompt,
    });

    const historyPayload: AgentChatHistoryTurn[] = directorMessages.value.slice(-9, -1).map((item) => ({
      role: item.role,
      content: item.content,
    }));

    isDirectorGenerating.value = true;
    directorStreamingStatus.value = '正在连接 AI 视觉导演进程…';
    directorStreamingReasoning.value = '';
    directorStreamingText.value = '';

    const requestId = `dir-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    activeDirectorRequestId = requestId;

    try {
      const outcome = await runAgentMusicRequest(
        {
          type: 'music-direct',
          requestId,
          modelId,
          prompt: trimmedPrompt,
          history: historyPayload,
          currentScene: inputs.cloneSceneDraft(inputs.liveScene.value),
          audioContext: buildAgentAudioContext(),
        },
        {
          onStatus: (message) => {
            if (sessionSeq === directorSessionSeq) {
              directorStreamingStatus.value = message;
            }
          },
          onReasoningDelta: (chunk) => {
            if (sessionSeq === directorSessionSeq) {
              directorStreamingReasoning.value += chunk;
            }
          },
          onTextDelta: (chunk) => {
            if (sessionSeq === directorSessionSeq) {
              directorStreamingText.value += chunk;
            }
          },
        }
      );

      if (sessionSeq !== directorSessionSeq || inputs.activeProject.value?.id !== projectId) {
        return;
      }

      if (outcome.aborted) {
        directorErrorMessage.value = '已停止本次生成。';
        return;
      }

      const baseSceneSnapshot = inputs.cloneSceneDraft(inputs.liveScene.value);
      let finalScene: MusicVisualScene | null = null;
      let shaderStatus: MusicDirectorShaderStatus = 'none';
      let replyContent = outcome.replyText || directorStreamingText.value.trim();

      if (outcome.patch) {
        const candidateScene = mergeDirectorPatchIntoScene(baseSceneSnapshot, outcome.patch, trimmedPrompt);
        shaderStatus = candidateScene.shaderId === 'custom' ? 'custom-ok' : 'builtin';

        // 自定义 WebGL2 着色器编译自检与静默自动修复闭环（绝不黑屏）
        if (candidateScene.shaderId === 'custom' && candidateScene.customFragmentShader && inputs.stageEngine) {
          directorStreamingStatus.value = '正在执行 WebGL2 着色器编译自检…';
          let activeShaderSource = candidateScene.customFragmentShader;
          let compileResult = inputs.stageEngine.compileCustomShader(activeShaderSource);

          if (!compileResult.ok) {
            let repairedSuccess = false;
            for (let attempt = 1; attempt <= MAX_GLSL_REPAIR_ATTEMPTS; attempt += 1) {
              if (sessionSeq !== directorSessionSeq) {
                return;
              }
              const repairRequestId = `dir-repair-${Date.now()}-${attempt}`;
              activeDirectorRequestId = repairRequestId;
              directorStreamingStatus.value = `着色器编译异常，正在静默自动修复（第 ${attempt}/${MAX_GLSL_REPAIR_ATTEMPTS} 次）…`;

              const repairOutcome = await runAgentMusicRequest(
                {
                  type: 'music-repair',
                  requestId: repairRequestId,
                  modelId,
                  originalPrompt: trimmedPrompt,
                  failedShader: activeShaderSource,
                  compileError: compileResult.error ?? 'WebGL2 着色器编译失败。',
                  attempt,
                  currentScene: baseSceneSnapshot,
                },
                {
                  onStatus: (message) => {
                    if (sessionSeq === directorSessionSeq) {
                      directorStreamingStatus.value = message;
                    }
                  },
                }
              );

              if (repairOutcome.aborted || sessionSeq !== directorSessionSeq) {
                directorErrorMessage.value = '已停止着色器自动修复。';
                return;
              }

              const candidateRepaired = repairOutcome.patch?.customFragmentShader;
              if (!candidateRepaired) {
                continue;
              }
              activeShaderSource = candidateRepaired;
              compileResult = inputs.stageEngine.compileCustomShader(activeShaderSource);
              if (compileResult.ok) {
                candidateScene.customFragmentShader = activeShaderSource;
                shaderStatus = 'custom-repaired';
                repairedSuccess = true;
                break;
              }
            }

            if (!repairedSuccess) {
              // 修复上限后兜底保留上一个可用着色器，仅应用安全配色与前景参数，确保零黑屏。
              candidateScene.shaderId = baseSceneSnapshot.shaderId;
              if (baseSceneSnapshot.customFragmentShader) {
                candidateScene.customFragmentShader = baseSceneSnapshot.customFragmentShader;
              } else {
                delete candidateScene.customFragmentShader;
              }
              shaderStatus = 'custom-fallback';
              replyContent =
                `${replyContent}\n\n（自定义着色器经 ${MAX_GLSL_REPAIR_ATTEMPTS} 次自动修复仍未通过 WebGL2 校验，已安全保留原有背景并仅应用配色与律动调整。）`.trim();
            }
          }
        }

        finalScene = candidateScene;
        inputs.liveScene.value = inputs.cloneSceneDraft(candidateScene);
        if (inputs.hasActiveStoryboard.value) {
          const segName = inputs.activeStoryboardSection.value?.label ?? '当前段落';
          inputs.directorBaseFeedback.value = `已按本轮导演指令更新「项目基准」；当前画面由分镜「${segName}」接管，暂停分镜即可预览基准场景。`;
        } else {
          inputs.directorBaseFeedback.value = '';
        }
        const transitionStyle: MusicTransitionStyle =
          candidateScene.shaderId === 'custom' || candidateScene.shaderId !== baseSceneSnapshot.shaderId
            ? 'beat-flash'
            : 'crossfade';
        inputs.startShaderTransition(baseSceneSnapshot, transitionStyle);

        await inputs.commitProjectPatchNow({
          scene: candidateScene,
          coverDataUrl: renderSceneThumbnail(candidateScene, 480, 300),
          lastModelId: modelId ?? inputs.activeProject.value?.lastModelId ?? null,
        });
      }

      const existingVersionCount = directorMessages.value.filter((item) => item.sceneSnapshot !== null).length;
      const versionLabel = finalScene ? `V${existingVersionCount + 1}` : '';
      const versionTitle = finalScene
        ? outcome.patch?.summary ||
          (finalScene.shaderId === 'custom' ? 'AI 自定义 WebGL2 场景' : trimmedPrompt.slice(0, 16))
        : '';

      const savedAiMsg = await appendDirectorMessageToStore({
        projectId,
        role: 'assistant',
        content: replyContent || '已完成本轮视觉导演编排。',
        reasoning: directorStreamingReasoning.value.trim(),
        versionLabel,
        versionTitle,
        sceneSnapshot: finalScene,
        shaderStatus,
        modelName: outcome.modelName,
      });

      if (finalScene) {
        activeVersionId.value = savedAiMsg.id;
      }
    } catch (error) {
      if (sessionSeq !== directorSessionSeq) {
        return;
      }
      if (error instanceof AgentRequestError && (error.code === 'NO_MODEL' || error.code === 'AUTH_ERROR')) {
        directorErrorNeedsModelConfig.value = true;
        if (error.code === 'NO_MODEL') {
          pendingDirectorAfterSettings = { projectId, prompt: trimmedPrompt, modelId };
          inputs.openSettings('models');
        }
      }
      directorErrorMessage.value = error instanceof Error ? error.message : 'AI 视觉导演调用失败，请稍后重试。';
    } finally {
      if (sessionSeq === directorSessionSeq) {
        isDirectorGenerating.value = false;
        activeDirectorRequestId = '';
        directorStreamingStatus.value = '';
        directorStreamingReasoning.value = '';
        directorStreamingText.value = '';
      }
    }
  };

  /**
   * 响应左侧 AI 视觉导演发送指令：优先导入附带音频，再执行 BYOK 拦截校验并启动流式导演
   */
  const handleDirectorSubmit = async (payload: ComposerSubmitPayload): Promise<void> => {
    const current = inputs.activeProject.value;
    if (!current) {
      return;
    }

    const firstAudio = payload.attachments[0];
    if (firstAudio?.file) {
      await inputs.importAudioFileToStudio(firstAudio.file);
    }

    const trimmedPrompt = payload.prompt.trim();
    if (!trimmedPrompt) {
      return;
    }

    await inputs.loadModels(true).catch(() => undefined);
    if (inputs.activeProject.value?.id !== current.id) return;
    const preferredModelId = payload.modelId ?? inputs.activeModel.value?.id ?? null;
    const readyModel = resolveReadyModelProfile(preferredModelId);

    if (!readyModel) {
      // PRD BYOK 零打扰红线：仅在发送指令时当场拦截并打开「设置 → 模型」，配置完成后自动续发。
      pendingDirectorAfterSettings = { projectId: current.id, prompt: trimmedPrompt, modelId: preferredModelId };
      directorErrorNeedsModelConfig.value = true;
      directorErrorMessage.value =
        '请先配置一个可用的本地 AI 模型（如 DeepSeek 或 Ollama），保存关闭后将自动续发刚才指令。';
      inputs.openSettings('models');
      return;
    }

    await executeDirectorPrompt(trimmedPrompt, readyModel.id);
  };

  /**
   * 主动中止当前进行中的 AI 视觉导演流式生成
   */
  const handleStopDirector = (): void => {
    if (activeDirectorRequestId) {
      cancelAgentRequest(activeDirectorRequestId);
    }
  };

  /**
   * 一键恢复历史对话中的某一个场景版本快照，实时更新画布并持久化到 SQLite
   */
  const handleRestoreVersion = async (message: MusicDirectorMessage): Promise<void> => {
    if (!message.sceneSnapshot || isDirectorGenerating.value) {
      return;
    }

    const prevScene = inputs.cloneSceneDraft(inputs.liveScene.value);
    const restored = inputs.cloneSceneDraft(message.sceneSnapshot);
    // 若当前整曲分镜正在启用而历史快照尚未编排分镜，保留现有分镜层，让恢复历史版本明确作用于「项目基准层」。
    if (prevScene.storyboard?.enabled && !restored.storyboard?.enabled) {
      restored.storyboard = inputs.cloneSceneDraft(prevScene).storyboard;
    }
    inputs.liveScene.value = restored;
    activeVersionId.value = message.id;
    if (restored.storyboard?.enabled && restored.storyboard.sections.length > 0) {
      const segName = inputs.activeStoryboardSection.value?.label ?? '当前段落';
      const verLabel = message.versionTitle || message.versionLabel || '历史版本';
      inputs.directorBaseFeedback.value = `已将「项目基准」恢复为「${verLabel}」；当前时间点仍由分镜「${segName}」接管，可随时暂停分镜对比基准。`;
    } else {
      inputs.directorBaseFeedback.value = '';
    }
    void inputs.syncCoverImageCache(restored.cover?.enabled ? restored.cover.dataUrl : '');
    inputs.startShaderTransition(prevScene, 'crossfade');

    await inputs.commitProjectPatchNow({
      scene: restored,
      coverDataUrl: renderSceneThumbnail(restored, 480, 300),
    });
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
        await window.electronAPI?.musicVisual?.clearDirectorMessages?.(current.id);
        directorMessages.value = [];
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
    const requestId = activeDirectorRequestId;
    activeDirectorRequestId = '';
    directorSessionSeq += 1;
    pendingDirectorAfterSettings = null;
    isDirectorGenerating.value = false;
    directorStreamingStatus.value = '';
    directorStreamingReasoning.value = '';
    directorStreamingText.value = '';
    if (requestId) cancelAgentRequest(requestId);
  };

  watch(inputs.isSettingsOpen, async (open) => {
    const stashed = pendingDirectorAfterSettings;
    if (open || !stashed) return;
    pendingDirectorAfterSettings = null;
    const session = directorSessionSeq;
    await inputs.loadModels(true).catch(() => undefined);
    if (session !== directorSessionSeq || inputs.activeProject.value?.id !== stashed.projectId) return;

    const readyModel = resolveReadyModelProfile(stashed.modelId);
    if (!readyModel) return;
    directorErrorMessage.value = '';
    directorErrorNeedsModelConfig.value = false;
    await executeDirectorPrompt(stashed.prompt, readyModel.id);
  });

  onScopeDispose(resetDirectorSession);

  return {
    directorMessages,
    activeVersionId,
    isDirectorGenerating,
    directorStreamingStatus,
    directorStreamingReasoning,
    directorStreamingText,
    directorErrorMessage,
    directorErrorNeedsModelConfig,
    resetDirectorSession,
    loadDirectorHistoryForProject,
    resolveReadyModelProfile,
    buildAgentAudioContext,
    handleDirectorSubmit,
    handleStopDirector,
    handleRestoreVersion,
    handleClearDirectorHistory,
    handleOpenModelSettings,
  };
};
