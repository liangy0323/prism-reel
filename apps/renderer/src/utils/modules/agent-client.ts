import { IPC_CHANNELS, PORT_BRIDGE_TAG } from '@prism-reel/shared';
import type {
  AgentClientMessage,
  AgentServerMessage,
  MusicCoverPlacementAdvice,
  MusicDirectorScenePatch,
  MusicVisualStoryboard,
  PortBridgeWindowMessage,
} from '@prism-reel/shared';

import { toIpcPayload } from './ipc';

/**
 * AI 视觉导演单次流式请求的回调集合
 */
export interface AgentMusicRequestHandlers {
  /**
   * 阶段进度提示（如连接模型、编写着色器、自愈修复中）
   */
  onStatus?: (message: string, modelName?: string) => void;

  /**
   * 思考链增量文本（DeepSeek Reasoner 等推理模型）
   */
  onReasoningDelta?: (chunk: string) => void;

  /**
   * 正文增量文本
   */
  onTextDelta?: (chunk: string) => void;

  /**
   * 解析完成的结构化回复与场景补丁
   */
  onResult?: (payload: { replyText: string; patch: MusicDirectorScenePatch | null; modelName: string }) => void;
}

/**
 * AI 视觉导演单次请求最终结果
 */
export interface AgentMusicRequestOutcome {
  /**
   * 是否被用户主动中止
   */
  aborted: boolean;

  /**
   * 清洗后的创意说明文案
   */
  replyText: string;

  /**
   * 解析出的结构化场景补丁；纯对话时为 null
   */
  patch: MusicDirectorScenePatch | null;

  /**
   * 实际执行生成的模型展示名
   */
  modelName: string;
}

/**
 * 带结构化错误码的渲染端导演请求异常
 */
export class AgentRequestError extends Error {
  public readonly code: 'NO_MODEL' | 'AUTH_ERROR' | 'NETWORK_ERROR' | 'ABORTED' | 'UNKNOWN';

  public constructor(
    message: string,
    code: 'NO_MODEL' | 'AUTH_ERROR' | 'NETWORK_ERROR' | 'ABORTED' | 'UNKNOWN' = 'UNKNOWN'
  ) {
    super(message);
    this.name = 'AgentRequestError';
    this.code = code;
  }
}

interface ActiveRequestEntry {
  handlers: AgentMusicRequestHandlers;
  result: { replyText: string; patch: MusicDirectorScenePatch | null; modelName: string };
  resolve: (outcome: AgentMusicRequestOutcome) => void;
  reject: (error: Error) => void;
}

interface ActiveCoverAdviceEntry {
  advice: MusicCoverPlacementAdvice | null;
  resolve: (advice: MusicCoverPlacementAdvice | null) => void;
  timer: ReturnType<typeof setTimeout>;
}

interface ActiveStoryboardPlanEntry {
  storyboard: MusicVisualStoryboard | null;
  resolve: (storyboard: MusicVisualStoryboard | null) => void;
  timer: ReturnType<typeof setTimeout>;
}

let activePort: MessagePort | null = null;
let connectPromise: Promise<MessagePort> | null = null;
const activeRequests = new Map<string, ActiveRequestEntry>();
const activeCoverAdviceRequests = new Map<string, ActiveCoverAdviceEntry>();
const activeStoryboardPlanRequests = new Map<string, ActiveStoryboardPlanEntry>();

/**
 * 将工作进程推送的消息按 `requestId` 路由到对应活跃请求
 */
