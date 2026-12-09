import type {
  AudioTrimRange,
  MusicAudioFxPreset,
  MusicAudioFxPresetMeta,
  MusicCoverAnchor,
  MusicCoverPlacement,
  MusicCoverSource,
  MusicCoverStyle,
  MusicCoverStyleMeta,
  MusicPostFxConfig,
  MusicPostFxPreset,
  MusicPostFxPresetMeta,
  MusicSectionKind,
  MusicSectionKindMeta,
  MusicTransitionStyle,
  MusicVisualCoverAsset,
  MusicVisualForegroundMode,
  MusicVisualInspiration,
  MusicVisualLyricStyle,
  MusicVisualSafeAreaPreset,
  MusicVisualScene,
  MusicVisualShaderId,
  MusicVisualStoryboard,
} from '../../types/modules/music-visual';

/**
 * 音乐视效支持的音频拖拽与上传格式过滤规则
 */
export const MUSIC_AUDIO_ACCEPT_RULES: readonly string[] = [
  '.mp3',
  '.wav',
  '.flac',
  '.m4a',
  '.aac',
  '.ogg',
  'audio/*',
] as const;

/**
 * 允许写入本地 SQLite 的合法着色器标识清单
 */
export const MUSIC_VISUAL_SHADER_IDS: readonly MusicVisualShaderId[] = [
  'ocean-glow',
  'rain-glass',
  'vinyl-orbit',
  'prism-aurora',
  'sonic-terrain',
  'spectrum-matrix',
  'custom',
] as const;

/**
 * 允许写入本地 SQLite 的合法前景主体模式清单
 */
export const MUSIC_VISUAL_FOREGROUND_MODES: readonly MusicVisualForegroundMode[] = [
  'minimal-cinema',
  'vinyl-disc',
  'sound-rail',
] as const;

/**
 * 允许写入本地 SQLite 的合法歌词排版模式清单
 */
export const MUSIC_VISUAL_LYRIC_STYLES: readonly MusicVisualLyricStyle[] = [
  'focus-depth',
  'cinema-line',
  'editorial-kinetic',
  'hidden',
] as const;

/**
 * 允许写入本地 SQLite 的合法安全区预设清单
 */
export const MUSIC_VISUAL_SAFE_AREA_PRESETS: readonly MusicVisualSafeAreaPreset[] = [
  'none',
  'douyin',
  'bilibili',
  'xiaohongshu',
] as const;

/**
 * 允许写入本地 SQLite 的合法声场音效预设标识清单
 */
export const MUSIC_AUDIO_FX_PRESET_IDS: readonly MusicAudioFxPreset[] = [
  'off',
  '8d-orbit',
  'concert-hall',
  'lofi-vinyl',
  'slowed-reverb',
  'muffled-room',
  'bass-boost',
] as const;

/**
 * 声场音效默认强度（0~1）
 */
export const DEFAULT_AUDIO_FX_INTENSITY = 0.7;

/**
 * Slowed + Reverb 模式的默认慢放倍速
 */
export const DEFAULT_SLOWED_PLAYBACK_RATE = 0.86;

/**
 * 7 态多维空间与氛围声场预设清单（实时 Web Audio 与 OfflineAudioContext 导出同构）
 */
export const MUSIC_AUDIO_FX_PRESETS: readonly MusicAudioFxPresetMeta[] = [
  {
    id: 'off',
    label: '原声高保真',
    shortLabel: '原声',
    subtitle: '纯净无损立体声直出，保留原始混音动态',
    overlayTag: '',
    defaultIntensity: 0,
    defaultPlaybackRate: 1,
  },
  {
    id: '8d-orbit',
    label: '8D 环绕声场',
    shortLabel: '8D',
    subtitle: '耳机 360° 平滑左右环绕 + 轻厅堂空间感，联动画面光向',
    overlayTag: '8D 环绕声场',
    defaultIntensity: 0.72,
    defaultPlaybackRate: 1,
  },
  {
    id: 'concert-hall',
    label: 'Live 万人场馆',
    shortLabel: 'Live',
    subtitle: '宽声场大型体育馆脉冲混响 + 温暖空气感，秒变演唱会现场',
    overlayTag: 'Live 场馆声场',
    defaultIntensity: 0.7,
    defaultPlaybackRate: 1,
  },
  {
    id: 'lofi-vinyl',
    label: '深夜黑胶 Lo-Fi',
    shortLabel: 'Lo-Fi',
    subtitle: '复古温润中频染色 + 细腻黑胶微纹理，治愈深夜电台氛围',
    overlayTag: '黑胶 Lo-Fi 氛围',
    defaultIntensity: 0.68,
    defaultPlaybackRate: 1,
  },
  {
    id: 'slowed-reverb',
    label: 'Slowed + Reverb',
    shortLabel: 'Slowed',
    subtitle: '丝滑降速降调 + 深邃梦幻大混响，歌词与成片时长自动同步',
    overlayTag: 'Slowed + Reverb',
    defaultIntensity: 0.76,
    defaultPlaybackRate: DEFAULT_SLOWED_PLAYBACK_RATE,
  },
  {
    id: 'muffled-room',
    label: '隔壁房间 / 车内',
    shortLabel: '闷响',
    subtitle: '温暖低通隔墙闷响 + 近场反射与低频共振，雨夜沉浸神效',
    overlayTag: '雨夜车内声场',
    defaultIntensity: 0.72,
    defaultPlaybackRate: 1,
  },
  {
    id: 'bass-boost',
    label: '超重低音',
    shortLabel: '重低音',
    subtitle: '80Hz 低频动态增强 + 智能软限幅防破音，同步放大鼓点冲击',
    overlayTag: '超重低音增强',
    defaultIntensity: 0.74,
    defaultPlaybackRate: 1,
  },
] as const;

