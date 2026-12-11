import type { DirectorActionTraceItem } from './director';
import type { AspectRatio, Custom3DCameraPatch, Custom3DSceneSpec, ThemePalette } from './scene';

/**
 * 音乐视效背景着色器标识
 *
 * 8 套流派主力着色器：
 * - `prism-aurora`：流体丝绸极光（通用 · 流行 / 氛围）
 * - `neon-stage`：霓虹光柱舞台（电音 · EDM / 打击乐）
 * - `velvet-bokeh`：午夜迷醉柔光（R&B · 都市深夜 / Slowed）
 * - `molten-obsidian`：熔金黑曜冲击（嘻哈 · Hip-Hop / Trap）
 * - `golden-dusk`：暮色丁达尔云海（民谣 · 吉他 / 治愈）
 * - `cosmic-nebula`：深空引力星环（摇滚 · 后摇 / 史诗）
 * - `ink-landscape`：墨韵玉岚山水（国风 · 钢琴 / 轻音乐）
 * - `neon-rain-street`：港风霓虹雨街（Lo-Fi · 复古港风 / 爵士）
 *
 * 兼容历史 SQLite 项目的旧版着色器标识：
 * - `ocean-glow` / `rain-glass` / `vinyl-orbit` / `sonic-terrain` / `spectrum-matrix`
 *
 * AI 自定义与图片背景着色器：
 * - `image-backdrop`：内置参数化本地图片背景（支持构图裁切、焦点、压暗、柔焦、呼吸推拉与鼓点推近）
 * - `custom`：由 AI 视觉导演生成的自定义 GLSL 300 es 片段着色器
 * - `custom-3d`：由宿主编译和绘制的声明式 3D 舞台
 */
export type MusicVisualShaderId =
  | 'prism-aurora'
  | 'neon-stage'
  | 'velvet-bokeh'
  | 'molten-obsidian'
  | 'golden-dusk'
  | 'cosmic-nebula'
  | 'ink-landscape'
  | 'neon-rain-street'
  | 'ocean-glow'
  | 'rain-glass'
  | 'vinyl-orbit'
  | 'sonic-terrain'
  | 'spectrum-matrix'
  | 'image-backdrop'
  | 'custom'
  | 'custom-3d';

/**
 * 内置图片背景填充裁切模式
 *
 * - `cover`：等比放大铺满整个舞台画幅，围绕焦点自动裁切多余边缘
 * - `contain`：等比完整展示整张图片，画幅留白处以柔暗底色平滑过渡
 */
export type MusicBackgroundImageFitMode = 'cover' | 'contain';

/**
 * 音乐视效场景引用的本地图片背景参数（场景与版本快照仅存轻量资产 ID，不存 Base64 原图）
 */
export interface MusicVisualBackgroundImage {
  /**
   * 主进程受控项目资产目录中的唯一图片标识
   */
  assetId: string;

  /**
   * 原始展示文件名（不含磁盘绝对路径）
   */
  fileName: string;

  /**
   * 规范化后图片宽度（像素）
   */
  width: number;

  /**
   * 规范化后图片高度（像素）
   */
  height: number;

  /**
   * 画幅填充裁切模式
   */
  fitMode: MusicBackgroundImageFitMode;

  /**
   * 水平构图焦点（0 = 最左，0.5 = 居中，1 = 最右）
   */
  focalX: number;

  /**
   * 垂直构图焦点（0 = 顶部，0.5 = 居中，1 = 底部）
   */
  focalY: number;

  /**
   * 静态构图缩放倍率（1.0 ~ 2.2）
   */
  zoom: number;

  /**
   * 暗场压暗强度（0 ~ 0.85），保障前景白色主标题与歌词可读性
   */
  dim: number;

  /**
   * 柔和景深虚化强度（0 ~ 1）
   */
  blur: number;

  /**
   * 确定性缓慢呼吸推拉幅度（0 ~ 1）
   */
  drift: number;

  /**
   * 低频强拍推进脉冲强度（0 ~ 1）
   */
  beatZoom: number;

  /**
   * 8D 声场左右微视差偏移强度（0 ~ 1）
   */
  panParallax: number;

