import type { ComputedRef, Ref, ShallowRef } from 'vue';
import type {
  MusicStoryboardMode,
  AgentMusicStoryboardContext,
  AgentClientMessage,
  AppendMusicDirectorMessageInput,
  MusicDirectorMessage,
  AgentMusicAudioContext,
  AudioTrimRange,
  LyricLine,
  ModelProfile,
  MusicAssetAttribution,
  MusicAudioFxPreset,
  MusicAudioFxPresetMeta,
  MusicProjectImageAssetSummary,
  MusicStoryboardSection,
  MusicTransitionStyle,
  MusicVisualAudioMeta,
  MusicVisualStoryboard,
  MusicVisualCoverAsset,
  MusicVisualProject,
  MusicVisualScene,
  UpdateMusicProjectInput,
} from '@prism-reel/shared';
import type { MusicVisualEngine, WebAudioMusicPlayer } from '@/engine';
import type { AgentMusicRequestHandlers, AgentMusicRequestOutcome } from './agent';
import type { ActiveDockPopover } from './music-visual';
import type { EngineAudioFrame, ForegroundOverlayContext } from './rendering';
import type { ComposerAttachment, SettingsSectionId } from './ui';

/**
 * 制作页局部编辑产生的持久化补丁，由保存流程附加所属项目编号。
 */
export type StudioProjectPatch = Omit<UpdateMusicProjectInput, 'id'>;

/**
 * 尚未落盘的连续编辑，保存时用项目编号隔离不同项目的草稿。
 */
export interface StudioPendingSave {
  /**
   * 编辑发生时打开的项目编号。
   */
  projectId: string;
  /**
   * 已合并的场景、音轨或项目元数据补丁。
   */
  patch: StudioProjectPatch;
}

/**
 * 场景编辑所使用的草稿、舞台预览与持久化能力。
 */
export type StudioSceneEditingInputs = Pick<
  StudioPlaybackInputs,
  | 'activeProject'
  | 'editableTitle'
  | 'liveTrackTitle'
  | 'liveArtist'
  | 'liveScene'
  | 'liveTrim'
  | 'liveEnable8D'
  | 'liveLyrics'
  | 'cloneSceneDraft'
  | 'scheduleDebouncedSave'
  | 'commitProjectPatchNow'
> &
  Pick<
    StudioDirectorInputs,
    'startShaderTransition' | 'hasActiveStoryboard' | 'activeStoryboardSection' | 'directorBaseFeedback'
  > &
  Pick<StudioCoverStoryboardInputs, 'hasActiveLyrics' | 'requestStaticRedraw'> & {
    /**
     * 当前预览应用的导演版本编号，手动更换着色器时清空。
     */
    activeVersionId: Ref<string | null>;

    /**
     * 按目标场景快照精确查询已解码的本地背景图片位图（供切画幅/调后期刷新封面缩略图时透传）
     */
    getBackgroundImageForScene: (scene: MusicVisualScene) => HTMLImageElement | null;
  };

/**
 * 持有舞台渲染器、音频播放器和逐帧时钟。仅在设定间隔将播放快照同步到界面。
 */
export interface StudioPlaybackInputs {
  /**
   * 当前项目的曲名草稿，用于舞台标题与音频提示。
   */
  liveTrackTitle: Ref<string>;
  /**
   * 顶栏的项目名称草稿，未填写曲名时用于预览。
   */
  editableTitle: Ref<string>;
  /**
   * 正在编辑的项目，切换后异步任务通过项目编号防止写错。
   */
  activeProject: ShallowRef<MusicVisualProject | null>;
  /**
   * 曲作者草稿，用于舞台文案。
   */
  liveArtist: Ref<string>;
  /**
   * 当前场景草稿，供画布渲染及持久化使用。
   */
  liveScene: Ref<MusicVisualScene>;
  /**
   * 依据声场预设计算的环绕状态。
   */
  liveEnable8D: ComputedRef<boolean>;
  /**
   * 当前音效预设的展示与取样参数。
   */
  activeAudioFxMeta: ComputedRef<MusicAudioFxPresetMeta>;
  /**
   * 已导入或修改的歌词时间轴。
   */
  liveLyrics: Ref<LyricLine[]>;
  /**
   * 标准化的封面资源与布局。
   */
  liveCover: ComputedRef<MusicVisualCoverAsset>;
  /**
   * 解码后的封面图像，避免逐帧重新解码。
   */
  loadedCoverImage: HTMLImageElement | null;