/**
 * 允许写入本地 SQLite 的合法电影后期档位清单
 */
export const MUSIC_POST_FX_PRESET_IDS: readonly MusicPostFxPreset[] = ['clean', 'cinema', 'live-punch'] as const;

/**
 * 电影后期与虚拟镜头预设目录（同时驱动「AI 增强」控制面板与渲染内核默认值）
 */
export const MUSIC_POST_FX_PRESETS: readonly MusicPostFxPresetMeta[] = [
  {
    id: 'clean',
    label: '纯净原画',
    subtitle: '零后期直出，极致清爽',
    defaults: {
      bloom: 0,
      grain: 0,
      chromaticOnBeat: 0,
      cameraPunch: 0,
    },
  },
  {
    id: 'cinema',
    label: '电影胶片',
    subtitle: '柔光泛光 · 35mm 颗粒 · 柔和推拉',
    defaults: {
      bloom: 0.44,
      grain: 0.28,
      chromaticOnBeat: 0.24,
      cameraPunch: 0.4,
    },
  },
  {
    id: 'live-punch',
    label: '高能现场',
    subtitle: '强泛光 · 强拍色散 · 镜头脉冲爆发',
    defaults: {
      bloom: 0.78,
      grain: 0.34,
      chromaticOnBeat: 0.68,
      cameraPunch: 0.78,
    },
  },
] as const;

/**
 * 新建与旧项目兜底使用的默认电影后期配置（默认开启克制的电影胶片质感）
 */
export const DEFAULT_MUSIC_POST_FX: MusicPostFxConfig = {
  preset: 'cinema',
  bloom: 0.44,
  grain: 0.28,
  chromaticOnBeat: 0.24,
  cameraPunch: 0.4,
};

/**
 * 合法智能封面来源清单
 */
export const MUSIC_COVER_SOURCES: readonly MusicCoverSource[] = [
  'embedded',
  'sibling',
  'itunes',
  'openverse',
  'custom',
  'procedural',
] as const;

/**
 * 合法智能封面前景融合形态清单（严格保留原背景光影）
 */
export const MUSIC_COVER_STYLES: readonly MusicCoverStyle[] = [
  'floating-card',
  'vinyl-sleeve',
  'corner-badge',
] as const;

/**
 * 合法智能封面语义锚点清单
 */
export const MUSIC_COVER_ANCHORS: readonly MusicCoverAnchor[] = [
  'top-left',
  'top-right',
  'center-top',
  'center-left',
  'bottom-left',
] as const;

/**
 * 3 种电影级智能封面前景融合形态元数据（严格保留用户精心调节的原背景光影）
 */
export const MUSIC_COVER_STYLE_PRESETS: readonly MusicCoverStyleMeta[] = [
  {
    id: 'floating-card',
    label: '3D 悬浮卡',
    subtitle: '微透视玻璃卡 · 随 8D 偏转',
  },
  {
    id: 'vinyl-sleeve',
    label: '黑胶封套',
    subtitle: '真封面封套 + 旋转黑胶',
  },
  {
    id: 'corner-badge',
    label: '电影徽标',
    subtitle: '紧凑角标 · 避让中心主体',
  },
] as const;

/**
 * 手动微调封面落位快捷锚点标签
 */
export const MUSIC_COVER_ANCHOR_OPTIONS: readonly { id: MusicCoverAnchor; label: string }[] = [
  { id: 'top-left', label: '左上' },
  { id: 'top-right', label: '右上' },
  { id: 'center-top', label: '中上' },
  { id: 'center-left', label: '左侧' },
  { id: 'bottom-left', label: '左下' },
] as const;