  /**
   * 可选来源与许可署名信息（使用开源 CC 意境配图时保留，重开项目依然可查）
   */
  attribution?: MusicAssetAttribution;
}

/**
 * AI 导演可增量调整的图片背景参数补丁
 */
export interface MusicBackgroundImagePatch {
  /**
   * 绑定或切换为项目内已导入的受控图片资产 ID
   */
  assetId?: string;

  /**
   * 更新后的画幅填充模式
   */
  fitMode?: MusicBackgroundImageFitMode;

  /**
   * 更新后的水平构图焦点（0~1）
   */
  focalX?: number;

  /**
   * 更新后的垂直构图焦点（0~1）
   */
  focalY?: number;

  /**
   * 更新后的静态缩放倍率（1.0~2.2）
   */
  zoom?: number;

  /**
   * 更新后的暗场压暗强度（0~0.85）
   */
  dim?: number;

  /**
   * 更新后的柔和虚化强度（0~1）
   */
  blur?: number;

  /**
   * 更新后的缓慢呼吸推拉幅度（0~1）
   */
  drift?: number;

  /**
   * 更新后的强拍推进脉冲强度（0~1）
   */
  beatZoom?: number;

  /**
   * 更新后的 8D 声场视差强度（0~1）
   */
  panParallax?: number;
}

/**
 * 受控背景图片资产的外部来源与开源许可署名元数据（随项目资产清单与场景持久化，重开项目仍可查验）
 */
export interface MusicAssetAttribution {
  /**
   * 真实素材来源标识
   */
  source: 'openverse' | 'wikimedia' | 'itunes' | 'local';

  /**
   * 作品标题
   */
  title?: string;

  /**
   * 原作者或贡献者名称
   */
  creator?: string;

  /**
   * 实际许可证标识（如 CC0、PDM、CC BY 4.0、CC BY-SA 4.0）
   */
  license?: string;

  /**
   * 原始来源页面 URL（仅接受 http/https）
   */
  sourcePageUrl?: string;
}

/**
 * 项目内已导入且磁盘可用的图片资产轻量摘要（用于列表、持久化引用与 AI 导演上下文）
 */
export interface MusicProjectImageAssetSummary {
  /**
   * 项目内受控资产唯一 ID
   */
  assetId: string;

  /**
   * 原始展示文件名
   */
  fileName: string;

  /**
   * 图片实际 MIME 类型
   */
  mimeType: 'image/png' | 'image/jpeg' | 'image/webp';

  /**
   * 规范化落盘后的像素宽度
   */
  width: number;

  /**
   * 规范化落盘后的像素高度
   */
  height: number;

  /**
   * 落盘文件字节体积
   */
  byteLength: number;

  /**
   * 可选外部开源图库来源、作者、原始页面与许可证署名元数据
   */
  attribution?: MusicAssetAttribution;
}

/**
 * 向主进程导入项目本地图片资产的入参（二选一：经用户确认的磁盘路径，或二进制字节流）
 */
export interface ImportMusicImageAssetInput {
  /**
   * 归属项目 ID
   */
  projectId: string;

  /**
   * 可选由用户点选、拖入或显式确认的本机绝对路径
   */
  sourcePath?: string | null;

  /**
   * 可选文件原始二进制字节（当无本地路径时使用）
   */
  bytes?: Uint8Array;

  /**
   * 展示用原始文件名
   */
  fileName?: string;

  /**
   * 可选来源与许可署名元数据（导入开源 CC 候选图时随图片文件一并持久化）
   */
  attribution?: MusicAssetAttribution;
}

/**
 * 从主进程读取项目图片资产二进制数据的入参
 */
export interface ReadMusicImageAssetInput {
  /**
   * 归属项目 ID
   */
  projectId: string;

  /**
   * 受控图片资产 ID
   */
  assetId: string;
}

/**
 * 主进程返回的项目图片资产二进制载荷（零 Base64 开销）
 */
export interface LocalImageBinaryPayload extends MusicProjectImageAssetSummary {
  /**
   * 原始图像字节流
   */
  data: Uint8Array;
}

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
 * - `focus-depth`：三行景深离焦 + 逐字流光扫色
 * - `cinema-line`：底部电影单行流光字幕
 * - `editorial-kinetic`：AE 级杂志潮流大字爆发排版
 * - `hidden`：隐藏歌词（纯音乐氛围模式）
 */
