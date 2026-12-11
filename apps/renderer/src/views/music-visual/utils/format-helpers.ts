import type { CSSProperties } from 'vue';
import {
  DEFAULT_AUDIO_FX_INTENSITY,
  DEFAULT_AUDIO_TRIM_RANGE,
  MUSIC_AUDIO_FX_PRESETS,
  MUSIC_POST_FX_PRESETS,
  MUSIC_VISUAL_INSPIRATIONS,
} from '@prism-reel/shared';
import type {
  MusicAudioFxPreset,
  MusicAudioFxPresetMeta,
  MusicPostFxPreset,
  MusicPostFxPresetMeta,
  MusicStoryboardSection,
  MusicVisualAudioMeta,
  MusicVisualSafeAreaPreset,
  MusicVisualShaderId,
  ThemePalette,
} from '@prism-reel/shared';

import type { ComposerAttachment } from '@/types';

const LEGACY_SHADER_LABELS: readonly [MusicVisualShaderId, string][] = [
  ['ocean-glow', '暗夜海面波光'],
  ['rain-glass', '雨夜窗景焦外'],
  ['vinyl-orbit', '星际黑洞星环'],
  ['sonic-terrain', '全息声浪拓扑'],
  ['spectrum-matrix', '全息频谱矩阵'],
];

const SHADER_LABEL_MAP = new Map<MusicVisualShaderId, string>([
  ...LEGACY_SHADER_LABELS,
  ...MUSIC_VISUAL_INSPIRATIONS.map((item): [MusicVisualShaderId, string] => [item.scene.shaderId, item.title]),
  ['image-backdrop', '本地图片背景'],
  ['custom', 'AI 自定义着色器'],
  ['custom-3d', 'AI 3D 舞台'],
]);

const SAFE_AREA_LABEL_MAP: Record<MusicVisualSafeAreaPreset, string> = {
  none: '安全区',
  douyin: '抖音安全区',
  bilibili: 'B 站安全区',
  xiaohongshu: '小红书安全区',
};

/**
 * 解析着色器 ID 对应的中文展示名
 *
 * @param shaderId 场景着色器标识
 */
export const getShaderDisplayName = (shaderId: MusicVisualShaderId): string => {
  return SHADER_LABEL_MAP.get(shaderId) ?? shaderId;
};

/**
 * 统一分镜列表、工具栏和时间轴的画面说明，保留原图运镜及曲目专属源码的区分。
 *
 * @param section 当前段落及其场景增量设置。
 * @returns 可直接用于界面展示的背景短标签。
 */
export const formatStoryboardSectionBackground = (section: MusicStoryboardSection): string => {
  const { shaderId, backgroundImagePatch: camera, customShaderKey, camera3dPatch } = section.scenePatch;
  if (shaderId === 'custom-3d' || camera3dPatch) return '3D 镜头运镜';
  if (shaderId === 'image-backdrop') {
    if (camera?.fitMode === 'contain') return '原图全景';
    return (camera?.zoom ?? 1) > 1.1 ? '原图推近' : '原图运镜';
  }
  if (shaderId === 'custom') {
    if (customShaderKey === 'main') return '主场景专属画面';
    if (customShaderKey === 'chorus') return '副歌专属画面';
    return '曲目专属画面';
  }
  return shaderId ? getShaderDisplayName(shaderId) : '延续项目基准';
};

const AUDIO_FX_META_MAP = new Map<MusicAudioFxPreset, MusicAudioFxPresetMeta>(
  MUSIC_AUDIO_FX_PRESETS.map((item) => [item.id, item])
);

/**
 * 解析多维声场预设对应的元数据（展示名、简称与前景标签）
 *
 * @param preset 声场预设标识
 */
export const getAudioFxPresetMeta = (preset: MusicAudioFxPreset): MusicAudioFxPresetMeta => {
  return AUDIO_FX_META_MAP.get(preset) ?? MUSIC_AUDIO_FX_PRESETS[0]!;
};