/**
 * 默认智能封面构图落点（未开启时占位）
 */
export const DEFAULT_MUSIC_COVER_PLACEMENT: MusicCoverPlacement = {
  anchor: 'top-left',
  xRatio: 0.16,
  yRatio: 0.28,
  scale: 1,
};

/**
 * 默认智能封面资产配置（严格默认关闭，按需作为视觉加分项开启）
 */
export const DEFAULT_MUSIC_COVER_ASSET: MusicVisualCoverAsset = {
  enabled: false,
  source: 'procedural',
  dataUrl: '',
  style: 'floating-card',
  placementMode: 'auto-ai',
  placement: { ...DEFAULT_MUSIC_COVER_PLACEMENT },
};

/**
 * 允许写入本地 SQLite 的合法歌曲段落类型清单
 */
export const MUSIC_SECTION_KINDS: readonly MusicSectionKind[] = [
  'intro',
  'verse',
  'pre-chorus',
  'chorus',
  'bridge',
  'outro',
] as const;

/**
 * 合法双着色器转场风格清单
 */
export const MUSIC_TRANSITION_STYLES: readonly MusicTransitionStyle[] = [
  'crossfade',
  'beat-flash',
  'zoom-cut',
] as const;

/**
 * 6 种歌曲情绪段落的语义名称与极简分镜条色标配置
 */
export const MUSIC_SECTION_KIND_META: Record<MusicSectionKind, MusicSectionKindMeta> = {
  intro: { id: 'intro', label: '前奏 · 静谧起势', shortLabel: '前奏', color: '#38bdf8' },
  verse: { id: 'verse', label: '主歌 · 叙事推进', shortLabel: '主歌', color: '#42b883' },
  'pre-chorus': { id: 'pre-chorus', label: '预副歌 · 张力爬升', shortLabel: '预副歌', color: '#f59e0b' },
  chorus: { id: 'chorus', label: '副歌 Drop · 情绪爆发', shortLabel: '副歌 Drop', color: '#ec4899' },
  bridge: { id: 'bridge', label: '间奏 · 呼吸过渡', shortLabel: '间奏', color: '#8b5cf6' },
  outro: { id: 'outro', label: '尾奏 · 渐暗收束', shortLabel: '尾奏', color: '#64748b' },
};

/**
 * 默认整曲情绪分镜配置（默认关闭，用户点击一键编排后启用）
 */
export const DEFAULT_MUSIC_STORYBOARD: MusicVisualStoryboard = {
  enabled: false,
  advisor: 'energy-director',
  sections: [],
};

/**
 * 音频默认裁剪与平滑淡入淡出参数
 */
export const DEFAULT_AUDIO_TRIM_RANGE: AudioTrimRange = {
  startSec: 0,
  endSec: 0,
  fadeInSec: 2,
  fadeOutSec: 2,
};

/**
 * 新建音乐视效项目时的默认场景配置（默认采用暗夜海面 3D 波光色板）
 */
export const DEFAULT_MUSIC_VISUAL_SCENE: MusicVisualScene = {
  aspectRatio: '16:9',
  fps: 60,
  shaderId: 'ocean-glow',
  palette: {
    c1: '#175761',
    c2: '#52d6a3',
    c3: '#0e353d',
    bg: '#081a24',
    accent: '#6ee7b7',
  },
  intensity: 1,
  speed: 1,
  foregroundMode: 'minimal-cinema',
  lyricStyle: 'focus-depth',
  lyricOffsetSec: 0,
  safeAreaPreset: 'none',
  channelWatermark: '',
  moodPrompt: '',
  postFx: { ...DEFAULT_MUSIC_POST_FX },
};

/**
 * 起始页首发 6 套电影级 WebGL2 场景灵感（与纯 TS 渲染内核 GLSL 300 es 着色器一一对应）
 */
