import type { ModelProfile, SaveModelProfileInput } from './model';
import type {
  AppendMusicDirectorMessageInput,
  CommitMusicDirectorTurnInput,
  CreateMusicProjectInput,
  ImportMusicImageAssetInput,
  LocalAudioBinaryPayload,
  LocalImageBinaryPayload,
  MusicAudioFxPreset,
  MusicDirectorMessage,
  MusicDirectorTurnResult,
  MusicProjectImageAssetSummary,
  MusicVisualProject,
  MusicVisualTemplate,
  ReadMusicImageAssetInput,
  ResolvedMusicCoverResult,
  ResolvedMusicLyricsResult,
  ResolveMusicCoverInput,
  ResolveMusicLyricsInput,
  SaveMusicTemplateInput,
  SearchMusicCoverInput,
  UpdateMusicDirectorMessageTraceInput,
  UpdateMusicProjectInput,
} from './music-visual';
import type { ThemeAccent, ThemeMode } from './theme';
import type { UpdateAPI } from './update';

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
 * 桌面外观 IPC 通道。set-mode 切换深浅模式，get-accent / set-accent 读取并持久化强调色偏好。
 */
export type ThemeChannel = 'theme:set-mode' | 'theme:get-accent' | 'theme:set-accent';

/**
 * 视频导出 IPC 通道。capabilities 探测硬件编码器，get-dir / pick-dir / reset-dir / open-dir 管理默认导出目录，pick-save-path 选择保存位置，start 启动导出，cancel 取消导出，reveal-file 定位成片，port 移交导出端口。
 */
export type ExportChannel =
  | 'export:capabilities'
  | 'export:get-dir'
  | 'export:pick-dir'
  | 'export:reset-dir'
  | 'export:open-dir'
  | 'export:pick-save-path'
  | 'export:start'
  | 'export:cancel'
  | 'export:reveal-file'
  | 'export:port';

/**
 * 导演 IPC 通道。connect 请求连接导演进程，port 用于主进程移交直连端口。
 */
export type AgentChannel = 'agent:connect' | 'agent:port';

/**
 * 本地模型配置 IPC 通道。list 查询列表，save 新增或更新，delete 删除，set-default 切换默认模型。
 */
export type ModelChannel = 'models:list' | 'models:save' | 'models:delete' | 'models:set-default';

/**
 * 音乐视效项目与模板 IPC 通道。
 */
export type MusicVisualChannel =
  | 'music:projects:list'
  | 'music:projects:get'
  | 'music:projects:create'
  | 'music:projects:update'
  | 'music:projects:delete'
  | 'music:templates:list'
  | 'music:templates:save'
  | 'music:templates:delete'
  | 'music:audio:read'
  | 'music:lyrics:resolve'
  | 'music:cover:resolve'
  | 'music:cover:search'
  | 'music:asset:import-image'
  | 'music:asset:read-image'
  | 'music:asset:list-images'
  | 'music:director:list-messages'
  | 'music:director:append-message'
  | 'music:director:commit-turn'
  | 'music:director:update-message-trace'
  | 'music:director:clear-messages';

/**
 * 本地受控应用更新 IPC 通道。
 */
export type UpdateChannel =
  | 'update:get-state'
  | 'update:state-changed'
  | 'update:get-preferences'
  | 'update:set-preferences'
  | 'update:check'
  | 'update:download'
  | 'update:cancel-download'
  | 'update:install'
  | 'update:skip-version'
  | 'update:clear-cache'
  | 'update:open-release-page'
  | 'update:reveal-downloaded'
  | 'update:verify-local-file';

/**
 * 全量 IPC 通信通道联合类型
 */
export type IpcChannel =
  | WindowChannel
  | AppChannel
  | ThemeChannel
  | ExportChannel
  | AgentChannel
  | ModelChannel
  | MusicVisualChannel
  | UpdateChannel;

/**
 * 应用运行时基础信息与本机硬件摘要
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

  /**
   * 当前 CPU 架构标识（如 x64 / arm64）
   */
  arch?: string;

  /**
   * 本机处理器型号名称（已清洗多余空白）
   */
  cpuModel?: string;

  /**
   * 本机逻辑 CPU 核心数
   */
  cpuCores?: number;

  /**
   * 本机物理内存总量（GB，保留一位小数）
   */
  totalMemoryGb?: number;
}

