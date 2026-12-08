/**
 * IPC 通信通道常量表
 *
 * 主进程、Preload 与渲染进程统一引用该常量，避免硬编码字符串漂移。
 */
export const IPC_CHANNELS = {
  /**
   * 获取应用运行时信息（名称、版本、Electron 版本与平台）
   */
  APP_GET_INFO: 'app:get-info',

  /**
   * 切换并保存桌面界面主题。
   */
  THEME_SET_MODE: 'theme:set-mode',

  /**
   * 获取当前窗口的最大化和置顶状态。
   */
  WINDOW_GET_STATE: 'window:get-state',

  /**
   * 最小化当前窗口
   */
  WINDOW_MINIMIZE: 'window:minimize',

  /**
   * 切换最大化或还原当前窗口
   */
  WINDOW_MAXIMIZE: 'window:maximize',

  /**
   * 切换当前窗口的置顶状态。
   */
  WINDOW_TOGGLE_ALWAYS_ON_TOP: 'window:toggle-always-on-top',

  /**
   * 向所属渲染进程同步最大化和置顶状态。
   */
  WINDOW_STATE_CHANGED: 'window:state-changed',

  /**
   * 关闭当前窗口
   */
  WINDOW_CLOSE: 'window:close',

  /**
   * 启动视频导出任务
   */
  EXPORT_START: 'export:start',

  /**
   * 取消进行中的视频导出任务
   */
  EXPORT_CANCEL: 'export:cancel',

  /**
   * 主进程向渲染进程传递导出专用 MessagePort 的通道
   */
  EXPORT_PORT: 'export:port',

  /**
   * 懒启动并连接 AI 导演 UtilityProcess
   */
  AGENT_CONNECT: 'agent:connect',

  /**
   * 主进程向渲染进程传递 AI 导演专用 MessagePort 的通道
   */
  AGENT_PORT: 'agent:port',

  /**
   * 读取本地 SQLite 保存的全部脱敏模型配置
   */
  MODELS_LIST: 'models:list',

  /**
   * 新增或更新本地 SQLite 模型配置（API Key 在主进程加密）
   */
  MODELS_SAVE: 'models:save',

  /**
   * 删除指定 ID 的本地模型配置
   */
  MODELS_DELETE: 'models:delete',

  /**
   * 将指定 ID 设为工作台默认模型并返回刷新后的模型列表
   */
  MODELS_SET_DEFAULT: 'models:set-default',
} as const;

/**
 * Preload 通过 window.postMessage 向渲染主世界移交 MessagePort 时的协议标记
 */
export const PORT_BRIDGE_TAG = '__prism_reel_port__' as const;