const handlePortMessage = (event: MessageEvent<AgentServerMessage>): void => {
  const message = event.data;
  if (!message || typeof message !== 'object' || message.type === 'pong') {
    return;
  }

  const requestId = message.requestId;
  if (!requestId) {
    return;
  }

  const coverEntry = activeCoverAdviceRequests.get(requestId);
  if (coverEntry) {
    if (message.type === 'music-cover-advice') {
      coverEntry.advice = message.advice;
      return;
    }
    if (message.type === 'done' || message.type === 'error') {
      clearTimeout(coverEntry.timer);
      activeCoverAdviceRequests.delete(requestId);
      coverEntry.resolve(message.type === 'done' && !message.aborted ? coverEntry.advice : null);
    }
    return;
  }

  const storyboardEntry = activeStoryboardPlanRequests.get(requestId);
  if (storyboardEntry) {
    if (message.type === 'music-storyboard-result') {
      storyboardEntry.storyboard = message.storyboard;
      return;
    }
    if (message.type === 'done' || message.type === 'error') {
      clearTimeout(storyboardEntry.timer);
      activeStoryboardPlanRequests.delete(requestId);
      storyboardEntry.resolve(message.type === 'done' && !message.aborted ? storyboardEntry.storyboard : null);
    }
    return;
  }

  const entry = activeRequests.get(requestId);
  if (!entry) {
    return;
  }

  if (message.type === 'status') {
    entry.handlers.onStatus?.(message.message, message.modelName);
    return;
  }

  if (message.type === 'reasoning-delta') {
    entry.handlers.onReasoningDelta?.(message.chunk);
    return;
  }

  if (message.type === 'text-delta') {
    entry.handlers.onTextDelta?.(message.chunk);
    return;
  }

  if (message.type === 'music-result') {
    entry.result = {
      replyText: message.replyText,
      patch: message.patch,
      modelName: message.modelName,
    };
    entry.handlers.onResult?.(entry.result);
    return;
  }

  if (message.type === 'done') {
    activeRequests.delete(requestId);
    entry.resolve({
      aborted: Boolean(message.aborted),
      replyText: entry.result.replyText,
      patch: entry.result.patch,
      modelName: entry.result.modelName,
    });
    return;
  }

  if (message.type === 'error') {
    activeRequests.delete(requestId);
    entry.reject(new AgentRequestError(message.message, message.code ?? 'UNKNOWN'));
  }
};

/**
 * 懒连接 AI 导演 UtilityProcess 并接收 Preload 移交的直连 MessagePort
 */
export const ensureAgentPort = async (): Promise<MessagePort> => {
  if (activePort) {
    return activePort;
  }
  if (connectPromise) {
    return connectPromise;
  }

  const agentApi = window.electronAPI?.agent;
  if (!agentApi) {
    throw new AgentRequestError('当前运行在纯浏览器预览环境，请在 Electron 桌面端使用 AI 视觉导演。', 'UNKNOWN');
  }

  connectPromise = new Promise<MessagePort>((resolve, reject) => {
    const timer = setTimeout(() => {
      window.removeEventListener('message', onWindowMessage);
      connectPromise = null;
      reject(new AgentRequestError('连接 AI 导演进程超时，请重试。', 'NETWORK_ERROR'));
    }, 8_000);

    const onWindowMessage = (event: MessageEvent<unknown>): void => {
      if (event.source !== window) {
        return;
      }
      const data = event.data as Partial<PortBridgeWindowMessage> | null;
      if (data?.tag !== PORT_BRIDGE_TAG || data?.channel !== IPC_CHANNELS.AGENT_PORT) {
        return;
      }
      const [port] = event.ports;
      if (!port) {
        return;
      }

      clearTimeout(timer);
      window.removeEventListener('message', onWindowMessage);
      activePort = port;
      port.onmessage = handlePortMessage;
      port.start();
      connectPromise = null;
      resolve(port);
    };

    window.addEventListener('message', onWindowMessage);
    void agentApi.connect().catch((error) => {
      clearTimeout(timer);
      window.removeEventListener('message', onWindowMessage);
      connectPromise = null;
      reject(new AgentRequestError(error instanceof Error ? error.message : '启动 AI 导演进程失败。', 'UNKNOWN'));
    });
  });

  return connectPromise;
};

