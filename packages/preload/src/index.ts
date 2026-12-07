import { contextBridge, ipcRenderer, webUtils } from 'electron';
import {
  IPC_CHANNELS,
  PORT_BRIDGE_TAG,
  type PortBridgeWindowMessage,
  type PrismElectronAPI,
} from '@prism-reel/shared';

/**
 * contextIsolation 开启时，通过 window.postMessage 移交 MessagePort 所有权至渲染主世界，
 * 避免 contextBridge 代理导致 Transferable 零拷贝失效。
 */
const forwardPortChannel = (channel: string): void => {
  ipcRenderer.on(channel, (event) => {
    const [port] = event.ports;
    if (!port) return;
    const payload: PortBridgeWindowMessage = {
      tag: PORT_BRIDGE_TAG,
      channel,
    };
    window.postMessage(payload, '*', [port]);
  });
};

forwardPortChannel(IPC_CHANNELS.EXPORT_PORT);
forwardPortChannel(IPC_CHANNELS.AGENT_PORT);

const api: PrismElectronAPI = {
  app: {
    getInfo: () => ipcRenderer.invoke(IPC_CHANNELS.APP_GET_INFO),
  },
  window: {
    minimize: () => ipcRenderer.invoke(IPC_CHANNELS.WINDOW_MINIMIZE),
    maximize: () => ipcRenderer.invoke(IPC_CHANNELS.WINDOW_MAXIMIZE),
    close: () => ipcRenderer.invoke(IPC_CHANNELS.WINDOW_CLOSE),
  },
  file: {
    getPathForFile: (file) => webUtils.getPathForFile(file),
  },
  export: {
    start: (options) => ipcRenderer.invoke(IPC_CHANNELS.EXPORT_START, options),
    cancel: () => ipcRenderer.invoke(IPC_CHANNELS.EXPORT_CANCEL),
  },
  agent: {
    connect: () => ipcRenderer.invoke(IPC_CHANNELS.AGENT_CONNECT),
  },
};

contextBridge.exposeInMainWorld('electronAPI', api);
