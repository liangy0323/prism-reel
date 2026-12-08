import { contextBridge, ipcRenderer, webUtils } from 'electron';
import { IPC_CHANNELS, PORT_BRIDGE_TAG } from '@prism-reel/shared';
import type { IpcBridge, PortBridgeWindowMessage, WindowState } from '@prism-reel/shared';

/**
 * 将主进程传来的原生 MessagePort 移交至渲染主世界
 *
 * contextIsolation 开启时不能直接经 contextBridge 回调透传 Transferable MessagePort，
 * 必须通过 window.postMessage 显式转移端口所有权以保持二进制零拷贝能力。
 */
const forwardPortChannel = (channel: string): void => {
  ipcRenderer.on(channel, (event) => {
    const [port] = event.ports;
    if (!port) return;
    const payload: PortBridgeWindowMessage = {
      tag: PORT_BRIDGE_TAG,
      channel,
    };
    // 打包态 file:// 下 window.location.origin 为 'null'，因此必须以 '*' 同窗转发（主进程已拦截跨源导航）。
    window.postMessage(payload, '*', [port]);
  });
};

forwardPortChannel(IPC_CHANNELS.EXPORT_PORT);
forwardPortChannel(IPC_CHANNELS.AGENT_PORT);

/**
 * 暴露给渲染进程的安全 IPC 桥接对象
 */
const bridge: IpcBridge = {
  /**
   * 应用运行时信息
   */
  app: {
    getInfo: () => ipcRenderer.invoke(IPC_CHANNELS.APP_GET_INFO),
  },

  /**
   * 由主进程应用并持久化的界面主题。
   */
  theme: {
    setMode: (mode) => ipcRenderer.invoke(IPC_CHANNELS.THEME_SET_MODE, mode),
  },

  /**
   * 窗口操作
   */
  window: {
    getState: () => ipcRenderer.invoke(IPC_CHANNELS.WINDOW_GET_STATE),
    /**
     * 只向渲染端传递窗口状态。注销函数通过闭包移除本次订阅注册的包装回调。
     */
    onStateChanged: (listener) => {
      const channel = IPC_CHANNELS.WINDOW_STATE_CHANGED;
      const handler = (_event: Electron.IpcRendererEvent, state: WindowState): void => listener(state);
      ipcRenderer.on(channel, handler);

      return () => {
        ipcRenderer.off(channel, handler);
      };
    },
    minimize: () => ipcRenderer.invoke(IPC_CHANNELS.WINDOW_MINIMIZE),
    maximize: () => ipcRenderer.invoke(IPC_CHANNELS.WINDOW_MAXIMIZE),
    toggleAlwaysOnTop: () => ipcRenderer.invoke(IPC_CHANNELS.WINDOW_TOGGLE_ALWAYS_ON_TOP),
    close: () => ipcRenderer.invoke(IPC_CHANNELS.WINDOW_CLOSE),
  },

  /**
   * 文件辅助操作
   */
  file: {
    getPathForFile: (file) => webUtils.getPathForFile(file),
  },

  /**
   * 视频导出控制
   */
  export: {
    start: (options) => ipcRenderer.invoke(IPC_CHANNELS.EXPORT_START, options),
    cancel: () => ipcRenderer.invoke(IPC_CHANNELS.EXPORT_CANCEL),
  },

  /**
   * AI 导演连接控制
   */
  agent: {
    connect: () => ipcRenderer.invoke(IPC_CHANNELS.AGENT_CONNECT),
  },

  /**
   * 本地 AI 模型配置管理
   */
  models: {
    list: () => ipcRenderer.invoke(IPC_CHANNELS.MODELS_LIST),
    save: (input) => ipcRenderer.invoke(IPC_CHANNELS.MODELS_SAVE, input),
    delete: (id) => ipcRenderer.invoke(IPC_CHANNELS.MODELS_DELETE, id),
    setDefault: (id) => ipcRenderer.invoke(IPC_CHANNELS.MODELS_SET_DEFAULT, id),
  },
};

contextBridge.exposeInMainWorld('electronAPI', bridge);