export type MusicVisualLyricStyle = 'focus-depth' | 'cinema-line' | 'editorial-kinetic' | 'hidden';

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
 * 增强型逐字 LRC（如 `<00:12.35>潮<00:12.70>汐`）解析出的单字/词组时间片
 */
export interface LyricWordSpan {
  /**
   * 该词组高亮扫色起始时间（秒）
   */
  startSec: number;

  /**
   * 该词组高亮扫色结束时间（秒）
   */
  endSec: number;

  /**
   * 词组文本内容
   */
  text: string;
}

/**
 * 单条时间戳歌词记录（单语纯净模式，可选携带逐字时间片）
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

  /**
   * 可选增强型逐字 LRC 精确时间片（存在时流光扫色严格按真实逐字时刻驱动）
   */
  words?: LyricWordSpan[];
}

/**
 * 音乐视效多维空间与氛围声场预设标识
 *
 * - `off`：原声高保真（零染色直出）
 * - `8d-orbit`：8D 环绕声场（平滑左右环绕 + 轻厅堂混响）
 * - `concert-hall`：Live 万人场馆（宽声场大型厅堂脉冲混响）
 * - `lofi-vinyl`：深夜黑胶 Lo-Fi（温暖复古滤波 + 确定性黑胶底噪纹理）
 * - `slowed-reverb`：Slowed + Reverb（丝滑降速降调 + 梦幻深邃混响，歌词与导出时长自动同步）
 * - `muffled-room`：隔壁房间 / 雨夜车内（温暖低通闷响 + 近场反射 + 低频共振）
 * - `bass-boost`：超重低音（80Hz 动态增强 + 软限幅防破音）
 */
export type MusicAudioFxPreset =
  | 'off'
  | '8d-orbit'
  | 'concert-hall'
  | 'lofi-vinyl'
  | 'slowed-reverb'
  | 'muffled-room'
  | 'bass-boost';

/**
 * 单套声场音效预设元数据（供「AI 增强」面板与导出摘要统一渲染）
 */
export interface MusicAudioFxPresetMeta {
  /**
   * 声场预设唯一标识
   */
  id: MusicAudioFxPreset;

  /**
   * 面板主标题
   */
  label: string;

  /**
   * 底部按钮或徽标展示的紧凑简称
   */
  shortLabel: string;

  /**
   * 一句话听感与适用赛道说明
   */
  subtitle: string;

  /**
   * 前景副标题展示文案（原声为纯空字符串）
   */
  overlayTag: string;

  /**
   * 推荐默认声场强度（0~1）
   */
  defaultIntensity: number;

  /**
   * 推荐默认播放倍速（仅 slowed-reverb 小于 1）
   */
  defaultPlaybackRate: number;
}

/**
 * 项目绑定的本地音频元信息与多声场设置
 */
export interface MusicVisualAudioMeta {
  /**
   * 导入时分配的音源编号。同一文件路径重新导入后也能与旧版本区分。
   */
  sourceId?: string;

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
   * 是否开启一键 8D 环绕声场（v1.0 兼容字段；当 fxPreset 未指定时用于向后推导）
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

  /**
   * 当前生效的多维空间/氛围声场预设（v2.0 增量字段，缺省时按 enable8D 自动回退）
   */
  fxPreset?: MusicAudioFxPreset;

  /**
   * 声场效果强度（0~1，默认 0.7）
   */
  fxIntensity?: number;

  /**
   * 播放倍速（仅 slowed-reverb 模式下生效，范围 0.78~0.94，默认 0.86）
   */
  playbackRate?: number;
}

/**
 * WebGL2 电影级后期与虚拟镜头档位
 *
 * - `clean`：纯净原画（跳过离屏后期 Pass，零额外开销）
 * - `cinema`：电影胶片（柔光 HDR Bloom + 确定性 35mm 颗粒 + 柔和镜头呼吸与 8D 视差）
 * - `live-punch`：高能现场（强化泛光、强拍 RGB 色散与底鼓镜头推拉爆发）
 */
