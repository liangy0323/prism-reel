import type { AspectRatio, ThemePalette } from './scene';

/**
 * 音乐视效背景着色器标识
 *
 * - `ocean-glow`：深夜海面微光流体
 * - `rain-glass`：雨夜玻璃霓虹散景
 * - `vinyl-orbit`：星际引力透镜黑洞吸积盘
 * - `prism-aurora`：流体丝绸极光折射
 * - `sonic-terrain`：3D 激光雷达全息声浪拓扑地形
 * - `spectrum-matrix`：全息 3D 频谱瀑布霓虹柱阵
 * - `custom`：由 AI 视觉导演生成的自定义 GLSL 300 es 片段着色器
 */
export type MusicVisualShaderId =
  | 'ocean-glow'
  | 'rain-glass'
  | 'vinyl-orbit'
  | 'prism-aurora'
  | 'sonic-terrain'
  | 'spectrum-matrix'
  | 'custom';

/**
 * 音乐视效前景主体样式
 *
 * - `minimal-cinema`：纯净电影排版（无多余装饰）
 * - `vinyl-disc`：拟物旋转黑胶唱片主体
 * - `sound-rail`：跟随声场方位律动的声波光轨
 */
export type MusicVisualForegroundMode = 'minimal-cinema' | 'vinyl-disc' | 'sound-rail';

/**
 * 单语同步歌词排版模式
 *
 * - `focus-depth`：三行景深弹簧滚动
 * - `cinema-line`：底部电影单行字幕
 * - `hidden`：隐藏歌词（纯音乐氛围模式）
 */
export type MusicVisualLyricStyle = 'focus-depth' | 'cinema-line' | 'hidden';

/**
 * 平台安全区预览参考线预设（仅预览显示，导出自动隐藏）
 *
 * - `none`：关闭安全区参考线
 * - `douyin`：抖音竖屏信息流安全区
 * - `bilibili`：B 站横屏播放页安全区
 * - `xiaohongshu`：小红书图文/视频卡片安全区
 */
export type MusicVisualSafeAreaPreset = 'none' | 'douyin' | 'bilibili' | 'xiaohongshu';

/**
 * 音频区间裁剪与首尾平滑淡入淡出配置
 */
export interface AudioTrimRange {
  /**
   * 截取起点时间（秒）
   */
  startSec: number;

  /**
   * 截取终点时间（秒）；0 表示使用整首音频时长
   */
  endSec: number;

  /**
   * 起始淡入时长（秒）
   */
  fadeInSec: number;

  /**
   * 结束淡出时长（秒）
   */
  fadeOutSec: number;
}

/**
 * 单条时间戳歌词记录（单语纯净模式）
 */
export interface LyricLine {
  /**
   * 歌词出现的时间点（秒）
   */
  timeSec: number;

  /**
   * 单语歌词文本
   */
  text: string;
}

/**
 * 项目绑定的本地音频元信息与 8D 声场设置
 */
export interface MusicVisualAudioMeta {
  /**
   * 原始音频文件名
   */
  fileName: string;

  /**
   * Electron 桌面端本地磁盘绝对路径（Web 调试态为空）
   */
  localPath: string | null;

  /**
   * 音频原始总时长（秒），尚未解码分析时可为 0
   */
  durationSec: number;

  /**
   * 展示在画面中的曲目标题
   */
  trackTitle: string;

  /**
   * 展示在画面中的歌手或创作者名
   */
  artist: string;

  /**
   * 当前生效的波形裁剪与淡入淡出区间
   */
  trim: AudioTrimRange;

  /**
   * 是否开启一键 8D 环绕声场
   */
  enable8D: boolean;

  /**
   * 8D 左右环绕旋转频率（Hz）
   */
  panSpeedHz: number;

  /**
   * 8D 空间混响干湿比（0~1）
   */
  reverbMix: number;
}

/**
 * 音乐视效完整场景参数（确定性渲染内核与本地持久化的唯一真相源）
 */
