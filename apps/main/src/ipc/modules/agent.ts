import { ipcMain } from 'electron';
import { IPC_CHANNELS } from '@prism-reel/shared';

import { connectAgentToRenderer } from '@/agent';

/**
 * 注册导演连接处理器。渲染端请求时按需启动导演进程，并将直连端口移交给请求方。
 */
export const registerAgentHandlers = (): void => {
  ipcMain.handle(IPC_CHANNELS.AGENT_CONNECT, (event) => {
    const connected = connectAgentToRenderer(event.sender);
    return { connected };
  });
};