export type MusicPostFxPreset = 'clean' | 'cinema' | 'live-punch';

/**
 * 双着色器段落/切景转场风格（供实时切景与 V2-5 整曲分镜复用）
 *
 * - `crossfade`：平滑交叉溶解
 * - `beat-flash`：高潮强拍柔光闪切
 * - `zoom-cut`：镜头推拉穿梭转场
 */
export type MusicTransitionStyle = 'crossfade' | 'beat-flash' | 'zoom-cut';

/**
 * WebGL2 电影级后期与虚拟镜头参数配置
 */
export interface MusicPostFxConfig {
  /**
   * 当前激活的后期风格档位
   */
  preset: MusicPostFxPreset;

  /**
   * 轻量化 HDR 光学泛光强度（0~1）
   */
  bloom: number;

  /**
   * 确定性 24fps 35mm 电影胶片颗粒强度（0~1）
   */
  grain: number;

  /**
   * 底鼓强拍径向 RGB 色散脉冲强度（0~1）
   */
  chromaticOnBeat: number;

  /**
   * 强拍虚拟镜头微推进与 8D 视差强度（0~1）
   */
  cameraPunch: number;
}

/**
 * 电影后期档位元数据（供「AI 增强」控制面板展示）
 */
export interface MusicPostFxPresetMeta {
  /**
   * 档位标识
   */
  id: MusicPostFxPreset;

  /**
   * 展示名称
   */
  label: string;

  /**
   * 一句话效果说明
   */
  subtitle: string;

  /**
   * 该档位对应的默认参数值
   */
  defaults: Omit<MusicPostFxConfig, 'preset'>;
}

/**
 * 智能封面资产来源标识
 *
 * - `embedded`：音频文件内嵌封面（MP3 APIC / FLAC PICTURE / M4A covr）
 * - `sibling`：同目录同名图片或常见 `cover.*` 离线封面
 * - `itunes`：正规歌曲免 Key iTunes 曲库封面
 * - `openverse`：免 Key CC 协议 Openverse 意境摄影图
 * - `custom`：用户手动拖入或选择的本地图片
 * - `procedural`：彻底离线无图时的纯 TS 程序艺术封套兜底
 */
export type MusicCoverSource = 'embedded' | 'sibling' | 'itunes' | 'openverse' | 'wikimedia' | 'custom' | 'procedural';

/**
 * 智能封面在舞台画布上的 3 种电影级前景融合形态（严格保留用户原 WebGL2 背景光影，绝不替换或破坏原背景）
 *
 * - `floating-card`：3D 悬浮玻璃封面卡（随 8D 方位与低频微幅透视偏转）
 * - `vinyl-sleeve`：真封面黑胶封套（专辑方封套 + 抽拉出的旋转黑胶与封面盘贴）
 * - `corner-badge`：极简电影唱片徽标（克制紧凑，避让高密度中心视觉主体）
 */
export type MusicCoverStyle = 'floating-card' | 'vinyl-sleeve' | 'corner-badge';

/**
 * 智能封面在画幅中的语义锚点区域
 */
export type MusicCoverAnchor =
  | 'top-left'
  | 'top-right'
  | 'center-top'
  | 'center-left'
  | 'bottom-left'
  | 'bottom-right'
  | 'center';

/**
 * 智能封面定位方式（AI 构图自动择位 / 用户手动微调）
 */
export type MusicCoverPlacementMode = 'auto-ai' | 'manual';

/**
 * 智能封面在舞台中的归一化构图位置与比例描述
 */
export interface MusicCoverPlacement {
  /**
   * 选定的语义构图锚点
   */
  anchor: MusicCoverAnchor;

  /**
   * 封面中心 X 坐标归一化比例（0.08 ~ 0.92）
   */
  xRatio: number;

  /**
   * 封面中心 Y 坐标归一化比例（0.10 ~ 0.88）
   */
  yRatio: number;

  /**
   * 封面相对基准尺寸的缩放倍率（0.65 ~ 1.35）
   */
  scale: number;

  /**
   * AI 或构图引擎给出的简短中文择位理由
   */
  reason?: string;
}

