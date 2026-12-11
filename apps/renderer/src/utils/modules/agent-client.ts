import { IPC_CHANNELS, PORT_BRIDGE_TAG } from '@prism-reel/shared';
import type {
  AgentClientMessage,
  AgentServerMessage,
  MusicCoverPlacementAdvice,
  MusicVisualStoryboard,
  PortBridgeWindowMessage,
} from '@prism-reel/shared';

import type {
  ActiveCoverAdviceEntry,
  ActiveRequestEntry,
  ActiveStoryboardPlanEntry,
  AgentMusicRequestHandlers,
  AgentMusicRequestOutcome,
} from '@/types';

import { toIpcPayload } from './ipc';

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

let activePort: MessagePort | null = null;
let connectPromise: Promise<MessagePort> | null = null;
const activeRequests = new Map<string, ActiveRequestEntry>();
const activeCoverAdviceRequests = new Map<string, ActiveCoverAdviceEntry>();
const activeStoryboardPlanRequests = new Map<string, ActiveStoryboardPlanEntry>();

/**
 * 端口关闭或回包无法反序列化后，立即结束所有等待并允许下次请求重新连接。
 */
const disconnectPort = (port: MessagePort): void => {
  if (activePort !== port) return;
  activePort = null;
  port.onmessage = null;
  port.onmessageerror = null;
  port.close();
  const error = new AgentRequestError('AI 导演进程连接中断，请重试。', 'NETWORK_ERROR');
  for (const entry of activeRequests.values()) entry.reject(error);
  for (const entry of [...activeCoverAdviceRequests.values(), ...activeStoryboardPlanRequests.values()]) {
    clearTimeout(entry.timer);
    entry.resolve(null);
  }
  activeCoverAdviceRequests.clear();
  activeStoryboardPlanRequests.clear();
};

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
    entry.handlers.onStatus?.(message.message, message.modelName, message.stage);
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
      actions: message.actions,
      versionSummary: message.versionSummary,
      rejectedActions: message.rejectedActions,
      scene3dRepairSource: message.scene3dRepairSource,
      modelName: message.modelName,
      ...(message.suggestedImageQuery ? { suggestedImageQuery: message.suggestedImageQuery } : {}),
    };
    entry.handlers.onResult?.(entry.result);
    return;
  }

  if (message.type === 'done') {
    entry.resolve({
      aborted: Boolean(message.aborted),
      ...entry.result,
    });
    return;
  }

  if (message.type === 'error') {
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
      port.onmessageerror = () => disconnectPort(port);
      port.addEventListener('close', () => disconnectPort(port), { once: true });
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
 * @param payload 经协议约束的 `music-direct` 或 `studio-reflect` 请求载荷
 * @param handlers 流式进度与正文分片回调
 */
export const runAgentMusicRequest = async (
  payload: Extract<AgentClientMessage, { type: 'music-direct' | 'studio-reflect' }>,
  handlers: AgentMusicRequestHandlers = {}
): Promise<AgentMusicRequestOutcome> => {
  const { requestId } = payload;
  const { signal } = handlers;
  const aborted = { aborted: true, replyText: '', patch: null, modelName: '' };
  if (signal?.aborted) return aborted;
  if (activeRequests.has(requestId)) throw new AgentRequestError('导演请求编号重复。');
  return new Promise<AgentMusicRequestOutcome>((resolve, reject) => {
    let posted = false;
    const cleanup = (): void => {
      activeRequests.delete(requestId);
      signal?.removeEventListener('abort', onAbort);
    };
    const onAbort = (): void => {
      cleanup();
      if (posted) cancelAgentRequest(requestId);
      resolve(aborted);
    };
    const entry: ActiveRequestEntry = {
      handlers,
      result: { replyText: '', patch: null, modelName: '' },
      resolve: (outcome) => {
        cleanup();
        resolve(outcome);
      },
      reject: (error) => {
        cleanup();
        reject(error);
      },
    };
    activeRequests.set(requestId, entry);
    signal?.addEventListener('abort', onAbort, { once: true });
    void ensureAgentPort()
      .then((port) => {
        if (activeRequests.get(requestId) !== entry) return;
        port.postMessage(toIpcPayload(payload));
        posted = true;
      })
      .catch((error: unknown) => {
        if (activeRequests.get(requestId) !== entry) return;
        entry.reject(
          error instanceof AgentRequestError
            ? error
            : new AgentRequestError(error instanceof Error ? error.message : '向 AI 导演发送指令失败。')
        );
      });
  });
};

/**
 * 请求 AI 导演进程基于当前 Canvas/WebGL2 实拍亮度分布执行一次轻量化封面择位（未配置模型或超时静默返回 null）
 *
 * @param payload 构图采样与曲目上下文
 * @param timeoutMs 超时毫秒数（默认 9000ms）
 */
export const runAgentCoverAdvice = (
  payload: Extract<AgentClientMessage, { type: 'music-cover-advise' }>,
  timeoutMs = 9_000,
  signal?: AbortSignal
): Promise<MusicCoverPlacementAdvice | null> =>
  new Promise((resolve) => {
    if (signal?.aborted) {
      resolve(null);
      return;
    }
    const { requestId } = payload;
    let posted = false;
    let settled = false;
    const finish = (value: MusicCoverPlacementAdvice | null): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      activeCoverAdviceRequests.delete(requestId);
      signal?.removeEventListener('abort', cancel);
      resolve(value);
    };
    const cancel = (): void => {
      finish(null);
      if (posted) cancelAgentRequest(requestId);
    };
    const timer = setTimeout(cancel, timeoutMs);
    signal?.addEventListener('abort', cancel, { once: true });
    void ensureAgentPort()
      .then((port) => {
        if (settled) return;
        activeCoverAdviceRequests.set(requestId, { advice: null, resolve: finish, timer });
        port.postMessage(toIpcPayload(payload));
        posted = true;
      })
      .catch(() => finish(null));
  });