/**
 * 向 AI 导演进程发起单轮音乐视效编排或 GLSL 编译自愈修复请求
 *
 * @param payload 经协议约束的 `music-direct` 或 `music-repair` 请求载荷
 * @param handlers 流式进度与正文分片回调
 */
export const runAgentMusicRequest = async (
  payload: Extract<AgentClientMessage, { type: 'music-direct' | 'music-repair' }>,
  handlers: AgentMusicRequestHandlers = {}
): Promise<AgentMusicRequestOutcome> => {
  const port = await ensureAgentPort();

  return new Promise<AgentMusicRequestOutcome>((resolve, reject) => {
    activeRequests.set(payload.requestId, {
      handlers,
      result: { replyText: '', patch: null, modelName: '' },
      resolve,
      reject,
    });

    try {
      port.postMessage(toIpcPayload(payload));
    } catch (error) {
      activeRequests.delete(payload.requestId);
      reject(new AgentRequestError(error instanceof Error ? error.message : '向 AI 导演发送指令失败。', 'UNKNOWN'));
    }
  });
};

/**
 * 请求 AI 导演进程基于当前 Canvas/WebGL2 实拍亮度分布执行一次轻量化封面择位（未配置模型或超时静默返回 null）
 *
 * @param payload 构图采样与曲目上下文
 * @param timeoutMs 超时毫秒数（默认 9000ms）
 */
export const runAgentCoverAdvice = async (
  payload: Extract<AgentClientMessage, { type: 'music-cover-advise' }>,
  timeoutMs = 9_000
): Promise<MusicCoverPlacementAdvice | null> => {
  try {
    const port = await ensureAgentPort();
    return await new Promise<MusicCoverPlacementAdvice | null>((resolve) => {
      const timer = setTimeout(() => {
        activeCoverAdviceRequests.delete(payload.requestId);
        cancelAgentRequest(payload.requestId);
        resolve(null);
      }, timeoutMs);

      activeCoverAdviceRequests.set(payload.requestId, {
        advice: null,
        resolve,
        timer,
      });

      try {
        port.postMessage(toIpcPayload(payload));
      } catch {
        clearTimeout(timer);
        activeCoverAdviceRequests.delete(payload.requestId);
        resolve(null);
      }
    });
  } catch {
    return null;
  }
};

/**
 * 请求 AI 导演进程基于离线切分出的歌曲能量段落编排整曲多段 MV 分镜剧本（未配置模型或超时静默返回 null）
 *
 * @param payload 曲目氛围与切分段落数组
 * @param timeoutMs 超时毫秒数（默认 14000ms）
 */
export const runAgentStoryboardPlan = async (
  payload: Extract<AgentClientMessage, { type: 'music-storyboard-plan' }>,
  timeoutMs = 14_000
): Promise<MusicVisualStoryboard | null> => {
  try {
    const port = await ensureAgentPort();
    return await new Promise<MusicVisualStoryboard | null>((resolve) => {
      const timer = setTimeout(() => {
        activeStoryboardPlanRequests.delete(payload.requestId);
        cancelAgentRequest(payload.requestId);
        resolve(null);
      }, timeoutMs);

      activeStoryboardPlanRequests.set(payload.requestId, {
        storyboard: null,
        resolve,
        timer,
      });

      try {
        port.postMessage(toIpcPayload(payload));
      } catch {
        clearTimeout(timer);
        activeStoryboardPlanRequests.delete(payload.requestId);
        resolve(null);
      }
    });
  } catch {
    return null;
  }
};

/**
 * 主动中止指定 `requestId` 对应的流式生成任务
 *
 * @param requestId 正在进行中的导演请求 ID
 */
export const cancelAgentRequest = (requestId: string): void => {
  if (!activePort || !requestId) {
    return;
  }
  activePort.postMessage({
    type: 'cancel',
    requestId,
  } satisfies AgentClientMessage);
};