/**
 * MP4 导出画质档位（映射 FFmpeg H.264 编码质量参数）
 */
export type ExportQualityPreset = 'standard' | 'high' | 'master';

/**
 * MP4 导出分辨率档位
 */
export type ExportResolutionPreset = '720p' | '1080p';

/**
 * 渲染端向 FFmpeg 投递原始视频帧时的像素格式（GPU 直出 yuv420p 较 rgba 节省 62.5% 带宽并跳过 CPU swscale）
 */
export type ExportPixelFormat = 'rgba' | 'yuv420p';

/**
 * 主进程支持的 H.264 视频编码器标识（优先本机 GPU 硬件加速，全不可用时无感回退 CPU libx264）
 */
export type ExportVideoEncoderKind =
  | 'h264_nvenc'
  | 'h264_amf'
  | 'h264_qsv'
  | 'h264_mf'
  | 'h264_videotoolbox'
  | 'libx264';

/**
 * 单个视频编码器的可读展示元数据
 */
export interface ExportVideoEncoderInfo {
  encoder: ExportVideoEncoderKind;
  label: string;
  isHardware: boolean;
}

/**
 * 当前设备本地 FFmpeg 视频导出硬件加速探测结果
 */
export interface ExportCapabilities {
  preferredEncoder: ExportVideoEncoderInfo;
  availableHardwareEncoders: ExportVideoEncoderInfo[];
}

/**
 * 桌面端视频默认导出目录状态（含自定义路径与跨平台初始化默认路径）
 */
export interface ExportDirectoryInfo {
  /**
   * 当前生效的默认视频导出目录绝对路径
   */
  directory: string;

  /**
   * 按当前操作系统规则计算出的推荐默认目录（Windows 优先 D:\prism-reel-download，macOS 为 ~/Downloads/prism-reel-download）
   */
  defaultDirectory: string;

  /**
   * 当前目录是否由用户在设置面板中手动自定义
   */
  isCustom: boolean;
}

/**
 * 更改默认视频导出目录的结果（含用户取消态与可写校验反馈）
 */
export interface ExportDirectoryPickResult extends ExportDirectoryInfo {
  /**
   * 用户是否取消了文件夹选择对话框
   */
  canceled: boolean;

  /**
   * 选中目录不可写或无权限时的可读中文提示
   */
  error?: string;
}

/**
 * 导出音频混流来源模式
 */
export type ExportAudioSourceMode = 'none' | 'source-file' | 'rendered-wav';

/**
 * 视频导出音频混流配置
 */
export interface ExportAudioOptions {
  /**
   * 音频混流来源：无音轨、主进程直读白名单本地音频文件，或渲染端 OfflineAudioContext 预渲染的 8D/裁剪立体声 WAV
   */
  mode: ExportAudioSourceMode;

  /**
   * mode 为 source-file 时的本地音频绝对路径（受音频后缀白名单校验）
   */
  sourcePath?: string;

  /**
   * mode 为 source-file 时的裁剪入点（秒）
   */
  trimStartSec?: number;

  /**
   * mode 为 source-file 时的裁剪时长（秒）
   */
  clipDurationSec?: number;

  /**
   * mode 为 source-file 时的开头淡入时长（秒）
   */
  fadeInSec?: number;

  /**
   * mode 为 source-file 时的结尾淡出时长（秒）
   */
  fadeOutSec?: number;

  /**
   * mode 为 source-file 时是否启用 FFmpeg 8D 环绕滤镜兜底
   */
  enable8D?: boolean;

  /**
   * 8D 环绕旋转频率（Hz）
   */
  panSpeedHz?: number;

  /**
   * mode 为 source-file 时生效的多声场预设（降级态 FFmpeg 滤镜兜底）
   */
  fxPreset?: MusicAudioFxPreset;

  /**
   * 声场强度（0~1）
   */
  fxIntensity?: number;

  /**
   * 播放倍速（仅 slowed-reverb 模式下小于 1）
   */
  playbackRate?: number;