/**
 * 请求 AI 导演进程基于离线切分出的歌曲能量段落编排整曲多段 MV 分镜剧本（未配置模型或超时静默返回 null）
 *
 * @param payload 曲目氛围与切分段落数组
 * @param timeoutMs 超时毫秒数（默认 14000ms）
 */
export const runAgentStoryboardPlan = (
  payload: Extract<AgentClientMessage, { type: 'music-storyboard-plan' }>,
  timeoutMs = 14_000,
  signal?: AbortSignal
): Promise<MusicVisualStoryboard | null> =>
  new Promise((resolve) => {
    if (signal?.aborted) {
      resolve(null);
      return;
    }
    const { requestId } = payload;
    let posted = false;
    let settled = false;
    const finish = (value: MusicVisualStoryboard | null): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      activeStoryboardPlanRequests.delete(requestId);
      signal?.removeEventListener('abort', cancel);
      resolve(value);
    };
    const cancel = (): void => {
      finish(null);
      if (posted) cancelAgentRequest(requestId);
    };
    const timer = setTimeout(cancel, timeoutMs);
    signal?.addEventListener('abort', cancel, { once: true });
    void ensureAgentPort()
      .then((port) => {
        if (settled) return;
        activeStoryboardPlanRequests.set(requestId, { storyboard: null, resolve: finish, timer });
        port.postMessage(toIpcPayload(payload));
        posted = true;
      })
      .catch(() => finish(null));
  });

/**
 * 主动中止指定 `requestId` 对应的流式生成任务
 *
 * @param requestId 正在进行中的导演请求 ID
 */
export const cancelAgentRequest = (requestId: string): void => {
  if (!activePort || !requestId) {
    return;
  }
  try {
    activePort.postMessage({ type: 'cancel', requestId } satisfies AgentClientMessage);
  } catch {
    disconnectPort(activePort);
  }
};
