import { ipcMain } from 'electron';
import { IPC_CHANNELS } from '@prism-reel/shared';

import { connectAgentToRenderer } from '@/core/agent-bridge';

export const registerAgentIpc = (): void => {
  ipcMain.handle(IPC_CHANNELS.AGENT_CONNECT, (event) => {
    const connected = connectAgentToRenderer(event.sender);
    return { connected };
  });
};