export interface MusicVisualScene {
  /**
   * 画幅比例（16:9 横屏 / 9:16 竖屏 / 1:1 方形）
   */
  aspectRatio: AspectRatio;

  /**
   * 目标渲染与导出帧率
   */
  fps: number;

  /**
   * 当前激活的背景着色器 ID
   */
  shaderId: MusicVisualShaderId;

  /**
   * 当 shaderId 为 custom 时保存的 GLSL 300 es 片段着色器源码
   */
  customFragmentShader?: string;

  /**
   * 场景五色色板
   */
  palette: ThemePalette;

  /**
   * 音频驱动视觉响应强度（0.2~1.6）
   */
  intensity: number;

  /**
   * 背景光影律动基础速度（0.3~2.0）
   */
  speed: number;

  /**
   * 前景视觉主体模式
   */
  foregroundMode: MusicVisualForegroundMode;

  /**
   * 单语歌词显示模式
   */
  lyricStyle: MusicVisualLyricStyle;

  /**
   * 歌词整体时间偏移微调（秒，正值延后、负值提前）
   */
  lyricOffsetSec: number;

  /**
   * 平台安全区参考线预设
   */
  safeAreaPreset: MusicVisualSafeAreaPreset;

  /**
   * 可选创作者频道印记或连载集数文案
   */
  channelWatermark: string;

  /**
   * 最近一次驱动场景生成的自然语言氛围描述
   */
  moodPrompt: string;
}

/**
 * 起始页内置场景灵感定义
 */
export interface MusicVisualInspiration {
  /**
   * 灵感预设唯一标识
   */
  id: string;

  /**
   * 灵感标题
   */
  title: string;

  /**
   * 简短视觉氛围描述
   */
  subtitle: string;

  /**
   * 场景风格标签
   */
  tag: string;

  /**
   * 填充到创作输入框的自然语言提示词
   */
  prompt: string;

  /**
   * 对应的初始场景配置
   */
  scene: MusicVisualScene;
}

/**
 * 持久化在本地 SQLite 的音乐视效项目记录
 */
export interface MusicVisualProject {
  /**
   * 项目唯一 UUID
   */
  id: string;

  /**
   * 用户可编辑的项目名称
   */
  name: string;

  /**
   * 当前场景参数快照
   */
  scene: MusicVisualScene;

  /**
   * 绑定的音频元信息与 8D 裁剪参数，未导入音频时为 null
   */
  audio: MusicVisualAudioMeta | null;

  /**
   * 项目级单语歌词时间轴
   */
  lyrics: LyricLine[];

  /**
   * 真实 WebGL2 截帧生成的封面 Data URL，未生成时为空字符串
   */
  coverDataUrl: string;

  /**
   * 最近一次使用的大模型配置 ID
   */
  lastModelId: string | null;

  /**
   * 创建时间戳（毫秒）
   */
  createdAt: number;

  /**
   * 最近更新时间戳（毫秒）
   */
  updatedAt: number;
}

/**
 * 持久化在本地 SQLite 的个人专属复用模板
 */
export interface MusicVisualTemplate {
  /**
   * 模板唯一 UUID
   */
  id: string;

  /**
   * 模板名称
   */
  name: string;

  /**
   * 可选模板备注说明
   */
  description: string;

  /**
   * 沉淀的场景视觉配置
   */
  scene: MusicVisualScene;

  /**
   * 模板默认是否开启 8D 环绕声场
   */
  enable8D: boolean;

  /**
   * 模板封面截帧 Data URL
   */
  coverDataUrl: string;

  /**
   * 创建时间戳（毫秒）
   */
  createdAt: number;

  /**
   * 最近更新时间戳（毫秒）
   */
  updatedAt: number;
}

/**
 * 新建音乐视效项目入参
 */
export interface CreateMusicProjectInput {
  /**
   * 可选项目名称，缺省时由主进程按音频名或提示词自动生成
   */
  name?: string;

  /**
   * 可选初始自然语言氛围指令
   */
  prompt?: string;

