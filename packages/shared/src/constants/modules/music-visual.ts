import type {
  AudioTrimRange,
  MusicAudioFxPreset,
  MusicAudioFxPresetMeta,
  MusicBackgroundImageFitMode,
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
  MusicVisualBackgroundImage,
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
 * 音乐视效支持的本地位图背景与参考图格式过滤规则（仅接受安全位图格式）
 */
export const MUSIC_IMAGE_ACCEPT_RULES: readonly string[] = [
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  'image/png',
  'image/jpeg',
  'image/webp',
] as const;

/**
 * 通用创作输入框在音乐视效场景下默认允许的附件格式（音频 + 本地图片）
 */
export const MUSIC_COMPOSER_ACCEPT_RULES: readonly string[] = [
  ...MUSIC_AUDIO_ACCEPT_RULES,
  ...MUSIC_IMAGE_ACCEPT_RULES,
] as const;

/**
 * 允许写入本地 SQLite 的合法图片背景填充模式清单
 */
export const MUSIC_BACKGROUND_IMAGE_FIT_MODES: readonly MusicBackgroundImageFitMode[] = ['cover', 'contain'] as const;

/**
 * 内置图片背景默认构图与动效参数（开启温和压暗与柔和推拉，兼顾原图呈现与白字歌词清晰度）
 */
export const DEFAULT_MUSIC_BACKGROUND_IMAGE_PARAMS: Omit<
  MusicVisualBackgroundImage,
  'assetId' | 'fileName' | 'width' | 'height'
> = {
  fitMode: 'cover',
  focalX: 0.5,
  focalY: 0.5,
  zoom: 1,
  dim: 0.24,
  blur: 0,
  drift: 0.22,
  beatZoom: 0.28,
  panParallax: 0.3,
};

/**
 * 允许写入本地 SQLite 的合法着色器标识清单（含 8 套主力流派着色器、历史兼容着色器、内置图片背景与 AI 自定义着色器）
 */
export const MUSIC_VISUAL_SHADER_IDS: readonly MusicVisualShaderId[] = [
  'prism-aurora',
  'neon-stage',
  'velvet-bokeh',
  'molten-obsidian',
  'golden-dusk',
  'cosmic-nebula',
  'ink-landscape',
  'neon-rain-street',
  'ocean-glow',
  'rain-glass',
  'vinyl-orbit',
  'sonic-terrain',
  'spectrum-matrix',
  'image-backdrop',
  'custom',
  'custom-3d',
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
  'wikimedia',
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
  'bottom-right',
  'center',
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
  { id: 'bottom-right', label: '右下' },
  { id: 'center', label: '居中' },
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
 * 默认导出背压信用窗口大小（YUV420p 1080p 下 6 帧约 18.6 MiB，兼顾吞吐与内存占用）
 */
export const EXPORT_CREDIT_WINDOW = 6;

/**
 * 单个离线预渲染 WAV 字节流体积上限（160 MiB，约 15 分 51 秒 44.1kHz 16-bit 立体声），防止超大音频撑爆内存
 */
export const EXPORT_MAX_RENDERED_WAV_BYTES = 160 * 1024 * 1024;

/**
 * 歌词字号缩放默认倍率（1.0 = 100%）
 */
export const DEFAULT_LYRIC_SCALE = 1;

/**
 * 歌词字号缩放下限倍率（70%）
 */
export const MIN_LYRIC_SCALE = 0.7;

/**
 * 歌词字号缩放上限倍率（160%）
 */
export const MAX_LYRIC_SCALE = 1.6;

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
 * 新建音乐视效项目时的默认场景配置（默认采用流体丝绸极光通用审美基线）
 */
export const DEFAULT_MUSIC_VISUAL_SCENE: MusicVisualScene = {
  aspectRatio: '16:9',
  fps: 60,
  shaderId: 'prism-aurora',
  palette: {
    c1: '#24387a',
    c2: '#52d1b8',
    c3: '#14224a',
    bg: '#0a0f24',
    accent: '#52d1b8',
  },
  intensity: 1,
  speed: 1,
  foregroundMode: 'minimal-cinema',
  lyricStyle: 'focus-depth',
  lyricOffsetSec: 0,
  lyricScale: DEFAULT_LYRIC_SCALE,
  safeAreaPreset: 'none',
  channelWatermark: '',
  moodPrompt: '',
  postFx: { ...DEFAULT_MUSIC_POST_FX },
};

/**
 * 起始页 8 大音乐流派电影级 WebGL2 场景灵感（与纯 TS 渲染内核 GLSL 300 es 着色器一一对应，4×2 一屏画廊）
 */
export const MUSIC_VISUAL_INSPIRATIONS: readonly MusicVisualInspiration[] = [
  {
    id: 'prism-aurora',
    title: '流体丝绸极光',
    subtitle: '域扭曲液态丝绸 · 柔光折射',
    tag: '通用 · 流行 / 氛围',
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
        accent: '#52d1b8',
      },
      foregroundMode: 'sound-rail',
      moodPrompt: '深靛与青碧流体丝绸在暗场缓慢涌动，随人声与低频折射弥散光泽',
    },
  },
  {
    id: 'neon-stage',
    title: '霓虹光柱舞台',
    subtitle: '冰晶激光聚光 · 湿润镜面反射',
    tag: '电音 · EDM / 打击乐',
    prompt: '碳黑暗场演唱会穹顶落下冰晶青与极地冷白体积激光聚光束，湿润镜面舞台地面随重鼓爆发脉冲光浪',
    scene: {
      ...DEFAULT_MUSIC_VISUAL_SCENE,
      aspectRatio: '16:9',
      shaderId: 'neon-stage',
      palette: {
        c1: '#0284c7',
        c2: '#22d3ee',
        c3: '#071a2b',
        bg: '#03070e',
        accent: '#22d3ee',
      },
      foregroundMode: 'sound-rail',
      moodPrompt: '碳黑暗场冰晶青与极地冷白体积激光聚光束，湿润镜面舞台地面随鼓点脉冲反射',
    },
  },
  {
    id: 'velvet-bokeh',
    title: '午夜迷醉柔光',
    subtitle: '暗调勃艮第丝绒 · 柔焦烛光散景',
    tag: 'R&B · 都市深夜 / Slowed',
    prompt: '深邃暗调勃艮第酒红丝绒雾底中漂浮烟熏玫瑰与暖烛光琥珀大光圈散景，营造低眩光微醺午夜酒廊氛围',
    scene: {
      ...DEFAULT_MUSIC_VISUAL_SCENE,
      aspectRatio: '16:9',
      shaderId: 'velvet-bokeh',
      palette: {
        c1: '#3d0f24',
        c2: '#c45478',
        c3: '#1a0712',
        bg: '#070306',
        accent: '#d46a8c',
      },
      foregroundMode: 'vinyl-disc',
      moodPrompt: '深邃暗调勃艮第酒红丝绒雾底中漂浮烟熏玫瑰与烛光琥珀大光圈柔焦散景',
    },
  },
  {
    id: 'molten-obsidian',
    title: '熔金黑曜冲击',
    subtitle: '玄武岩熔金脉络 · 808 余烬火星',
    tag: '嘻哈 · Hip-Hop / Trap',
    prompt: '暗黑哑光雕塑玄武岩地壳在 808 重鼓下裂出赤铜与炽金熔岩脉络，炽热余烬火星随低频冲击波扶摇直上',
    scene: {
      ...DEFAULT_MUSIC_VISUAL_SCENE,
      aspectRatio: '16:9',
      shaderId: 'molten-obsidian',
      palette: {
        c1: '#b82908',
        c2: '#ffaa24',
        c3: '#260b05',
        bg: '#070303',
        accent: '#f59e0b',
      },
      foregroundMode: 'minimal-cinema',
      moodPrompt: '暗黑哑光玄武岩裂隙涌动赤铜与炽金熔岩脉络，808 重鼓掀起余烬火星',
    },
  },
  {
    id: 'golden-dusk',
    title: '暮色丁达尔云海',
    subtitle: '冷暖黄昏云海 · 斜射丁达尔金光',
    tag: '民谣 · 吉他 / 治愈',
    prompt: '冷暮靛天顶与黄金时刻落日交织，暖金镶边暮云间隙斜射出丁达尔体积光束与微尘暖光',
    scene: {
      ...DEFAULT_MUSIC_VISUAL_SCENE,
      aspectRatio: '16:9',
      shaderId: 'golden-dusk',
      palette: {
        c1: '#9c4322',
        c2: '#f7bc62',
        c3: '#2b1612',
        bg: '#101424',
        accent: '#f7c16c',
      },
      foregroundMode: 'minimal-cinema',
      moodPrompt: '冷暖交织的黄金时刻暮色云海，落日穿过云隙洒下丁达尔体积金光',
    },
  },
  {
    id: 'cosmic-nebula',
    title: '深空引力星环',
    subtitle: '引力透镜黑洞 · 钴蓝深空星云',
    tag: '摇滚 · 后摇 / 史诗',
    prompt: '深空钴蓝体积星云与引力透镜黑洞交辉，炽白暖金吸积盘随强拍能量翻涌弯曲成上下双拱光环',
    scene: {
      ...DEFAULT_MUSIC_VISUAL_SCENE,
      aspectRatio: '16:9',
      shaderId: 'cosmic-nebula',
      palette: {
        c1: '#1d4ed8',
        c2: '#93c5fd',
        c3: '#0b183d',
        bg: '#040714',
        accent: '#60a5fa',
      },
      foregroundMode: 'minimal-cinema',
      moodPrompt: '广义相对论引力透镜黑洞环绕炽白与钴蓝吸积盘，背景铺陈浩瀚深空星云',
    },
  },
  {
    id: 'ink-landscape',
    title: '墨韵玉岚山水',
    subtitle: '水墨五重远山 · 玉岚云海胧月',
    tag: '国风 · 钢琴 / 轻音乐',
    prompt: '东方宋画五重松烟水墨远山层叠延展，石青玉岚与流动墨雾缠绕山腰，右上胧月清辉映落静谧寒江',
    scene: {
      ...DEFAULT_MUSIC_VISUAL_SCENE,
      aspectRatio: '16:9',
      shaderId: 'ink-landscape',
      palette: {
        c1: '#235a53',
        c2: '#c5ddd4',
        c3: '#102422',
        bg: '#070d0f',
        accent: '#6ee7b7',
      },
      foregroundMode: 'minimal-cinema',
      moodPrompt: '东方水墨五重远山与石青玉岚云雾流动，右上胧月映照寒江碎银波影',
    },
  },
  {
    id: 'neon-rain-street',
    title: '港风霓虹雨街',
    subtitle: 'CineStill 胶片夜色 · 湿街霓虹倒影',
    tag: 'Lo-Fi · 复古港风 / 爵士',
    prompt: '王家卫胶片质感午夜雨街，猩红翡翠与琥珀橙柔焦霓虹灯箱倒映在湿润黑柏油水洼中，远方车流尾灯慢门拖影',
    scene: {
      ...DEFAULT_MUSIC_VISUAL_SCENE,
      aspectRatio: '16:9',
      shaderId: 'neon-rain-street',
      palette: {
        c1: '#0c3f45',
        c2: '#ff2448',
        c3: '#071b20',
        bg: '#030a0d',
        accent: '#ff4260',
      },
      foregroundMode: 'vinyl-disc',
      moodPrompt: '90年代港风 CineStill 胶片午夜雨街，红绿橙霓虹倒映湿润柏油路面与慢门车流尾灯',
    },
  },
] as const;
