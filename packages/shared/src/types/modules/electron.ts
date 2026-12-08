/**
 * 窗口 IPC 通道。minimize 最小化窗口，maximize 切换最大化状态，close 关闭窗口，open-external 请求系统打开地址或文件。
 */
export type WindowChannel = 'window:minimize' | 'window:maximize' | 'window:close' | 'window:open-external';

/**
 * 持久化存储 IPC 通道。get 读取值，set 写入值，delete 删除单个键，has 检查键是否存在，clear 清空存储。
 */
export type StoreChannel = 'store:get' | 'store:set' | 'store:delete' | 'store:has' | 'store:clear';

/**
 * 应用信息 IPC 通道。get-info 查询应用和 Electron 的运行时信息。
 */
export type AppChannel = 'app:get-info';

/**
 * 视频导出 IPC 通道。start 请求开始导出，cancel 请求取消，port 用于主进程移交导出端口。
 */
export type ExportChannel = 'export:start' | 'export:cancel' | 'export:port';

/**
 * 导演 IPC 通道。connect 请求连接导演进程，port 用于主进程移交直连端口。
 */
export type AgentChannel = 'agent:connect' | 'agent:port';

/**
 * 全量 IPC 通信通道联合类型
 */
export type IpcChannel = WindowChannel | StoreChannel | AppChannel | ExportChannel | AgentChannel;

/**
 * 应用运行时基础信息
 */
export interface AppRuntimeInfo {
  /**
   * 应用名称
   */
  name: string;

  /**
   * 应用版本号
   */
  version: string;

  /**
   * 当前 Electron 内核版本
   */
  electronVersion: string;

  /**
   * 当前操作系统平台标识（如 win32 / darwin / linux）
   */
  platform: string;
}

/**
 * 启动视频导出任务的配置参数
 */
export interface ExportStartOptions {
  /**
   * 输出视频像素宽度
   */
  width: number;

  /**
   * 输出视频像素高度
   */
  height: number;

  /**
   * 输出帧率
   */
  fps: number;

  /**
   * 输出总时长（秒）
   */
  durationSec: number;

  /**
   * 可选的目标保存文件路径
   */
  outputPath?: string;
}

/**
 * 应用信息 API（渲染进程可用）
 */
export interface AppAPI {
  /**
   * 获取当前应用与 Electron 运行时信息
   */
  getInfo: () => Promise<AppRuntimeInfo>;
}

/**
 * 窗口操作 API（渲染进程可用）
 */
export interface WindowAPI {
  /**
   * 最小化当前窗口
   */
  minimize: () => Promise<void>;

  /**
   * 最大化或还原当前窗口
   */
  maximize: () => Promise<void>;

  /**
   * 关闭当前窗口
   */
  close: () => Promise<void>;

  /**
   * 使用系统默认程序打开外部 URL 或已校验存在的本地文件
   */
  openExternal: (urlOrPath: string) => Promise<void>;
}

/**
 * 持久化存储 API（渲染进程可用）
 */
export interface StoreAPI {
  /**
   * 读取指定键名的值
   */
  get: <T = unknown>(key: string) => Promise<T | undefined>;

  /**
   * 写入指定键名的值
   */
  set: <T = unknown>(key: string, value: T) => Promise<void>;

  /**
   * 删除指定键名
   */
  delete: (key: string) => Promise<void>;

  /**
   * 判断指定键名是否存在
   */
  has: (key: string) => Promise<boolean>;

  /**
   * 清空持久化存储
   */
  clear: () => Promise<void>;
}

/**
 * 文件路径辅助 API（渲染进程可用）
 */
export interface FileAPI {
  /**
   * 获取拖拽 File 对象对应的本地磁盘绝对路径（经 webUtils.getPathForFile）
   */
  getPathForFile: (file: File) => string;
}

/**
 * 视频导出控制 API（渲染进程可用）
 */
export interface ExportAPI {
  /**
   * 请求主进程初始化 FFmpeg 管道并下发导出 MessagePort
   */
  start: (options: ExportStartOptions) => Promise<{ ok: boolean; reason?: string }>;

  /**
   * 取消正在进行的导出任务
   */
  cancel: () => Promise<void>;
}

/**
 * AI 导演进程控制 API（渲染进程可用）
 */
export interface AgentAPI {
  /**
   * 按需懒启动 AI 导演 UtilityProcess 并建立直连 MessagePort
   */
  connect: () => Promise<{ connected: boolean }>;
}

/**
 * 主进程主动推送给渲染进程的 IPC 事件映射（供 on / off 做强类型推断）
 */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- 预留主进程主动推送事件的扩展点
export interface IpcChannelListenerMap {}

/**
 * 允许通过 on / off 监听的主进程推送通道联合类型
 */
export type IpcListenChannel = keyof IpcChannelListenerMap;

/**
 * Preload 通过 contextBridge 暴露给渲染进程的完整桥接接口
 */
export interface IpcBridge {
  /**
   * 应用运行时信息查询
   */
  app: AppAPI;

  /**
   * 窗口控制与外部打开能力
   */
  window: WindowAPI;

  /**
   * 本地 JSON 持久化存储（非敏感配置）
   */
  store: StoreAPI;

  /**
   * 文件路径获取等本地文件辅助能力
   */
  file: FileAPI;

  /**
   * 视频导出控制接口
   */
  export: ExportAPI;

  /**
   * AI 导演进程连接接口
   */
  agent: AgentAPI;

  /**
   * 监听主进程推送到指定通道的消息
   */
  on: <C extends IpcListenChannel>(channel: C, listener: (...args: IpcChannelListenerMap[C]) => void) => void;

  /**
   * 移除指定通道上已注册的监听器
   */
  off: <C extends IpcListenChannel>(channel: C, listener: (...args: IpcChannelListenerMap[C]) => void) => void;
}