  /**
   * mode 为 rendered-wav 时的 16-bit PCM 立体声 WAV 字节流
   */
  wavBytes?: Uint8Array;
}

/**
 * 选择 MP4 输出路径对话框的入参
 */
export interface ExportPickSavePathOptions {
  /**
   * 默认建议文件名（不含路径，自动清洗非法文件名字符）
   */
  suggestedFileName?: string;
}

/**
 * 选择 MP4 输出路径对话框的返回结果
 */
export interface ExportPickSavePathResult {
  /**
   * 用户是否取消了保存对话框
   */
  canceled: boolean;

  /**
   * 用户确认保存的本地绝对路径
   */
  filePath?: string;
}

/**
 * 启动视频导出任务的配置参数
 */
export interface ExportStartOptions {
  /**
   * 输出视频像素宽度（偶数，适配 yuv420p）
   */
  width: number;

  /**
   * 输出视频像素高度（偶数，适配 yuv420p）
   */
  height: number;

  /**
   * 输出帧率（如 30 / 60）
   */
  fps: number;

  /**
   * 输出总时长（秒）
   */
  durationSec: number;

  /**
   * 视频编码画质档位，默认 high
   */
  quality?: ExportQualityPreset;

  /**
   * 渲染端送入 FFmpeg 管道的原始像素格式，默认 rgba；GPU 合成直出时传 yuv420p
   */
  pixelFormat?: ExportPixelFormat;

  /**
   * 是否优先使用本机探测到的 GPU 硬件编码器（默认 true；关闭时强制走 CPU libx264 兜底）
   */
  preferHardwareEncoder?: boolean;

  /**
   * 可选的目标保存文件路径；缺省时落盘至系统视频目录
   */
  outputPath?: string;

  /**
   * 缺省 outputPath 时的建议文件名
   */
  suggestedFileName?: string;

  /**
   * 可选音频混流配置
   */
  audio?: ExportAudioOptions;
}

/**
 * 启动视频导出任务的返回结果
 */
export interface ExportStartResult {
  /**
   * 是否成功拉起 FFmpeg 子进程并建立背压导出通道
   */
  ok: boolean;

  /**
   * 本次导出实际写入的目标 MP4 绝对路径
   */
  outputPath?: string;

  /**
   * 本次实际启用的 H.264 视频编码器信息（GPU 硬件加速或 CPU 软编码）
   */
  encoder?: ExportVideoEncoderInfo;

  /**
   * 启动失败时的可读中文原因
   */
  reason?: string;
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

  /**
   * 读取已持久化的品牌强调色标识，缺失时回退为默认翡翠绿。
   */
  getAccent: () => Promise<ThemeAccent>;

  /**
   * 校验并持久化指定的品牌强调色，返回最终生效值。
   */
  setAccent: (accent: ThemeAccent) => Promise<ThemeAccent>;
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
   * 探测并返回当前设备可用的 GPU 硬件编码器与导出能力（主进程结果缓存）
   */
  getCapabilities: () => Promise<ExportCapabilities>;

  /**
   * 读取当前生效的视频默认导出目录及跨平台推荐默认路径
   */
  getDirectory: () => Promise<ExportDirectoryInfo>;

  /**
   * 打开系统原生文件夹选择器，校验可写后更新并持久化默认导出目录
   */
  pickDirectory: () => Promise<ExportDirectoryPickResult>;

  /**
   * 将默认导出目录重置为当前操作系统的推荐默认目录
   */
  resetDirectory: () => Promise<ExportDirectoryInfo>;

  /**
   * 在系统文件管理器中打开当前默认视频导出目录
   */
  openDirectory: () => Promise<boolean>;

  /**
   * 打开系统原生保存对话框选择导出 MP4 路径
   */
  pickSavePath: (options?: ExportPickSavePathOptions) => Promise<ExportPickSavePathResult>;

  /**
   * 请求主进程初始化 FFmpeg 管道并下发导出 MessagePort
   */
  start: (options: ExportStartOptions) => Promise<ExportStartResult>;

  /**
   * 取消正在进行的导出任务
   */
  cancel: () => Promise<void>;