/**
 * 项目按需开启的智能封面与 AI 择位配置（默认 enabled=false，保持纯光影舞台）
 */
export interface MusicVisualCoverAsset {
  /**
   * 是否开启智能封面融合（默认 false，仅用户主动点击后激活）
   */
  enabled: boolean;

  /**
   * 当前生效封面的数据来源
   */
  source: MusicCoverSource;

  /**
   * 压缩后的本地位图 Data URL，保障离线打开与 1080p 导出零网络依赖
   */
  dataUrl: string;

  /**
   * 当前选用的电影融合呈现形态
   */
  style: MusicCoverStyle;

  /**
   * 择位模式（AI 智能择位或用户手动调整）
   */
  placementMode: MusicCoverPlacementMode;

  /**
   * 当前生效的舞台构图落点与缩放参数
   */
  placement: MusicCoverPlacement;

  /**
   * 可选 CC 署名信息（来自 Openverse 等开源图库时透出）
   */
  attribution?: string;

  /**
   * 从封面离线萃取的五色协调色板（供用户按需一键同步舞台配色）
   */
  extractedPalette?: ThemePalette;
}

/**
 * 封面融合形态元数据（供「AI 增强」控制面板展示）
 */
export interface MusicCoverStyleMeta {
  /**
   * 形态唯一标识
   */
  id: MusicCoverStyle;

  /**
   * 展示名称
   */
  label: string;

  /**
   * 简短视觉说明
   */
  subtitle: string;
}

/**
 * 4 级零 Key 封面瀑布流返回的单条候选图条目
 */
export interface MusicCoverCandidate {
  /**
   * 候选条目唯一标识
   */
  id: string;

  /**
   * 候选来源（embedded / sibling / itunes / openverse / wikimedia）
   */
  source: Exclude<MusicCoverSource, 'custom' | 'procedural'>;

  /**
   * 已由主进程安全校验并下载转码的本地位图 Data URL
   */
  dataUrl: string;

  /**
   * 候选图片简短标题
   */
  title: string;

  /**
   * 可选开源 CC 署名摘要文案
   */
  attribution?: string;

  /**
   * 可选原作者/贡献者名称
   */
  creator?: string;

  /**
   * 可选标准许可证标识（如 CC0、PDM、CC BY 4.0、CC BY-SA 4.0）
   */
  license?: string;

  /**
   * 可选原始来源页面 URL
   */
  sourcePageUrl?: string;
}

/**
 * 发起主进程 4 级零 Key 封面解析的入参
 */
export interface ResolveMusicCoverInput {
  /**
   * 本地音频绝对路径（优先提取内嵌 APIC/FLAC/M4A 封面与同目录图片）
   */
  localPath?: string | null;

  /**
   * 歌曲主标题
   */
  trackTitle?: string;

  /**
   * 歌手或创作者名
   */
  artist?: string;

  /**
   * 音频精确时长（秒，用于 iTunes 防串歌校验）
   */
  durationSec?: number;

  /**
   * 可选由 AI 或歌词提炼的英文摄影意境关键词（供 Openverse 检索）
   */
  moodKeywords?: string;

  /**
   * 是否允许在线查询免 Key iTunes 与 Openverse（默认 true；离线单测可传 false）
   */
  allowOnline?: boolean;
}

/**
 * 用户手动输入意境词重新检索 Openverse 免 Key 候选图的入参
 */
export interface SearchMusicCoverInput {
  /**
   * 用户输入的中/英文意境检索词
   */
  query: string;

  /**
   * 可选歌名与歌手，供中文空词兜底
   */
  trackTitle?: string;
  artist?: string;

  /**
   * 返回候选图数量上限（默认 4，最多 6）
   */
  limit?: number;
}

/**
 * 主进程封面解析与意境搜图统一返回结构
 */
export interface ResolvedMusicCoverResult {
  /**
   * 推荐首选封面（未命中时为 null，渲染端可无感降级至程序艺术封面）
   */
  primary: MusicCoverCandidate | null;

  /**
   * 全部可用候选图列表（供面板内一键切换）
   */
  candidates: MusicCoverCandidate[];

