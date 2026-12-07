import { MessageChannelMain, utilityProcess, type UtilityProcess, type WebContents } from 'electron';
import { IPC_CHANNELS } from '@prism-reel/shared';

import { getAgentEntryPath } from '@/utils/paths';

let agentProcess: UtilityProcess | null = null;

const ensureAgentProcess = (): UtilityProcess => {
  if (agentProcess) {
    return agentProcess;
  }

  const child = utilityProcess.fork(getAgentEntryPath(), [], {
    serviceName: 'prism-reel-agent',
  });

  child.on('exit', () => {
    if (agentProcess === child) {
      agentProcess = null;
    }
  });

  agentProcess = child;
  return child;
};

/**
 * 懒启动 Agent UtilityProcess，并通过 MessageChannelMain 在 Agent 与 Renderer 间建立直连通道。
 */
export const connectAgentToRenderer = (webContents: WebContents): boolean => {
  const child = ensureAgentProcess();
  const { port1, port2 } = new MessageChannelMain();

  child.postMessage({ type: 'init-port' }, [port1]);
  webContents.postMessage(IPC_CHANNELS.AGENT_PORT, null, [port2]);
  return true;
};

export const disposeAgentProcess = (): void => {
  if (!agentProcess) return;
  agentProcess.kill();
  agentProcess = null;
};
