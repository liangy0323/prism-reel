import type { AgentClientMessage } from '@prism-reel/shared';
import type { AgentMessagePort, AgentStudioContext } from '@/types';
import {
  buildCoverPlacementMessages,
  buildGlslRepairMessages,
  buildMusicDirectorSystemPrompt,
  buildMusicDirectorUserPrompt,
  buildStoryboardPlanMessages,
  parseCoverPlacementAdvice,
  parseDirectorCompletion,
  parseStoryboardPlanCompletion,
} from '../modules/director-prompt';
import type { LlmChatMessage } from '../modules/director-prompt';
import { LlmStreamError, streamLlmCompletion } from '../modules/llm-stream';

/**
 * 创建音乐视效导演处理器，保留场景编排、GLSL 修复、封面择位和情绪分镜的请求协议。
 *
 * @param context 由工作进程提供的内部凭据读取和请求取消能力。
 * @returns 识别音乐视效指令的分发函数。识别成功时返回 true。
 */
export const createMusicVisualAgentHandler = (context: AgentStudioContext) => {
  /**
   * 创建代码块屏蔽流式转发器：仅将前置中文创意说明实时流向聊天气泡，遇到 ``` 代码块后切换为进度状态提示
   */
  const createProseStreamFilter = (port: AgentMessagePort, requestId: string) => {
    let accumulated = '';
    let emittedLength = 0;
    let insideFence = false;
    let announcedSceneJson = false;
    let announcedGlsl = false;
    let announcedImageSearch = false;

    return (chunk: string): void => {
      accumulated += chunk;

      if (!insideFence) {
        const fenceIndex = accumulated.indexOf('```');
        if (fenceIndex !== -1) {
          const cleanHead = accumulated.slice(emittedLength, fenceIndex);
          if (cleanHead) {
            port.postMessage({ type: 'text-delta', requestId, chunk: cleanHead });
          }
          emittedLength = fenceIndex;
          insideFence = true;
        } else {
          // 末尾保留最多 2 个反引号缓冲，防止跨分片切碎 ``` 标记。
          const safeEnd = accumulated.endsWith('``')
            ? accumulated.length - 2
            : accumulated.endsWith('`')
              ? accumulated.length - 1
              : accumulated.length;
          if (safeEnd > emittedLength) {
            port.postMessage({
              type: 'text-delta',
              requestId,
              chunk: accumulated.slice(emittedLength, safeEnd),
            });
            emittedLength = safeEnd;
          }
          return;
        }
      }

      if (!announcedGlsl && /```(?:glsl|frag|fragment|shader)/i.test(accumulated)) {
        announcedGlsl = true;
        port.postMessage({
          type: 'status',
          requestId,
          message: '正在编写自定义 WebGL2 GLSL 300 es 着色器…',
        });
      } else if (!announcedImageSearch && /```image-search/i.test(accumulated)) {
        announcedImageSearch = true;
        port.postMessage({
          type: 'status',
          requestId,
          message: '正在整理适合当前曲目的意境配图关键词…',
        });
      } else if (!announcedSceneJson && /```(?:scene-json|json)/i.test(accumulated)) {
        announcedSceneJson = true;
        port.postMessage({
          type: 'status',
          requestId,
          message: '正在编排舞台色板、前景主体与律动参数…',
        });
      }
    };
  };

  /**
   * 执行一轮音乐视效 AI 导演流式编排（或自定义 GLSL 编译报错后的静默自愈修复）
   */
  const runMusicDirectorTurn = async (
    port: AgentMessagePort,
    message: Extract<AgentClientMessage, { type: 'music-direct' | 'music-repair' }>
  ): Promise<void> => {
    const { requestId } = message;
    const controller = context.startRequest(requestId);

    try {
      const credentials = await context.requestModelCredentials(message.modelId);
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

      port.postMessage({
        type: 'status',
        requestId,
        modelName: credentials.name,
        message:
          message.type === 'music-repair'
            ? `正在静默修复着色器编译错误（第 ${message.attempt} 次）…`
            : `已连接 ${credentials.name}，正在构思视觉方案…`,
      });

      let llmMessages: LlmChatMessage[];
      if (message.type === 'music-repair') {
        llmMessages = buildGlslRepairMessages(
          message.originalPrompt,
          message.failedShader,
          message.compileError,
          message.currentScene
        );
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
              message.attachedImageAssetIds
            ),
          },
        ];
      }

      const forwardProseDelta = createProseStreamFilter(port, requestId);

      const rawCompletion = await streamLlmCompletion(
        credentials,
        llmMessages,
        {
          onTextDelta: (chunk) => {
            if (message.type === 'music-direct') {
              forwardProseDelta(chunk);
            }
          },
          onReasoningDelta: (chunk) => {
            if (message.type === 'music-direct') {
              port.postMessage({ type: 'reasoning-delta', requestId, chunk });
            }
          },
        },
        controller.signal
      );

      const parsed = parseDirectorCompletion(rawCompletion);
      port.postMessage({
        type: 'music-result',
        requestId,
        replyText: parsed.replyText,
        patch: parsed.patch,
        modelName: credentials.name,
        ...(parsed.suggestedImageQuery ? { suggestedImageQuery: parsed.suggestedImageQuery } : {}),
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

      const llmMessages = buildStoryboardPlanMessages(
        message.currentScene,
        message.audioContext,
        message.detectedSections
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
        message.currentScene.lyricStyle === 'hidden'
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
      case 'music-direct':
      case 'music-repair':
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
