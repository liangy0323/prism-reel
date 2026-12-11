import type { AgentClientMessage, DirectorProgressStage } from '@prism-reel/shared';
import type { AgentMessagePort, AgentStudioContext, LlmChatMessage } from '@/types';
import {
  buildCoverPlacementMessages,
  buildStudioReflectionMessages,
  buildMusicDirectorSystemPrompt,
  cleanDirectorPresetLabels,
  splitDirectorProse,
  buildMusicDirectorUserPrompt,
  buildStoryboardPlanMessages,
  parseCoverPlacementAdvice,
  parseDirectorCompletion,
  parseStoryboardPlanCompletion,
} from '../modules/director-prompt';
import { createDirectorFenceReader } from '../modules/director-fences';
import { LlmStreamError, streamLlmCompletion } from '../modules/llm-stream';

/**
 * 创建音乐视效导演处理器，保留场景编排、GLSL 修复、封面择位和情绪分镜的请求协议。
 *
 * @param context 由工作进程提供的内部凭据读取和请求取消能力。
 * @returns 识别音乐视效指令的分发函数。识别成功时返回 true。
 */
export const createMusicVisualAgentHandler = (context: AgentStudioContext) => {
  /**
   * 执行一轮音乐视效 AI 导演流式编排（或自定义 GLSL 编译报错后的静默自愈修复）
   */
  const runMusicDirectorTurn = async (
    port: AgentMessagePort,
    message: Extract<AgentClientMessage, { type: 'music-direct' | 'studio-reflect' }>
  ): Promise<void> => {
    const { requestId } = message;
    const controller = context.startRequest(requestId);

    try {
      const credentials = await context.requestModelCredentials(message.modelId);
      controller.signal.throwIfAborted();
      if (!credentials) {
        port.postMessage({
          type: 'error',
          requestId,
          code: 'NO_MODEL',
          message: '尚未配置可用的本地 AI 模型，请先在「设置 → 模型」中配置 DeepSeek / 通义千问 / Ollama 等模型。',
        });
        return;
      }

      if (credentials.provider !== 'ollama' && !credentials.apiKey) {
        port.postMessage({
          type: 'error',
          requestId,
          code: 'NO_MODEL',
          message: `模型「${credentials.name}」尚未填写 API Key，请在「设置 → 模型」中补充后重试。`,
        });
        return;
      }

      let currentStage: DirectorProgressStage | undefined;
      const enterStage = (stage: DirectorProgressStage, label: string): void => {
        if (stage === currentStage) return;
        currentStage = stage;
        port.postMessage({ type: 'status', requestId, stage, modelName: credentials.name, message: label });
      };
      if (message.type === 'studio-reflect') {
        enterStage('reflecting', message.kind === 'code-compile' ? '正在修复着色器编译错误…' : '正在修正导演动作…');
      } else {
        enterStage('thinking', `已连接 ${credentials.name}，正在构思视觉方案…`);
      }

      let llmMessages: LlmChatMessage[];
      if (message.type === 'studio-reflect') {
        llmMessages = buildStudioReflectionMessages(message);
      } else {
        const recentHistory: LlmChatMessage[] = message.history.slice(-8).map((item) => ({
          role: item.role,
          content: item.content,
        }));
        llmMessages = [
          { role: 'system', content: buildMusicDirectorSystemPrompt() },
          ...recentHistory,
          {
            role: 'user',
            content: buildMusicDirectorUserPrompt(
              message.prompt,
              message.currentScene,
              message.audioContext,
              message.projectAssets,
              message.attachedImageAssetIds,
              message.imageObservation,
              message.storyboardContext
            ),
          },
        ];
      }

      let proseSuffix = '';
      const streamProse = (chunk: string): void => {
        if (!chunk) return;
        if (chunk.trim()) enterStage('streaming-prose', '正在生成导演回复…');
        port.postMessage({ type: 'text-delta', requestId, chunk });
      };
      const reader = createDirectorFenceReader({
        prose: (chunk) => {
          const [visible, suffix] = splitDirectorProse(proseSuffix + chunk);
          proseSuffix = suffix;
          streamProse(visible);
        },
        start: (name) => {
          if (name === 'glsl') enterStage('authoring-shader', '正在编写 WebGL2 着色器…');
          else if (name === 'scene-3d') enterStage('authoring-3d', '正在构建 3D 舞台场景与材质…');
          else enterStage('planning-actions', '正在编排导演动作…');
        },
      });

      const rawCompletion = await streamLlmCompletion(
        credentials,
        llmMessages,
        {
          onTextDelta: (chunk) => {
            if (message.type === 'music-direct') {
              reader.push(chunk);
            }
          },
          onReasoningDelta: (chunk) => {
            if (message.type === 'music-direct') {
              enterStage('thinking', '正在构思视觉方案…');
              port.postMessage({ type: 'reasoning-delta', requestId, chunk });
            }
          },
        },
        controller.signal
      );

      reader.finish();
      streamProse(cleanDirectorPresetLabels(proseSuffix));
      const parsed = parseDirectorCompletion(rawCompletion, message.currentScene.shaderId);
      port.postMessage({
        type: 'music-result',
        requestId,
        ...parsed,
        modelName: credentials.name,
      });
      port.postMessage({
        type: 'done',
        requestId,
      });
    } catch (error) {
      if (controller.signal.aborted || (error instanceof LlmStreamError && error.code === 'ABORTED')) {
        port.postMessage({
          type: 'done',
          requestId,
          aborted: true,
        });
        return;
      }

      const code = error instanceof LlmStreamError ? error.code : 'UNKNOWN';
      port.postMessage({
        type: 'error',
        requestId,
        code,
        message: error instanceof Error ? error.message : 'AI 视觉导演执行失败，请稍后重试。',
      });
    } finally {
      context.finishRequest(requestId, controller);
    }
  };

  /**
   * 执行一次轻量化 AI 封面构图智能择位与意境词提炼（未配置模型时静默返回 NO_MODEL，渲染端平滑降级）
   */
  const runMusicCoverAdviceTurn = async (
    port: AgentMessagePort,
    message: Extract<AgentClientMessage, { type: 'music-cover-advise' }>
  ): Promise<void> => {
    const { requestId } = message;
    const controller = context.startRequest(requestId);

    try {
      const credentials = await context.requestModelCredentials(message.modelId);
      if (!credentials || (credentials.provider !== 'ollama' && !credentials.apiKey)) {
        port.postMessage({
          type: 'error',
          requestId,
          code: 'NO_MODEL',
          message: '未配置可用模型，将使用离线构图引擎。',
        });
        return;
      }

      const llmMessages = buildCoverPlacementMessages(
        message.currentScene,
        message.audioContext,
        message.hasLyrics,
        message.compositionMetrics
      );

      const rawCompletion = await streamLlmCompletion(
        credentials,
        llmMessages,
        { onTextDelta: () => undefined },
        controller.signal
      );
      const advice = parseCoverPlacementAdvice(rawCompletion);
      if (!advice) {
        port.postMessage({
          type: 'error',
          requestId,
          code: 'UNKNOWN',
          message: '模型未返回标准构图择位结构，已切回离线构图引擎。',
        });
        return;
      }

      port.postMessage({
        type: 'music-cover-advice',
        requestId,
        advice,
        modelName: credentials.name,
      });
      port.postMessage({
        type: 'done',
        requestId,
      });
    } catch (error) {
      if (controller.signal.aborted || (error instanceof LlmStreamError && error.code === 'ABORTED')) {
        port.postMessage({ type: 'done', requestId, aborted: true });
        return;
      }
      const code = error instanceof LlmStreamError ? error.code : 'UNKNOWN';
      port.postMessage({
        type: 'error',
        requestId,
        code,
        message: error instanceof Error ? error.message : 'AI 构图择位暂不可用。',
      });
    } finally {
      context.finishRequest(requestId, controller);
    }
  };

  /**
   * 执行一次整曲情绪分镜 AI 导演编排（未配置模型时静默返回 NO_MODEL，渲染端无缝切回离线能量节拍导演）
   */
  const runMusicStoryboardPlanTurn = async (
    port: AgentMessagePort,
    message: Extract<AgentClientMessage, { type: 'music-storyboard-plan' }>
  ): Promise<void> => {
    const { requestId } = message;
    const controller = context.startRequest(requestId);

    try {
      const credentials = await context.requestModelCredentials(message.modelId);
      if (!credentials || (credentials.provider !== 'ollama' && !credentials.apiKey)) {
        port.postMessage({
          type: 'error',
          requestId,
          code: 'NO_MODEL',
          message: '未配置可用模型，将使用离线能量节拍导演编排分镜。',
        });
        return;
      }

      const storyboardMode =
        message.storyboardMode && message.storyboardMode !== 'preset-mix'
          ? message.storyboardMode
          : message.currentScene.shaderId === 'image-backdrop'
            ? 'image-cinema'
            : message.currentScene.shaderId === 'custom-3d'
              ? 'song-custom-3d'
              : 'song-custom';
      const request = { ...message, storyboardMode } as const;
      const llmMessages = buildStoryboardPlanMessages(
        message.currentScene,
        message.audioContext,
        message.detectedSections,
        request
      );

      const rawCompletion = await streamLlmCompletion(
        credentials,
        llmMessages,
        { onTextDelta: () => undefined },
        controller.signal
      );

      const storyboard = parseStoryboardPlanCompletion(
        rawCompletion,
        message.detectedSections,
        request.currentScene.lyricStyle === 'hidden',
        message
      );
      if (!storyboard) {
        port.postMessage({
          type: 'error',
          requestId,
          code: 'UNKNOWN',
          message: '模型未返回标准整曲分镜结构，已切回离线能量节拍导演。',
        });
        return;
      }

      port.postMessage({
        type: 'music-storyboard-result',
        requestId,
        storyboard,
        modelName: credentials.name,
      });
      port.postMessage({
        type: 'done',
        requestId,
      });
    } catch (error) {
      if (controller.signal.aborted || (error instanceof LlmStreamError && error.code === 'ABORTED')) {
        port.postMessage({ type: 'done', requestId, aborted: true });
        return;
      }
      const code = error instanceof LlmStreamError ? error.code : 'UNKNOWN';
      port.postMessage({
        type: 'error',
        requestId,
        code,
        message: error instanceof Error ? error.message : 'AI 整曲分镜导演暂不可用。',
      });
    } finally {
      context.finishRequest(requestId, controller);
    }
  };

  return (port: AgentMessagePort, message: AgentClientMessage): boolean => {
    switch (message.type) {
      case 'studio-reflect':
        if (message.studioId !== 'music-visual') return false;
        void runMusicDirectorTurn(port, message);
        return true;
      case 'music-direct':
        void runMusicDirectorTurn(port, message);
        return true;
      case 'music-cover-advise':
        void runMusicCoverAdviceTurn(port, message);
        return true;
      case 'music-storyboard-plan':
        void runMusicStoryboardPlanTurn(port, message);
        return true;
      default:
        return false;
    }
  };
};
