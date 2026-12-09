import type {
  AudioTrimRange,
  MusicVisualForegroundMode,
  MusicVisualInspiration,
  MusicVisualLyricStyle,
  MusicVisualSafeAreaPreset,
  MusicVisualScene,
  MusicVisualShaderId,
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
