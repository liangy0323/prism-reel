import { ScenePatchSchema, type AgentClientMessage, type AgentServerMessage } from '@prism-reel/shared';

interface ParentPortLike {
  on: (event: 'message', listener: (ev: { data?: unknown; ports?: MessagePortLike[] }) => void) => void;
}

interface MessagePortLike {
  start: () => void;
  postMessage: (message: AgentServerMessage) => void;
  on: (event: 'message', listener: (ev: { data: AgentClientMessage }) => void) => void;
}

const AGENT_VERSION = '0.1.0-skeleton';

const handleClientMessage = (port: MessagePortLike, msg: AgentClientMessage): void => {
  if (msg.type === 'ping') {
    port.postMessage({
      type: 'pong',
      timestamp: Date.now(),
      agentVersion: AGENT_VERSION,
    });
    return;
  }

  if (msg.type === 'direct') {
    // 最小骨架阶段提供离线 Mock 导演回环，后续 Step 0.5 接入 Mastra + BYOK
    port.postMessage({
      type: 'text-delta',
      requestId: msg.requestId,
      chunk: `[Skeleton Director] 已收到指令：「${msg.prompt}」，正在应用示例场景补丁。`,
    });

    const patch = ScenePatchSchema.parse({
      title: msg.prompt.slice(0, 28) || msg.currentScene.title,
      palette: {
        c1: '#ff512f',
        c2: '#f59e0b',
        c3: '#ec4899',
      },
    });

    port.postMessage({
      type: 'scene-patch',
      requestId: msg.requestId,
      patch,
    });
    port.postMessage({
      type: 'done',
      requestId: msg.requestId,
    });
  }
};

const parentPort = (process as unknown as { parentPort?: ParentPortLike }).parentPort;

if (parentPort) {
  parentPort.on('message', (event) => {
    const port = event.ports?.[0];
    if (!port) return;

    port.start();
    port.on('message', (msgEvent) => {
      try {
        handleClientMessage(port, msgEvent.data);
      } catch (err) {
        port.postMessage({
          type: 'error',
          message: err instanceof Error ? err.message : String(err),
        });
      }
    });
  });
}
