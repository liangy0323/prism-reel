import type { AgentClientMessage, ScenePatch } from '@prism-reel/shared';

import { AGENT_VERSION } from '@/constants';
import type { AgentMessagePort, AgentWorkerProcess, ResolvedModelCredentials } from '@/types';

import {
  buildCoverPlacementMessages,
  buildGlslRepairMessages,
  buildMusicDirectorSystemPrompt,
  buildMusicDirectorUserPrompt,
  buildStoryboardPlanMessages,
  parseCoverPlacementAdvice,
  parseDirectorCompletion,
  parseStoryboardPlanCompletion,
} from './modules/director-prompt';
import type { LlmChatMessage } from './modules/director-prompt';
import { LlmStreamError, streamLlmCompletion } from './modules/llm-stream';

/**
 * 通过 Electron 注入的父端口接收初始化消息与凭据解析回执，保持纯 Node 运行时零 electron 依赖。
 */
const parentPort = (process as unknown as AgentWorkerProcess).parentPort;

let activePort: AgentMessagePort | null = null;
let credentialSeq = 0;

const pendingCredentialLookups = new Map<
  string,
  {
    resolve: (creds: ResolvedModelCredentials | null) => void;
    timer: ReturnType<typeof setTimeout>;
  }
>();

const activeAbortControllers = new Map<string, AbortController>();

/**
 * 通过主进程私有父端口按需索取解密模型凭据（凭据仅存当前工作进程内存，绝不回传渲染端）
 */
const requestModelCredentials = (modelId: string | null): Promise<ResolvedModelCredentials | null> => {
  if (!parentPort) {
    return Promise.resolve(null);
  }

  credentialSeq += 1;
  const lookupId = `cred-${Date.now()}-${credentialSeq}`;

  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      pendingCredentialLookups.delete(lookupId);
      resolve(null);
    }, 5_000);

    pendingCredentialLookups.set(lookupId, { resolve, timer });
    parentPort.postMessage({
      type: 'resolve-credentials',
      lookupId,
      modelId,
    });
  });
};

/**
 * 创建代码块屏蔽流式转发器：仅将前置中文创意说明实时流向聊天气泡，遇到 ``` 代码块后切换为进度状态提示
 */
const createProseStreamFilter = (port: AgentMessagePort, requestId: string) => {
  let accumulated = '';
  let emittedLength = 0;
  let insideFence = false;
  let announcedSceneJson = false;
  let announcedGlsl = false;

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
  const controller = new AbortController();
  activeAbortControllers.set(requestId, controller);

  try {
    const credentials = await requestModelCredentials(message.modelId);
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
          content: buildMusicDirectorUserPrompt(message.prompt, message.currentScene, message.audioContext),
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
    if (activeAbortControllers.get(requestId) === controller) {
      activeAbortControllers.delete(requestId);
    }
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
  const controller = new AbortController();
  activeAbortControllers.set(requestId, controller);

  try {
    const credentials = await requestModelCredentials(message.modelId);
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
    if (activeAbortControllers.get(requestId) === controller) {
      activeAbortControllers.delete(requestId);
    }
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
  const controller = new AbortController();
  activeAbortControllers.set(requestId, controller);

  try {
    const credentials = await requestModelCredentials(message.modelId);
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
    if (activeAbortControllers.get(requestId) === controller) {
      activeAbortControllers.delete(requestId);
    }
  }
};

/**
 * 通过直连端口分发心跳、中止请求与音乐视效 AI 视觉导演指令
 *
 * @param port 用于向当前渲染进程回复的直连端口。
 * @param message 渲染进程发来的命令。
 */
const handleClientMessage = (port: AgentMessagePort, message: AgentClientMessage): void => {
  if (message.type === 'ping') {
    port.postMessage({
      type: 'pong',
      timestamp: Date.now(),
      agentVersion: AGENT_VERSION,
    });
    return;
  }

  if (message.type === 'cancel') {
    const controller = activeAbortControllers.get(message.requestId);
    controller?.abort();
    return;
  }

  if (message.type === 'music-direct' || message.type === 'music-repair') {
    void runMusicDirectorTurn(port, message);
    return;
  }

  if (message.type === 'music-cover-advise') {
    void runMusicCoverAdviceTurn(port, message);
    return;
  }

  if (message.type === 'music-storyboard-plan') {
    void runMusicStoryboardPlanTurn(port, message);
    return;
  }

  if (message.type === 'direct') {
    port.postMessage({
      type: 'text-delta',
      requestId: message.requestId,
      chunk: `[PrismReel Director] 已收到指令：「${message.prompt}」，正在应用示例场景补丁。`,
    });

    const patch: ScenePatch = {
      title: message.prompt.trim().slice(0, 28) || message.currentScene.title,
      palette: {
        c1: '#ff512f',
        c2: '#f59e0b',
        c3: '#ec4899',
      },
    };

    port.postMessage({
      type: 'scene-patch',
      requestId: message.requestId,
      patch,
    });
    port.postMessage({
      type: 'done',
      requestId: message.requestId,
    });
  }
};

if (parentPort) {
  parentPort.on('message', (event) => {
    const data = event.data;

    // 1. 接收主进程返回的解密模型凭据
    if (data?.type === 'credentials-resolved') {
      const pending = pendingCredentialLookups.get(data.lookupId);
      if (pending) {
        clearTimeout(pending.timer);
        pendingCredentialLookups.delete(data.lookupId);
        pending.resolve(data.credentials);
      }
      return;
    }

    // 2. 接收主进程移交的渲染端直连 MessagePort
    const port = event.ports?.[0];
    if (!port) return;

    // 渲染端刷新或重连时关闭旧端口并中断挂起请求，防止残留无效监听。
    for (const controller of activeAbortControllers.values()) {
      controller.abort();
    }
    activeAbortControllers.clear();
    activePort?.close?.();
    activePort = port;

    port.start();
    port.on('message', (msgEvent) => {
      try {
        handleClientMessage(port, msgEvent.data);
      } catch (error) {
        port.postMessage({
          type: 'error',
          message: error instanceof Error ? error.message : String(error),
        });
      }
    });
  });
}