  /**
   * 可选场景覆写参数
   */
  scene?: Partial<MusicVisualScene>;

  /**
   * 可选初始音频元信息
   */
  audio?: MusicVisualAudioMeta | null;

  /**
   * 可选初始歌词数组
   */
  lyrics?: LyricLine[];

  /**
   * 可选初始封面 Data URL
   */
  coverDataUrl?: string;

  /**
   * 可选创建时选用的本地模型配置 ID
   */
  lastModelId?: string | null;
}

/**
 * 增量更新音乐视效项目入参
 */
export interface UpdateMusicProjectInput {
  /**
   * 目标项目 ID
   */
  id: string;

  /**
   * 更新后的项目名称
   */
  name?: string;

  /**
   * 更新后的完整场景配置
   */
  scene?: MusicVisualScene;

  /**
   * 更新后的音频元信息（显式传 null 可解绑音频）
   */
  audio?: MusicVisualAudioMeta | null;

  /**
   * 更新后的歌词时间轴
   */
  lyrics?: LyricLine[];

  /**
   * 更新后的真实渲染封面 Data URL
   */
  coverDataUrl?: string;

  /**
   * 更新后的最近使用模型配置 ID
   */
  lastModelId?: string | null;
}

/**
 * 新增或更新个人模板入参
 */
export interface SaveMusicTemplateInput {
  /**
   * 已有模板 ID；省略时新增，传入时更新
   */
  id?: string;

  /**
   * 模板展示名称
   */
  name: string;

  /**
   * 可选模板简介
   */
  description?: string;

  /**
   * 保存的场景视觉参数
   */
  scene: MusicVisualScene;

  /**
   * 是否默认启用 8D 环绕
   */
  enable8D?: boolean;

  /**
   * 可选封面 Data URL
   */
  coverDataUrl?: string;
}

/**
 * 本地音频二进制读取返回载荷
 */
export interface LocalAudioBinaryPayload {
  /**
   * 音频原始文件名
   */
  fileName: string;

  /**
   * 文件字节大小
   */
  byteLength: number;

  /**
   * 二进制音频内容（Electron 结构化克隆零 Base64 开销传输）
   */
  data: Uint8Array;
}

/**
 * 自动解析单语同步歌词的命中来源
 *
 * - `sibling-lrc`：同目录同名 `.lrc` 离线文件
 * - `embedded-tag`：音频文件内嵌 ID3v2 / FLAC Vorbis 同步或纯文本歌词
 * - `lrclib`：免 Key 公开同步歌词库 LRCLIB
 * - `none`：三级策略均未命中同步歌词
 */
export type MusicLyricsSource = 'sibling-lrc' | 'embedded-tag' | 'lrclib' | 'none';

/**
 * 自动解析单语歌词与音频标签的入参
 */
export interface ResolveMusicLyricsInput {
  /**
   * 本地音频绝对路径（优先用于读取同名 `.lrc` 与内嵌标签）
   */
  localPath?: string | null;

  /**
   * 已知曲目名（用于 LRCLIB 匹配）
   */
  trackTitle?: string;

  /**
   * 已知歌手名（用于 LRCLIB 匹配）
   */
  artist?: string;

  /**
   * 音频精确总时长（秒，显著提升 LRCLIB 命中准确度）
   */
  durationSec?: number;

  /**
   * 是否允许在线查询免 Key LRCLIB（默认 true；纯离线单测可设为 false）
   */
  allowOnline?: boolean;
}

/**
 * 自动解析单语歌词与音频元数据的返回结果
 */
export interface ResolvedMusicLyricsResult {
  /**
   * 最终命中的歌词来源
   */
  source: MusicLyricsSource;

  /**
   * 解析并规整后的单语同步歌词数组
   */
  lyrics: LyricLine[];

  /**
   * 从音频内嵌标签提取的曲目名（若命中）
   */
  trackTitle?: string;

