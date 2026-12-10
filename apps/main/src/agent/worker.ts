import type { AgentClientMessage, ScenePatch } from '@prism-reel/shared';

import { AGENT_VERSION } from '@/constants';
import type { AgentMessagePort, AgentWorkerProcess, ResolvedModelCredentials } from '@/types';

import { createMusicVisualAgentHandler } from './handlers/music-visual';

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
 * 用工坊标识注册场景处理器。通信入口负责心跳、取消与旧协议兼容。
 */
const studioHandlers = {
  'music-visual': createMusicVisualAgentHandler({
    requestModelCredentials,
    startRequest: (requestId) => {
      activeAbortControllers.get(requestId)?.abort();
      const controller = new AbortController();
      activeAbortControllers.set(requestId, controller);
      return controller;
    },
    finishRequest: (requestId, controller) => {
      if (activeAbortControllers.get(requestId) === controller) activeAbortControllers.delete(requestId);
    },
  }),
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

  if (Object.values(studioHandlers).some((handle) => handle(port, message))) return;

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