export const MUSIC_VISUAL_INSPIRATIONS: readonly MusicVisualInspiration[] = [
  {
    id: 'ocean-glow',
    title: '暗夜海面波光',
    subtitle: '3D 液态水面 · 8D 月光',
    tag: '3D 海面',
    prompt: '暗夜深海液态水面起伏，翡翠月光随 8D 声像与低音鼓点荡开柔和涟漪，远空繁星轻闪',
    scene: {
      ...DEFAULT_MUSIC_VISUAL_SCENE,
      aspectRatio: '16:9',
      shaderId: 'ocean-glow',
      palette: {
        c1: '#175761',
        c2: '#52d6a3',
        c3: '#0e353d',
        bg: '#081a24',
        accent: '#6ee7b7',
      },
      foregroundMode: 'minimal-cinema',
      moodPrompt: '暗夜深海液态水面起伏，翡翠月光随 8D 声像与低音鼓点荡开柔和涟漪',
    },
  },
  {
    id: 'prism-aurora',
    title: '流体丝绸极光',
    subtitle: '液态弥散光泽 · 声浪光轨',
    tag: '流体极光',
    prompt: '深靛与青碧流体丝绸在暗场缓慢涌动，高光随人声与低频柔和折射出高级弥散质感',
    scene: {
      ...DEFAULT_MUSIC_VISUAL_SCENE,
      aspectRatio: '16:9',
      shaderId: 'prism-aurora',
      palette: {
        c1: '#24387a',
        c2: '#52d1b8',
        c3: '#14224a',
        bg: '#0a0f24',
        accent: '#7dd3fc',
      },
      foregroundMode: 'sound-rail',
      moodPrompt: '深靛与青碧流体丝绸在暗场缓慢涌动，随人声与低频折射弥散光泽',
    },
  },
  {
    id: 'rain-glass',
    title: '雨夜窗景焦外',
    subtitle: '凝雾玻璃雨滴 · 湿街灯影',
    tag: '雨夜窗景',
    prompt: '午夜凝雾车窗上双层雨滴滑落并划出清晰水痕，窗外城市街灯与湿润路面倒影化作温柔焦外光斑',
    scene: {
      ...DEFAULT_MUSIC_VISUAL_SCENE,
      aspectRatio: '9:16',
      shaderId: 'rain-glass',
      palette: {
        c1: '#1d2742',
        c2: '#d978c8',
        c3: '#141a2e',
        bg: '#0a0d18',
        accent: '#f0abfc',
      },
      foregroundMode: 'vinyl-disc',
      moodPrompt: '午夜凝雾车窗上双层雨滴滑落并划出清晰水痕，窗外街灯与湿润路面倒影化作焦外光斑',
    },
  },
  {
    id: 'vinyl-orbit',
    title: '星际黑洞星环',
    subtitle: '引力透镜双拱 · 暖金吸积盘',
    tag: '引力星环',
    prompt: '深空引力透镜黑洞四周旋转着灼热暖金等离子吸积盘，光线弯曲成上下双拱光环，随低音鼓点呼吸',
    scene: {
      ...DEFAULT_MUSIC_VISUAL_SCENE,
      aspectRatio: '16:9',
      shaderId: 'vinyl-orbit',
      palette: {
        c1: '#8c3712',
        c2: '#ffba52',
        c3: '#3b1508',
        bg: '#080505',
        accent: '#fcd34d',
      },
      foregroundMode: 'minimal-cinema',
      moodPrompt: '深空引力透镜黑洞四周旋转着灼热暖金等离子吸积盘，光线弯曲成上下双拱光环',
    },
  },
  {
    id: 'sonic-terrain',
    title: '全息声浪拓扑',
    subtitle: '激光声波山脊 · 雷达扫描网格',
    tag: '声浪拓扑',
    prompt: '暗黑空间中三十层精密激光声波山脊向远方层叠延伸，中央低音峰谷随鼓点跃动，8D 雷达光束横扫全息拓扑网格',
    scene: {
      ...DEFAULT_MUSIC_VISUAL_SCENE,
      aspectRatio: '16:9',
      shaderId: 'sonic-terrain',
      palette: {
        c1: '#2563eb',
        c2: '#38bdf8',
        c3: '#0b1830',
        bg: '#03060d',
        accent: '#7dd3fc',
      },
      foregroundMode: 'sound-rail',
      moodPrompt: '暗黑空间中层叠推进的精密激光声波山脊，低音峰谷随鼓点跃动，雷达光束横扫全息网格',
    },
  },
  {
    id: 'spectrum-matrix',
    title: '全息频谱矩阵',
    subtitle: '3D 声谱瀑布 · 激光扫描柱阵',
    tag: '频谱矩阵',
    prompt: '暗场中数百根霓虹光柱组成的 3D 频谱瀑布，低音在中央隆起、高频向两翼闪烁，激光扫描线随鼓点掠过柱阵',
    scene: {
      ...DEFAULT_MUSIC_VISUAL_SCENE,
      aspectRatio: '16:9',
      shaderId: 'spectrum-matrix',
      palette: {
        c1: '#8b5cf6',
        c2: '#22d3ee',
        c3: '#1e1b4b',
        bg: '#04050d',
        accent: '#67e8f9',
      },
      foregroundMode: 'minimal-cinema',
      moodPrompt: '暗场中霓虹光柱组成的 3D 频谱瀑布，低音在中央隆起、高频向两翼闪烁，激光扫描线随鼓点掠过',
    },
  },
] as const;