  /**
   * 在系统文件管理器中高亮显示最近导出的成片文件
   */
  revealFile: (filePath: string) => Promise<boolean>;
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
 * 音乐视效项目与模板本地持久化 API（由主进程 SQLite 承载）
 */
export interface MusicVisualAPI {
  /**
   * 读取全部音乐视效项目列表，按最近更新时间倒序返回
   */
  listProjects: () => Promise<MusicVisualProject[]>;

  /**
   * 按 ID 查询单个音乐视效项目详情
   */
  getProject: (id: string) => Promise<MusicVisualProject | null>;

  /**
   * 新建一条音乐视效项目并返回完整记录
   */
  createProject: (input?: CreateMusicProjectInput) => Promise<MusicVisualProject>;

  /**
   * 增量更新音乐视效项目并返回最新记录
   */
  updateProject: (input: UpdateMusicProjectInput) => Promise<MusicVisualProject>;

  /**
   * 按 ID 删除指定音乐视效项目
   */
  deleteProject: (id: string) => Promise<void>;

  /**
   * 读取全部个人专属模板，按更新时间倒序返回
   */
  listTemplates: () => Promise<MusicVisualTemplate[]>;

  /**
   * 新增或更新一条个人模板并返回最新记录
   */
  saveTemplate: (input: SaveMusicTemplateInput) => Promise<MusicVisualTemplate>;

  /**
   * 按 ID 删除指定个人模板
   */
  deleteTemplate: (id: string) => Promise<void>;

  /**
   * 读取受音频后缀白名单校验的本地音频文件字节流，用于项目重新打开时自动恢复播放与波形
   */
  readAudioFile: (localPath: string) => Promise<LocalAudioBinaryPayload>;

  /**
   * 按「内嵌标签 → 同名 .lrc → 免费 LRCLIB」瀑布流自动解析单语同步歌词与曲目元数据
   */
  resolveLyrics: (input: ResolveMusicLyricsInput) => Promise<ResolvedMusicLyricsResult>;

  /**
   * 按「内嵌封面 → 同目录图片 → 免 Key iTunes → 免 Key Openverse」4 级瀑布流解析候选封面
   */
  resolveCover: (input: ResolveMusicCoverInput) => Promise<ResolvedMusicCoverResult>;

  /**
   * 按中/英文意境关键词在 Openverse 免 Key CC 图库检索候选意境图
   */
  searchCover: (input: SearchMusicCoverInput) => Promise<ResolvedMusicCoverResult>;

  /**
   * 校验并将用户点选、拖入或显式确认的本地图片落盘为项目受控资产
   */
  importImageAsset: (input: ImportMusicImageAssetInput) => Promise<MusicProjectImageAssetSummary>;

  /**
   * 按受控资产标识读取项目本地图片二进制数据（零 Base64 开销）
   */
  readImageAsset: (input: ReadMusicImageAssetInput) => Promise<LocalImageBinaryPayload>;

  /**
   * 读取指定项目已导入且磁盘可用的图片资产摘要列表
   */
  listImageAssets: (projectId: string) => Promise<MusicProjectImageAssetSummary[]>;

  /**
   * 读取指定项目的 AI 导演历史对话与场景版本快照
   */
  listDirectorMessages: (projectId: string) => Promise<MusicDirectorMessage[]>;

  /**
   * 追加一条 AI 导演对话或场景版本快照记录
   */
  appendDirectorMessage: (input: AppendMusicDirectorMessageInput) => Promise<MusicDirectorMessage>;

  /**
   * 原子写入本轮改动与消息，失败时回滚并拒绝调用
   */
  commitDirectorTurn: (input: CommitMusicDirectorTurnInput) => Promise<MusicDirectorTurnResult>;

  /**
   * 仅回写指定项目下该条导演消息的异步动作结果
   */
  updateDirectorMessageTrace: (input: UpdateMusicDirectorMessageTraceInput) => Promise<MusicDirectorMessage>;

  /**
   * 清空指定项目的 AI 导演对话历史
   */
  clearDirectorMessages: (projectId: string) => Promise<void>;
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

  /**
   * 音乐视效项目与个人模板持久化接口
   */
  musicVisual: MusicVisualAPI;

  /**
   * 本地受控应用更新控制与状态订阅接口
   */
  update: UpdateAPI;
}