  /**
   * 主封面命中的层级来源
   */
  source: MusicCoverSource | 'none';

  /**
   * 实际使用的 Openverse 意境检索词（便于用户二次微调搜索）
   */
  searchQuery: string;

  /**
   * 面向用户的简明中文状态提示
   */
  message: string;
}

/**
 * 实时采样自当前 WebGL2 + Canvas 2D 舞台的低分辨率构图亮度网格（供 AI 与构图引擎避让高光焦区）
 */
export interface StageCompositionMetrics {
  /**
   * 3×3 九宫格（行主序：左上→右下）各区域平均感知亮度（0~1）
   */
  lumaGrid: readonly number[];

  /**
   * 3×3 九宫格各区域视觉复杂度/对比度活跃度（0~1）
   */
  busyGrid: readonly number[];

  /**
   * 整帧平均亮度（0~1）
   */
  averageLuma: number;
}

/**
 * AI 视觉导演或离线构图引擎产出的智能封面择位与搜图建议
 */
export interface MusicCoverPlacementAdvice {
  /**
   * 推荐的封面融合形态
   */
  style: MusicCoverStyle;

  /**
   * 推荐的舞台构图落点与缩放
   */
  placement: MusicCoverPlacement;

  /**
   * 可选英文摄影意境关键词（适用于 Demo 小样 Openverse 搜图）
   */
  moodQuery?: string;

  /**
   * 决策来源（大模型导演或离线构图引擎）
   */
  advisor: 'ai-director' | 'composition-engine';
}

/**
 * 离线音频分析自动识别的歌曲情绪段落类型
 *
 * - `intro`：前奏 · 静谧起势
 * - `verse`：主歌 · 叙事推进
 * - `pre-chorus`：预副歌 · 张力爬升
 * - `chorus`：副歌 Drop · 情绪爆发
 * - `bridge`：间奏 · 呼吸过渡
 * - `outro`：尾奏 · 渐暗收束
 */
export type MusicSectionKind = 'intro' | 'verse' | 'pre-chorus' | 'chorus' | 'bridge' | 'outro';

/**
 * 歌曲段落类型展示元数据（供极简分镜条与「AI 增强」面板复用）
 */
export interface MusicSectionKindMeta {
  id: MusicSectionKind;
  label: string;
  shortLabel: string;
  color: string;
}

/**
 * 离线音频分析切分出的原始歌曲能量段落（供 AI 整曲分镜导演与离线规则导演共用）
 */
export interface DetectedAudioSection {
  id: string;
  kind: MusicSectionKind;
  label: string;
  startSec: number;
  endSec: number;
  avgEnergy: number;
  peakBass: number;
  lyricExcerpt?: string;
}

/**
 * 单个分镜段落对基础舞台场景的增量视觉覆写参数
 */
export interface MusicStoryboardSectionPatch {
  /**
   * 本段使用的背景着色器，省略时沿用基准画面。
   */
  shaderId?: MusicVisualShaderId;

  /**
   * 本段原图镜头的资产选择与运镜参数，未指定的参数继承基准。
   */
  backgroundImagePatch?: MusicBackgroundImagePatch;

  /**
   * 本段从整曲源码池选用的着色器，缺失时使用安全基准。
   */
  customShaderKey?: string;

  /**
   * 本段 3D 镜头与灯光增量，模型几何沿用全曲场景。
   */
  camera3dPatch?: Custom3DCameraPatch;

  /**
   * 本段情绪色板微调
   */
  palette?: Partial<ThemePalette>;

  /**
   * 本段前景主体形态
   */
  foregroundMode?: MusicVisualForegroundMode;

  /**
   * 本段动态歌词排版风格（如副歌 Drop 切入 editorial-kinetic 杂志爆发）
   */
  lyricStyle?: MusicVisualLyricStyle;

  /**
   * 本段音频律动响应强度（0.2~1.6）
   */
  intensity?: number;

  /**
   * 本段背景光影流速（0.3~2.0）
   */
  speed?: number;

  /**
   * 本段 2-Pass FBO 电影后期爆发档位
   */
  postFxPreset?: MusicPostFxPreset;
}

