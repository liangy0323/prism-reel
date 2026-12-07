import { registerAgentIpc } from './agent.ipc';
import { registerAppIpc } from './app.ipc';
import { registerExportIpc } from './export.ipc';
import { registerWindowIpc } from './window.ipc';

export const registerIpcHandlers = (): void => {
  registerAppIpc();
  registerWindowIpc();
  registerAgentIpc();
  registerExportIpc();
};