  /**
   * 按目标场景快照精确读取已解码的本地背景图片（非响应式，避免附件预解码污染当前舞台与导出）
   */
  getBackgroundImageForScene: (scene: MusicVisualScene) => HTMLImageElement | null;
  /**
   * 当前有效裁剪与淡入淡出配置。
   */
  liveTrim: Ref<AudioTrimRange>;
  /**
   * 舞台当前播放的分镜段落编号。
   */
  activeStoryboardSectionId: Ref<string | null>;
  /**
   * 复制场景草稿，隔离异步任务与后续编辑。
   */
  cloneSceneDraft: (scene: MusicVisualScene) => MusicVisualScene;
  /**
   * 根据音频总时长推导的裁剪区间。
   */
  clipBounds: ComputedRef<{
    /**
     * 可播放的原始音频总时长，单位为秒。
     */
    durationSec: number;
    /**
     * 相对于原始音频起点的裁剪开始时间，单位为秒。
     */
    trimStartSec: number;
    /**
     * 相对于原始音频起点的裁剪结束时间，单位为秒。
     */
    trimEndSec: number;
  }>;
  /**
   * 当前预览使用的有效播放倍率。
   */
  liveEffectivePlaybackRate: ComputedRef<number>;
  /**
   * WebGL 背景画布挂载位置。
   */
  bgCanvasRef: Readonly<ShallowRef<HTMLCanvasElement | null>>;
  /**
   * Canvas 2D 前景画布挂载位置。
   */
  fgCanvasRef: Readonly<ShallowRef<HTMLCanvasElement | null>>;
  /**
   * 是否已产出首帧，用于导出和封面采样的就绪判定。
   */
  hasFirstFrameRendered: Ref<boolean>;
  /**
   * 音频分析中的状态，播放入口据此等待。
   */
  isAnalyzingAudio: Ref<boolean>;
  /**
   * 音频分析失败的用户提示。
   */
  audioAnalysisError: Ref<string>;
  /**
   * 当前预览静音状态。
   */
  isAudioMuted: Ref<boolean>;
  /**
   * 提交项目补丁。可指定预期项目，避免写入已切换的项目；返回是否成功落盘。
   */
  commitProjectPatchNow: (patch: Omit<UpdateMusicProjectInput, 'id'>, expectedProjectId?: string) => Promise<boolean>;
  /**
   * 已分析的本地音频时长。
   */
  analyzedDurationSec: Ref<number>;
  /**
   * 当前使用的声场预设。
   */
  liveAudioFxPreset: Ref<MusicAudioFxPreset, MusicAudioFxPreset>;
  /**
   * 音频效果强度草稿。
   */
  liveAudioFxIntensity: Ref<number>;
  /**
   * 用户选择的播放倍率。
   */
  livePlaybackRate: Ref<number>;
  /**
   * 合并短时间内的设置改动后写入项目。
   */
  scheduleDebouncedSave: (patch: Omit<UpdateMusicProjectInput, 'id'>) => void;
}

/**
 * 本轮独立分镜的视觉约束及阶段回传。
 */
export interface StudioStoryboardOptions {
  /**
   * 明确指定的模式，自动选择时省略。
   */
  mode?: MusicStoryboardMode;

  /**
   * 用户原始指令，便于保留原图及提取整曲美学要求。
   */
  prompt?: string;

  /**
   * 本轮明确要求使用的项目图片编号。
   */
  requiredImageAssetId?: string;

  /**
   * 分析、编排或编译阶段变化时通知界面。
   */
  onStatus?: (message: string) => void;
}

/**
 * 管理封面解码、智能择位与分镜生成。通过序号丢弃已过期的异步结果。
 */
export interface StudioCoverStoryboardInputs {
  /**
   * 当前项目允许用作分镜引用的受控图片。
   */
  projectImageAssets: ShallowRef<MusicProjectImageAssetSummary[]>;