/**
 * 整曲情绪分镜剧本中的单个时间段落节点
 */
export interface MusicStoryboardSection {
  id: string;
  kind: MusicSectionKind;
  label: string;
  startSec: number;
  endSec: number;
  avgEnergy: number;
  transition: MusicTransitionStyle;
  transitionSec: number;
  scenePatch: MusicStoryboardSectionPatch;
}

/**
 * 原图运镜、曲目专属 GLSL、曲目专属 3D 舞台与离线预设混剪。
 */
export type MusicStoryboardMode = 'image-cinema' | 'song-custom' | 'song-custom-3d' | 'preset-mix';

/**
 * 项目级整曲多段视觉分镜剧本（默认关闭，用户点击「一键生成整曲分镜」后激活）
 */
export interface MusicVisualStoryboard {
  /**
   * 整曲视觉模式，旧版本省略时保留原分镜语义。
   */
  mode?: MusicStoryboardMode;

  /**
   * 当前曲目已通过编译校验的最多两份 GLSL 源码。
   */
  customShaders?: Record<string, string>;

  /**
   * 从非 3D 基准发起整曲 3D 创作时，全曲复用这一份舞台模型。
   */
  custom3dScene?: Custom3DSceneSpec;

  /**
   * 分镜引用的其他受控图片及其尺寸、来源等元数据，供预览与导出共同求值。
   */
  imageAssets?: MusicVisualBackgroundImage[];

  /**
   * 是否启用整曲多段分镜播放与导出
   */
  enabled: boolean;

  /**
   * 整曲 MV 视觉剧本一句话总览
   */
  summary?: string;

  /**
   * 剧本编排来源（AI 导演或离线能量节拍导演）
   */
  advisor: 'ai-director' | 'energy-director';

  /**
   * 按时间升序排列的分镜段落集合
   */
  sections: MusicStoryboardSection[];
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
   * 由宿主校验的声明式 3D 舞台。
   */
  custom3dScene?: Custom3DSceneSpec;

  /**
   * 时间轴求值产生的当前段 3D 镜头覆盖，持久化使用段落内的原始参数。
   */
  camera3dPatch?: Custom3DCameraPatch;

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
   * 歌词字号缩放倍率（0.7~1.6，默认 1.0；可选增量字段，兼容旧项目兜底为 1.0）
   */
  lyricScale?: number;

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

  /**
   * 可选 WebGL2 电影级后期与虚拟镜头配置（v2.2 增量字段，缺省时按电影胶片默认值兜底）
   */
  postFx?: MusicPostFxConfig;

  /**
   * 可选按需开启的智能封面与 AI 构图择位配置（v2.3 增量字段，默认关闭）
   */
  cover?: MusicVisualCoverAsset;

  /**
   * 可选内置参数化本地图片背景配置（当 shaderId === 'image-backdrop' 时驱动舞台背景层）
   */
  backgroundImage?: MusicVisualBackgroundImage;

  /**
   * 可选整曲情绪分镜多段剧本（v2.5 增量字段，默认关闭）
   */
  storyboard?: MusicVisualStoryboard;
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

  /**
   * 可选来源个人模板 ID（当模板场景包含本地图片背景时，主进程将模板资产独立复制并重绑至新项目）
   */
  sourceTemplateId?: string;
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

  /**
   * 可选来源项目 ID（当模板包含本地图片背景时，主进程将图片独立复制到模板专属资产目录）
   */
  sourceProjectId?: string;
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
   * 本轮指令明确指定的舞台画幅。
   */
  aspectRatio?: MusicVisualScene['aspectRatio'];

  /**
   * 本轮版本的简短中文命名（如「暮紫雨夜 · 强律动黑胶」）
   */
  summary?: string;

  /**
   * 选用的内置 WebGL2 着色器、内置图片背景（`image-backdrop`）或 `custom` 自定义着色器
   */
  shaderId?: MusicVisualShaderId;

  /**
   * 当 `shaderId === 'custom'` 时生成的完整 GLSL 300 es 片段着色器源码
   */
  customFragmentShader?: string;

  /**
   * 由宿主校验的声明式 3D 舞台。
   */
  custom3dScene?: Custom3DSceneSpec;

