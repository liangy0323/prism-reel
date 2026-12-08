import type { ModelProfile, SaveModelProfileInput } from './model';
import type { ThemeMode } from './theme';

/**
 * 窗口 IPC 通道。get-state 读取状态，minimize 最小化，maximize 切换最大化，toggle-always-on-top 切换置顶，
 * state-changed 推送窗口状态，close 关闭窗口。
 */
export type WindowChannel =
  | 'window:get-state'
  | 'window:minimize'
  | 'window:maximize'
  | 'window:toggle-always-on-top'
  | 'window:state-changed'
  | 'window:close';

/**
 * 应用信息 IPC 通道。get-info 查询应用和 Electron 的运行时信息。
 */
export type AppChannel = 'app:get-info';

/**
 * 桌面外观 IPC 通道。set-mode 将界面切到指定主题并保存偏好。
 */
export type ThemeChannel = 'theme:set-mode';

/**
 * 视频导出 IPC 通道。start 请求开始导出，cancel 请求取消，port 用于主进程移交导出端口。
 */
export type ExportChannel = 'export:start' | 'export:cancel' | 'export:port';

/**
 * 导演 IPC 通道。connect 请求连接导演进程，port 用于主进程移交直连端口。
 */
export type AgentChannel = 'agent:connect' | 'agent:port';

/**
 * 本地模型配置 IPC 通道。list 查询列表，save 新增或更新，delete 删除，set-default 切换默认模型。
 */
export type ModelChannel = 'models:list' | 'models:save' | 'models:delete' | 'models:set-default';

/**
 * 全量 IPC 通信通道联合类型
 */
export type IpcChannel = WindowChannel | AppChannel | ThemeChannel | ExportChannel | AgentChannel | ModelChannel;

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
 * 桌面外观 API，主题偏好由主进程持久化。
 */
export interface ThemeAPI {
  /**
   * 保存并应用指定界面主题，写入失败时拒绝请求。
   */
  setMode: (mode: ThemeMode) => Promise<void>;
}

/**
 * 主进程报告的窗口状态，供自定义标题栏同步按钮。
 */
export interface WindowState {
  /**
   * 窗口当前是否已最大化。
   */
  isMaximized: boolean;

  /**
   * 窗口当前是否置顶。
   */
  isAlwaysOnTop: boolean;
}

/**
 * 窗口操作 API（渲染进程可用）
 */
export interface WindowAPI {
  /**
   * 读取当前主窗口的按钮状态。请求来源无效时拒绝调用。
   */
  getState: () => Promise<WindowState>;

  /**
   * 订阅最大化和置顶状态变更。返回的注销函数只移除本次订阅，调用方应在组件卸载时执行。
   */
  onStateChanged: (listener: (state: WindowState) => void) => () => void;

  /**
   * 最小化当前窗口
   */
  minimize: () => Promise<void>;

  /**
   * 最大化或还原当前窗口
   */
  maximize: () => Promise<void>;

  /**
   * 在普通窗口与置顶窗口之间切换。
   */
  toggleAlwaysOnTop: () => Promise<void>;

  /**
   * 关闭当前窗口
   */
  close: () => Promise<void>;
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
 * 本地模型配置管理 API（由主进程 SQLite 与 safeStorage 承载）
 */
export interface ModelsAPI {
  /**
   * 读取全部已配置的模型列表（仅包含脱敏掩码，不含明文 API Key）
   */
  list: () => Promise<ModelProfile[]>;

  /**
   * 新增或更新单条模型配置，并返回脱敏后的最新记录
   */
  save: (input: SaveModelProfileInput) => Promise<ModelProfile>;

  /**
   * 按 ID 删除指定模型配置
   */
  delete: (id: string) => Promise<void>;

  /**
   * 将指定 ID 设为默认模型并返回更新后的完整列表
   */
  setDefault: (id: string) => Promise<ModelProfile[]>;
}

/**
 * Preload 通过 contextBridge 暴露给渲染进程的完整桥接接口
 */
export interface IpcBridge {
  /**
   * 应用运行时信息查询
   */
  app: AppAPI;

  /**
   * 切换并保存界面主题。
   */
  theme: ThemeAPI;

  /**
   * 主窗口控制
   */
  window: WindowAPI;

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
   * 本地 AI 模型与 BYOK 配置管理接口
   */
  models: ModelsAPI;
}
