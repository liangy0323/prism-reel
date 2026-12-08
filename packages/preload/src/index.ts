import { contextBridge, ipcRenderer, webUtils } from 'electron';
import { IPC_CHANNELS, PORT_BRIDGE_TAG } from '@prism-reel/shared';
import type { IpcBridge, PortBridgeWindowMessage } from '@prism-reel/shared';

/**
 * 监听器映射：channel → (原始回调 → 包装回调)
 *
 * ipcRenderer.on 回调首参为 IpcRendererEvent，暴露给渲染进程前需剥离该参数；
 * 保存映射表以确保调用 off 时可以精准移除对应的包装监听器，避免内存泄漏。
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- 通用跨通道回调擦除参数列表，外部签名由 IpcBridge 强类型约束
const channelListenerMap = new Map<string, Map<(...args: any[]) => void, (...args: any[]) => void>>();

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
    minimize: () => ipcRenderer.invoke(IPC_CHANNELS.WINDOW_MINIMIZE),
    maximize: () => ipcRenderer.invoke(IPC_CHANNELS.WINDOW_MAXIMIZE),
    toggleAlwaysOnTop: () => ipcRenderer.invoke(IPC_CHANNELS.WINDOW_TOGGLE_ALWAYS_ON_TOP),
    close: () => ipcRenderer.invoke(IPC_CHANNELS.WINDOW_CLOSE),
    openExternal: (urlOrPath) => ipcRenderer.invoke(IPC_CHANNELS.WINDOW_OPEN_EXTERNAL, urlOrPath),
  },

  /**
   * 持久化存储
   */
  store: {
    get: <T = unknown>(key: string) => ipcRenderer.invoke(IPC_CHANNELS.STORE_GET, key) as Promise<T | undefined>,
    set: <T = unknown>(key: string, value: T) => ipcRenderer.invoke(IPC_CHANNELS.STORE_SET, key, value),
    delete: (key) => ipcRenderer.invoke(IPC_CHANNELS.STORE_DELETE, key),
    has: (key) => ipcRenderer.invoke(IPC_CHANNELS.STORE_HAS, key) as Promise<boolean>,
    clear: () => ipcRenderer.invoke(IPC_CHANNELS.STORE_CLEAR),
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
   * 监听指定通道的消息
   */
  on: (channel, listener) => {
    if (channel !== IPC_CHANNELS.WINDOW_STATE_CHANGED) return;
    if (!channelListenerMap.has(channel)) {
      channelListenerMap.set(channel, new Map());
    }
    const listeners = channelListenerMap.get(channel)!;
    // 防止同一回调重复绑定造成重复触发
    if (listeners.has(listener)) {
      const oldWrapper = listeners.get(listener)!;
      ipcRenderer.removeListener(channel, oldWrapper);
    }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- 与 channelListenerMap 的类型擦除保持一致
    const wrapper = (_event: Electron.IpcRendererEvent, ...args: any[]) => (listener as (...a: any[]) => void)(...args);
    listeners.set(listener, wrapper);
    ipcRenderer.on(channel, wrapper);
  },

  /**
   * 移除指定通道的监听器
   */
  off: (channel, listener) => {
    const listeners = channelListenerMap.get(channel);
    if (!listeners || !listeners.has(listener)) return;
    const wrapper = listeners.get(listener)!;
    ipcRenderer.removeListener(channel, wrapper);
    listeners.delete(listener);
  },
};

contextBridge.exposeInMainWorld('electronAPI', bridge);
