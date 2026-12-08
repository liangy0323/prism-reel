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
   * 使用系统默认程序打开外部链接或本地文件
   */
  WINDOW_OPEN_EXTERNAL: 'window:open-external',

  /**
   * 读取持久化存储键值
   */
  STORE_GET: 'store:get',

  /**
   * 写入持久化存储键值
   */
  STORE_SET: 'store:set',

  /**
   * 删除持久化存储键
   */
  STORE_DELETE: 'store:delete',

  /**
   * 判断持久化存储键是否存在
   */
  STORE_HAS: 'store:has',

  /**
   * 清空持久化存储
   */
  STORE_CLEAR: 'store:clear',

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
} as const;

/**
 * Preload 通过 window.postMessage 向渲染主世界移交 MessagePort 时的协议标记
 */
export const PORT_BRIDGE_TAG = '__prism_reel_port__' as const;