  /**
   * 从音频内嵌标签提取的歌手名（若命中）
   */
  artist?: string;

  /**
   * 面向用户的简明来源提示文案
   */
  message: string;
}

/**
 * AI 导演对单轮音乐视效场景的结构化增量补丁
 */
export interface MusicDirectorScenePatch {
  /**
   * 本轮版本的简短中文命名（如「暮紫雨夜 · 强律动黑胶」）
   */
  summary?: string;

  /**
   * 选用的内置 WebGL2 着色器或 `custom` 自定义着色器
   */
  shaderId?: MusicVisualShaderId;

  /**
   * 当 `shaderId === 'custom'` 时生成的完整 GLSL 300 es 片段着色器源码
   */
  customFragmentShader?: string;

  /**
   * 可选五色色板覆写
   */
  palette?: Partial<ThemePalette>;

  /**
   * 音画律动响应强度（0.2~1.6）
   */
  intensity?: number;

  /**
   * 背景光影基础流速（0.3~2.0）
   */
  speed?: number;

  /**
   * 前景视觉主体模式
   */
  foregroundMode?: MusicVisualForegroundMode;

  /**
   * 单语歌词排版模式
   */
  lyricStyle?: MusicVisualLyricStyle;
}

/**
 * AI 导演对话消息中关联着色器的编译状态
 *
 * - `none`：纯对话消息（无场景版本变更）
 * - `builtin`：已切换或微调内置 WebGL2 着色器
 * - `custom-ok`：AI 自定义 GLSL 首次编译通过
 * - `custom-repaired`：AI 自定义 GLSL 经静默自动修复后编译通过
 * - `custom-fallback`：自定义 GLSL 多次修复失败，已安全保留上一可用画面
 */
export type MusicDirectorShaderStatus = 'none' | 'builtin' | 'custom-ok' | 'custom-repaired' | 'custom-fallback';

/**
 * 持久化在本地 SQLite 的单条音乐视效 AI 导演对话与场景版本记录
 */
export interface MusicDirectorMessage {
  /**
   * 消息唯一 UUID
   */
  id: string;

  /**
   * 所属音乐视效项目 ID
   */
  projectId: string;

  /**
   * 发送者角色
   */
  role: 'user' | 'assistant';

  /**
   * 面向用户展示的自然语言对话内容
   */
  content: string;

  /**
   * 可选思考链摘要（适配 DeepSeek Reasoner 等推理模型）
   */
  reasoning?: string;

  /**
   * 版本序号标签（如 `V1`、`V2`），纯文本回复时为空字符串
   */
  versionLabel: string;

  /**
   * 本轮版本标题（如「暮紫雨夜 · 拟物黑胶」）
   */
  versionTitle: string;

  /**
   * 本轮对应的完整场景快照，供一键「恢复此版本」使用
   */
  sceneSnapshot: MusicVisualScene | null;

  /**
   * 着色器编译与自愈状态标记
   */
  shaderStatus: MusicDirectorShaderStatus;

  /**
   * 本轮调用的模型展示名
   */
  modelName: string;

  /**
   * 创建时间戳（毫秒）
   */
  createdAt: number;
}

/**
 * 写入本地 SQLite 的 AI 导演消息入参
 */
export interface AppendMusicDirectorMessageInput {
  /**
   * 所属项目 ID
   */
  projectId: string;

  /**
   * 角色（user 或 assistant）
   */
  role: 'user' | 'assistant';

  /**
   * 展示文案
   */
  content: string;

  /**
   * 可选思考摘要
   */
  reasoning?: string;

  /**
   * 可选版本标签（如 `V1`）
   */
  versionLabel?: string;

  /**
   * 可选版本标题
   */
  versionTitle?: string;

  /**
   * 可选场景版本快照
   */
  sceneSnapshot?: MusicVisualScene | null;

  /**
   * 可选着色器编译状态
   */
  shaderStatus?: MusicDirectorShaderStatus;

  /**
   * 可选模型展示名
   */
  modelName?: string;
}