  /**
   * 在发布或恢复分镜前确认引用的本地图片可以被舞台解码。
   */
  syncBackgroundImageCache: (projectId: string, assetId: string) => Promise<HTMLImageElement | null>;

  /**
   * 按场景背景资产读取已解码的原图，用于生成项目缩略图。
   */
  getBackgroundImageForScene: (scene: MusicVisualScene) => HTMLImageElement | null;

  /**
   * 当前场景规范化后的封面配置，与播放预览共用。
   */
  liveCover: ComputedRef<MusicVisualCoverAsset>;
  /**
   * 当前播放位置对应的分镜编号，由播放与分镜操作共同维护。
   */
  activeStoryboardSectionId: Ref<string | null>;
  /**
   * 当前场景草稿，供画布渲染及持久化使用。
   */
  liveScene: Ref<MusicVisualScene>;
  /**
   * 请求合成一帧静态预览。
   */
  requestStaticRedraw: () => void;
  /**
   * 当前绑定两层画布的舞台渲染实例，未挂载时为空。
   */
  stageEngine: MusicVisualEngine | null;
  /**
   * 非响应式预览时钟，供取样与定位读取。
   */
  previewTimeSec: number;
  /**
   * 根据时间与播放状态采样音频数据。
   */
  resolveAudioFrameAt: (timeSec: number, animated: boolean) => EngineAudioFrame;
  /**
   * 从指定或当前场景状态生成舞台前景与背景位图绘制参数。
   */
  buildForegroundOverlay: (targetScene?: MusicVisualScene) => ForegroundOverlayContext;
  /**
   * 是否需要在画布上为歌词保留区域。
   */
  hasActiveLyrics: ComputedRef<boolean>;
  /**
   * 从已加载的模型列表选择可用于导演调用的配置。
   */
  resolveReadyModelProfile: (preferredModelId: string | null) => ModelProfile | null;
  /**
   * 复制场景草稿，隔离异步任务与后续编辑。
   */
  cloneSceneDraft: (scene: MusicVisualScene) => MusicVisualScene;
  /**
   * 为智能择位和分镜生成音频摘要。
   */
  buildAgentAudioContext: () => AgentMusicAudioContext;
  /**
   * 是否已成功导入真实音频。
   */
  hasRealAudioTrack: Ref<boolean>;
  /**
   * 是否已产出首帧，用于导出和封面采样的就绪判定。
   */
  hasFirstFrameRendered: Ref<boolean>;
  /**
   * 正在编辑的项目，切换后异步任务通过项目编号防止写错。
   */
  activeProject: ShallowRef<MusicVisualProject | null>;
  /**
   * 当前项目的曲名草稿，用于舞台标题与音频提示。
   */
  liveTrackTitle: Ref<string>;
  /**
   * 曲作者草稿，用于舞台文案。
   */
  liveArtist: Ref<string>;
  /**
   * 已分析的本地音频时长。
   */
  analyzedDurationSec: Ref<number>;
  /**
   * 提交项目补丁。可指定预期项目，避免写入已切换的项目；返回是否成功落盘。
   */
  commitProjectPatchNow: (patch: Omit<UpdateMusicProjectInput, 'id'>, expectedProjectId?: string) => Promise<boolean>;
  /**
   * 合并短时间内的设置改动后写入项目。
   */
  scheduleDebouncedSave: (patch: Omit<UpdateMusicProjectInput, 'id'>) => void;
  /**
   * 当前用于预览与节拍采样的音频播放实例。
   */
  audioPlayer: WebAudioMusicPlayer;
  /**
   * 当前有效裁剪与淡入淡出配置。
   */
  liveTrim: Ref<AudioTrimRange>;
  /**
   * 已导入或修改的歌词时间轴。
   */
  liveLyrics: Ref<LyricLine[]>;
  /**
   * 按需刷新本地配置的模型列表。
   */
  loadModels: (force?: boolean) => Promise<ModelProfile[]>;
  /**
   * 按指定时间戳刷新舞台两层画布。
   */
  renderStageAt: (timeSec: number, animated: boolean) => void;
  /**
   * 控制播放与暂停的低频状态。
   */
  isPlaying: Ref<boolean>;
  /**
   * 导演面板内的舞台操作反馈。
   */
  directorBaseFeedback: Ref<string>;
  /**
   * 将音频和画布共同定位到指定源时间。
   */
  handleSeekTo: (nextSec: number) => void;
  /**
   * 底部操控栏当前展开的浮层。
   */
  activePopover: Ref<ActiveDockPopover>;
  /**
   * 是否显示增强工具抽屉。
   */
  isAiEnhanceDrawerOpen: Ref<boolean>;
}

