import type { AgentClientMessage, ScenePatch } from '@prism-reel/shared';

import { AGENT_VERSION } from '@/constants';
import type { AgentMessagePort, AgentWorkerProcess } from '@/types';

/**
 * 通过直连端口响应心跳和导演指令。离线模拟导演返回示例场景补丁，供桌面端联调。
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

  if (message.type === 'direct') {
    port.postMessage({
      type: 'text-delta',
      requestId: message.requestId,
      chunk: `[Skeleton Director] 已收到指令：「${message.prompt}」，正在应用示例场景补丁。`,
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

/**
 * 通过 Electron 注入的父端口接收初始化消息，使工作进程在纯 Node 中也能加载此入口。
 */
const parentPort = (process as unknown as AgentWorkerProcess).parentPort;

let activePort: AgentMessagePort | null = null;

if (parentPort) {
  parentPort.on('message', (event) => {
    const port = event.ports?.[0];
    if (!port) return;

    // 渲染端刷新或重连时关闭旧端口，防止常驻 UtilityProcess 残留无效通道监听。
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