  /**
   * 当使用或调整本地图片背景时的增量参数补丁
   */
  backgroundImage?: MusicBackgroundImagePatch;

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
  /**
   * 全局歌词字号倍率。
   */
  lyricScale?: number;

  /**
   * 歌词时间轴偏移秒数。
   */
  lyricOffsetSec?: number;

  /**
   * 频道水印文本，空串表示清除。
   */
  channelWatermark?: string;

  /**
   * 后期预设与显式覆写的效果参数。
   */
  postFx?: Partial<MusicPostFxConfig>;
}

/**
 * AI 导演对话消息中关联着色器的编译状态
 *
 * - `none`：纯对话消息（无场景版本变更）
 * - `builtin`：已切换或微调内置 WebGL2 着色器
 * - `image-backdrop`：已应用或微调本地图片背景
 * - `custom-ok`：AI 自定义 GLSL 首次编译通过
 * - `custom-repaired`：AI 自定义 GLSL 经静默自动修复后编译通过
 * - `custom-fallback`：自定义 GLSL 多次修复失败，已安全保留上一可用画面
 * - `custom-3d-ok` / `custom-3d-repaired` / `custom-3d-fallback`：3D 舞台首次通过、修复后通过或保留原画面
 */
export type MusicDirectorShaderStatus =
  | 'none'
  | 'builtin'
  | 'image-backdrop'
  | 'custom-ok'
  | 'custom-repaired'
  | 'custom-fallback'
  | 'custom-3d-ok'
  | 'custom-3d-repaired'
  | 'custom-3d-fallback';

/**
 * 版本卡恢复声场与裁剪所需的轻量状态，数据来自同一事务实际写入的音轨。
 */
export interface MusicDirectorAudioSnapshot {
  /**
   * 当前音源的稳定标识，用于阻止跨音源恢复播放参数。
   */
  audioSourceKey: string;

  /**
   * 已保存的声场控制字段。
   */
  audioFx: Pick<
    MusicVisualAudioMeta,
    'enable8D' | 'panSpeedHz' | 'reverbMix' | 'fxPreset' | 'fxIntensity' | 'playbackRate'
  >;

  /**
   * 相对于该音源原始时长的裁剪与淡入淡出区间。
   */
  trim: AudioTrimRange;
}

/**
 * 持久化在本地 SQLite 的单条音乐视效 AI 导演对话与场景版本记录
 */
export interface MusicDirectorMessage {
  /**
   * 宿主记录的操作结果，旧版本消息加载时为空数组
   */
  actionTrace?: DirectorActionTraceItem[];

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
   * 可选音轨快照。旧版本记录和无音轨作品省略。
   */
  audioSnapshot?: MusicDirectorAudioSnapshot;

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
   * 与消息一起保存的真实操作结果
   */
  actionTrace?: DirectorActionTraceItem[];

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

/**
 * 在同一个 SQLite 事务内写入导演消息和可选的项目改动，项目归属取自消息
 */
export interface CommitMusicDirectorTurnInput {
  /**
   * 宿主已完成校验的导演回复
   */
  message: AppendMusicDirectorMessageInput;

  /**
   * 实际产生变更的工作台草稿，纯对话或单独搜图时省略
   */
  patch?: Omit<UpdateMusicProjectInput, 'id'>;
}

/**
 * 事务提交成功后的项目及导演消息，用于同时同步舞台和版本卡
 */
export interface MusicDirectorTurnResult {
  /**
   * 经过持久化规则规范化的项目
   */
  project: MusicVisualProject;

  /**
   * 包含已提交快照与轨迹的导演消息
   */
  message: MusicDirectorMessage;
}

/**
 * 事务外的异步动作完成后，按项目和消息更新轨迹及事实结论
 */
export interface UpdateMusicDirectorMessageTraceInput {
  /**
   * 本轮开始时绑定的项目
   */
  projectId: string;

  /**
   * 待补充结果的导演消息
   */
  messageId: string;

  /**
   * 包含异步动作结果的完整轨迹
   */
  actionTrace: DirectorActionTraceItem[];

  /**
   * 可选的最终回复，省略时保留原文
   */
  content?: string;
}