/**
 * 管理导演请求、GLSL 自检修复、版本快照和对话状态。
 */
export interface StudioDirectorInputs {
  /**
   * 当前项目在途的音频读取与分析完成信号。
   */
  getPendingAudioReady?: () => Promise<void> | null;

  /**
   * 读取播放头所在分镜的实际画面，供导演理解当前预览。
   */
  readStoryboardContext?: () => AgentMusicStoryboardContext | undefined;

  /**
   * 读取当前舞台的音轨草稿，包括尚未防抖落盘的手动参数。
   */
  readAudioDraft?: () => MusicVisualAudioMeta | null;

  /**
   * 事务确认后同步声场、裁剪和播放器。
   */
  applyAudioDraft?: (audio: MusicVisualAudioMeta) => void;

  /**
   * 当前已经分析完成的本地波形。
   */
  waveformPeaks?: Readonly<Ref<ArrayLike<number>>>;

  /**
   * 封面准备接口，提交前只解析图片和构图，不更新舞台。
   */
  prepareStudioCover?: (
    scene: MusicVisualScene,
    modelId: string | null,
    allowOnline: boolean,
    signal?: AbortSignal
  ) => Promise<{ cover: MusicVisualCoverAsset } | null>;

  /**
   * 独立生成整曲分镜草稿，作用域与写入由导演回合管理。
   */
  prepareStudioStoryboard?: (
    scene: MusicVisualScene,
    modelId: string | null,
    signal?: AbortSignal,
    options?: StudioStoryboardOptions
  ) => Promise<MusicVisualStoryboard | null>;

  /**
   * 一次提交已归并的项目草稿及版本记录，返回数据库生成的版本号。
   */
  commitDirectorTurn: (
    message: AppendMusicDirectorMessageInput,
    patch: StudioProjectPatch
  ) => Promise<MusicDirectorMessage>;
  /**
   * 设置弹窗当前是否打开，关闭后可尝试续发配置模型前的消息。
   */
  isSettingsOpen: Ref<boolean>;
  /**
   * 正在编辑的项目，切换后异步任务通过项目编号防止写错。
   */
  activeProject: ShallowRef<MusicVisualProject | null>;
  /**
   * 复制场景草稿，隔离异步任务与后续编辑。
   */
  cloneSceneDraft: (scene: MusicVisualScene) => MusicVisualScene;
  /**
   * 本地模型配置列表，包含已配置凭据的状态。
   */
  modelList: ShallowRef<ModelProfile[]>;
  /**
   * 当前优先使用的模型配置。
   */
  activeModel: ComputedRef<ModelProfile | null>;
  /**
   * 已导入或修改的歌词时间轴。
   */
  liveLyrics: Ref<LyricLine[]>;
  /**
   * 当前项目的曲名草稿，用于舞台标题与音频提示。
   */
  liveTrackTitle: Ref<string>;
  /**
   * 曲作者草稿，用于舞台文案。
   */
  liveArtist: Ref<string>;
  /**
   * 已分析的本地音频时长。
   */
  analyzedDurationSec: Ref<number>;
  /**
   * 本地音频的估算节拍速度。
   */
  analyzedBpm: Ref<number>;
  /**
   * 依据声场预设计算的环绕状态。
   */
  liveEnable8D: ComputedRef<boolean>;
  /**
   * 当前场景草稿，供画布渲染及持久化使用。
   */
  liveScene: Ref<MusicVisualScene>;
  /**
   * 当前绑定两层画布的舞台渲染实例，未挂载时为空。
   */
  stageEngine: MusicVisualEngine | null;
  /**
   * 当前场景是否启用可播放的分镜。
   */
  hasActiveStoryboard: ComputedRef<boolean>;
  /**
   * 当前时间对应的分镜摘要。
   */
  activeStoryboardSection: ComputedRef<MusicStoryboardSection | null>;
  /**
   * 导演面板内的舞台操作反馈。
   */
  directorBaseFeedback: Ref<string>;
  /**
   * 从上一个场景发起平滑的舞台着色器转场。
   */
  startShaderTransition: (fromScene: MusicVisualScene, style?: MusicTransitionStyle) => void;
  /**
   * 提交项目补丁。可指定预期项目，避免写入已切换的项目；返回是否成功落盘。
   */
  commitProjectPatchNow: (patch: Omit<UpdateMusicProjectInput, 'id'>, expectedProjectId?: string) => Promise<boolean>;
  /**
   * 打开应用设置指定分区，供缺少模型时引导配置。
   */
  openSettings: (section?: SettingsSectionId) => void;
  /**
   * 将创作输入携带的本地音频导入当前项目。
   */
  importAudioFileToStudio: (file: File) => Promise<void>;
  /**
   * 按需刷新本地配置的模型列表。
   */
  loadModels: (force?: boolean) => Promise<ModelProfile[]>;
  /**
   * 同步封面解码缓存，防止回退场景时复用旧图片。
   */
  syncCoverImageCache: (dataUrl: string) => Promise<HTMLImageElement | null>;