const POST_FX_META_MAP = new Map<MusicPostFxPreset, MusicPostFxPresetMeta>(
  MUSIC_POST_FX_PRESETS.map((item) => [item.id, item])
);

/**
 * 解析电影后期预设对应的中文元数据（档位名、简述与默认光学参数）
 *
 * @param preset 电影后期预设标识
 */
export const getPostFxPresetMeta = (preset: MusicPostFxPreset): MusicPostFxPresetMeta => {
  return POST_FX_META_MAP.get(preset) ?? MUSIC_POST_FX_PRESETS[1]!;
};

/**
 * 解析安全区预设对应的中文短标签
 *
 * @param preset 平台安全区预设
 */
export const getSafeAreaDisplayName = (preset: MusicVisualSafeAreaPreset): string => {
  return SAFE_AREA_LABEL_MAP[preset];
};

export { formatTimecode } from '@/utils/modules/timecode';

/**
 * 将时间戳格式化为克制的相对时间文本
 *
 * @param timestamp 毫秒级时间戳
 */
export const formatRelativeTime = (timestamp: number): string => {
  if (!Number.isFinite(timestamp) || timestamp <= 0) {
    return '';
  }

  const diffMs = Math.max(0, Date.now() - timestamp);
  const diffMinutes = Math.floor(diffMs / 60_000);
  if (diffMinutes < 1) {
    return '刚刚';
  }
  if (diffMinutes < 60) {
    return `${diffMinutes} 分钟前`;
  }

  const diffHours = Math.floor(diffMinutes / 60);
  if (diffHours < 24) {
    return `${diffHours} 小时前`;
  }

  const diffDays = Math.floor(diffHours / 24);
  if (diffDays === 1) {
    return '昨天';
  }
  if (diffDays < 7) {
    return `${diffDays} 天前`;
  }

  const date = new Date(timestamp);
  return `${date.getMonth() + 1}/${date.getDate()}`;
};

/**
 * 在尚未生成真实 WebGL2 截帧前，按场景色板构造克制的哑光预览底图样式
 *
 * @param palette 场景五色色板
 */
export const buildAmbientPreviewStyle = (palette: ThemePalette): CSSProperties => ({
  backgroundColor: palette.bg,
  backgroundImage: [
    `radial-gradient(68% 68% at 24% 28%, ${palette.c1}88 0%, transparent 72%)`,
    `radial-gradient(60% 62% at 78% 26%, ${palette.c2}70 0%, transparent 70%)`,
    `radial-gradient(74% 64% at 54% 88%, ${palette.c3}99 0%, transparent 76%)`,
  ].join(', '),
});

/**
 * 从拖拽或选择的音频附件构造初始 MusicVisualAudioMeta，自动尝试按「歌手 - 歌名」拆分展示文案
 *
 * @param attachment 通用输入框或文件选择器提供的音频附件
 * @param enable8D 当前是否默认开启 8D 环绕声场
 */
export const buildAudioMetaFromAttachment = (
  attachment: ComposerAttachment,
  enable8D: boolean
): MusicVisualAudioMeta => {
  const baseName = attachment.name.replace(/\.[^.]+$/, '').trim() || '未命名曲目';
  const splitMatch = baseName.match(/^(.+?)\s*[-—–]\s*(.+)$/);

  return {
    sourceId: crypto.randomUUID(),
    fileName: attachment.name,
    localPath: attachment.localPath,
    durationSec: 0,
    artist: splitMatch?.[1]?.trim() ?? '',
    trackTitle: splitMatch?.[2]?.trim() ?? baseName,
    trim: { ...DEFAULT_AUDIO_TRIM_RANGE },
    enable8D,
    panSpeedHz: 0.16,
    reverbMix: 0.28,
    fxPreset: enable8D ? '8d-orbit' : 'off',
    fxIntensity: enable8D ? DEFAULT_AUDIO_FX_INTENSITY : 0,
    playbackRate: 1,
  };
};
