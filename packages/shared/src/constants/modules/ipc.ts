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
   * 探测并返回当前主进程可用的 GPU 硬件编码器与导出能力
   */
  EXPORT_CAPABILITIES: 'export:capabilities',

  /**
   * 读取当前生效的视频默认导出目录配置
   */
  EXPORT_GET_DIR: 'export:get-dir',

  /**
   * 打开系统文件夹选择器更改默认视频导出目录
   */
  EXPORT_PICK_DIR: 'export:pick-dir',

  /**
   * 恢复当前操作系统推荐的默认视频导出目录
   */
  EXPORT_RESET_DIR: 'export:reset-dir',

  /**
   * 在系统文件管理器中打开当前默认视频导出目录
   */
  EXPORT_OPEN_DIR: 'export:open-dir',

  /**
   * 弹出系统保存对话框选择 MP4 成片输出路径
   */
  EXPORT_PICK_SAVE_PATH: 'export:pick-save-path',

  /**
   * 启动视频导出任务
   */
  EXPORT_START: 'export:start',

  /**
   * 取消进行中的视频导出任务
   */
  EXPORT_CANCEL: 'export:cancel',

  /**
   * 在系统文件管理器中定位已导出的成片文件
   */
  EXPORT_REVEAL_FILE: 'export:reveal-file',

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

  /**
   * 读取本地 SQLite 全部音乐视效项目列表
   */
  MUSIC_PROJECTS_LIST: 'music:projects:list',

  /**
   * 按 ID 读取单条音乐视效项目详情
   */
  MUSIC_PROJECTS_GET: 'music:projects:get',

  /**
   * 新建一条本地音乐视效项目
   */
  MUSIC_PROJECTS_CREATE: 'music:projects:create',

  /**
   * 增量更新本地音乐视效项目
   */
  MUSIC_PROJECTS_UPDATE: 'music:projects:update',

  /**
   * 删除指定 ID 的本地音乐视效项目
   */
  MUSIC_PROJECTS_DELETE: 'music:projects:delete',

  /**
   * 读取全部个人保存的音乐视效模板
   */
  MUSIC_TEMPLATES_LIST: 'music:templates:list',

  /**
   * 新增或更新一条音乐视效模板
   */
  MUSIC_TEMPLATES_SAVE: 'music:templates:save',

  /**
   * 删除指定 ID 的音乐视效模板
   */
  MUSIC_TEMPLATES_DELETE: 'music:templates:delete',

  /**
   * 安全读取白名单本地音频文件字节流（供重新打开项目时自动恢复真实波形与播放）
   */
  MUSIC_AUDIO_READ: 'music:audio:read',

  /**
   * 触发三级单语歌词与音频元数据自动解析（音频内嵌标签 / 同名 .lrc / 免费 LRCLIB）
   */
  MUSIC_LYRICS_RESOLVE: 'music:lyrics:resolve',

  /**
   * 触发 4 级零 Key 封面自动解析瀑布流（内嵌 APIC/FLAC/M4A / 同目录图片 / iTunes / Openverse CC）
   */
  MUSIC_COVER_RESOLVE: 'music:cover:resolve',

  /**
   * 根据用户输入或 AI 提炼的意境关键词检索 Openverse 免 Key 候选封面图
   */
  MUSIC_COVER_SEARCH: 'music:cover:search',

  /**
   * 读取指定音乐视效项目的 AI 导演历史对话与版本记录
   */
  MUSIC_DIRECTOR_LIST_MESSAGES: 'music:director:list-messages',

  /**
   * 追加一条音乐视效 AI 导演对话或版本快照记录
   */
  MUSIC_DIRECTOR_APPEND_MESSAGE: 'music:director:append-message',

  /**
   * 清空指定音乐视效项目的 AI 导演对话记录
   */
  MUSIC_DIRECTOR_CLEAR_MESSAGES: 'music:director:clear-messages',
} as const;

/**
 * Preload 通过 window.postMessage 向渲染主世界移交 MessagePort 时的协议标记
 */
export const PORT_BRIDGE_TAG = '__prism_reel_port__' as const;