  /**
   * 当前项目是否已真实导入本地音轨（用于告知 AI 导演真实音频状态，防止无音轨虚构 8D）
   */
  hasRealAudioTrack: Ref<boolean>;

  /**
   * 当前项目已导入且磁盘可用的本地图片资产清单
   */
  projectImageAssets: ShallowRef<MusicProjectImageAssetSummary[]>;

  /**
   * 按目标场景快照精确查询已解码的本地背景图片位图（非响应式，供缩略图截帧使用）
   */
  getBackgroundImageForScene: (scene: MusicVisualScene) => HTMLImageElement | null;

  /**
   * 将通用输入框传来的图片附件校验落盘并真解码验证
   */
  importImageAttachmentToProject: (
    projectId: string,
    attachment: ComposerAttachment,
    attribution?: MusicAssetAttribution
  ) => Promise<{ asset: MusicProjectImageAssetSummary; image: HTMLImageElement }>;

  /**
   * 按项目 ID 与受控资产 ID 读取并解码背景图片到缓存
   */
  syncBackgroundImageCache: (projectId: string, assetId: string) => Promise<HTMLImageElement | null>;

  /**
   * 可选导演请求执行器注入（默认走 UtilityProcess MessagePort，供单元测试拦截模拟模型输出）
   */
  runAgentRequest?: (
    payload: Extract<AgentClientMessage, { type: 'music-direct' | 'studio-reflect' }>,
    handlers?: AgentMusicRequestHandlers
  ) => Promise<AgentMusicRequestOutcome>;
}

/**
 * 因缺少可用模型而暂缓的导演请求，只能在原项目续发。
 */
export interface PendingStudioDirectorPrompt {
  /**
   * 请求发起时的项目编号。
   */
  projectId: string;
  /**
   * 用户最初提交的创作指令。
   */
  prompt: string;
  /**
   * 用户偏好的模型编号，未选择时为空。
   */
  modelId: string | null;

  /**
   * 暂缓请求附带的图片/音频附件快照，续发时一并恢复。
   */
  attachments?: ComposerAttachment[];

  /**
   * 已完成导入并验证的图片资产编号，续发时直接携带给导演。
   */
  attachedImageAssetIds?: string[];
}

/**
 * 宿主侧对本轮指令“是否明确要求使用某张本地图片作背景”的消歧结果
 */
export type ExplicitImageBackgroundIntent =
  | { kind: 'none' }
  | { kind: 'target'; assetId: string; fileName: string }
  | { kind: 'ambiguous'; candidates: MusicProjectImageAssetSummary[] };

/**
 * 用户待确认的背景图列表，按上次显示顺序解释序号。
 */
export interface DirectorImageClarification {
  /**
   * 澄清消息所属项目。
   */
  projectId: string;
  /**
   * 气泡实际列出的素材顺序。
   */
  candidates: MusicProjectImageAssetSummary[];
}
