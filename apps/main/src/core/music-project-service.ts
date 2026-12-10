import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import {
  DEFAULT_AUDIO_FX_INTENSITY,
  DEFAULT_AUDIO_TRIM_RANGE,
  DEFAULT_LYRIC_SCALE,
  DEFAULT_MUSIC_BACKGROUND_IMAGE_PARAMS,
  DEFAULT_MUSIC_COVER_ASSET,
  DEFAULT_MUSIC_COVER_PLACEMENT,
  DEFAULT_MUSIC_POST_FX,
  DEFAULT_MUSIC_VISUAL_SCENE,
  DEFAULT_SLOWED_PLAYBACK_RATE,
  MAX_LYRIC_SCALE,
  MIN_LYRIC_SCALE,
  MUSIC_AUDIO_FX_PRESET_IDS,
  MUSIC_BACKGROUND_IMAGE_FIT_MODES,
  MUSIC_COVER_ANCHORS,
  MUSIC_COVER_SOURCES,
  MUSIC_COVER_STYLES,
  MUSIC_POST_FX_PRESET_IDS,
  MUSIC_SECTION_KINDS,
  MUSIC_TRANSITION_STYLES,
  MUSIC_VISUAL_FOREGROUND_MODES,
  MUSIC_VISUAL_LYRIC_STYLES,
  MUSIC_VISUAL_SAFE_AREA_PRESETS,
  MUSIC_VISUAL_SHADER_IDS,
} from '@prism-reel/shared';
import type {
  AspectRatio,
  AudioTrimRange,
  LyricLine,
  LyricWordSpan,
  MusicAudioFxPreset,
  MusicBackgroundImageFitMode,
  MusicCoverAnchor,
  MusicCoverPlacement,
  MusicCoverPlacementMode,
  MusicCoverSource,
  MusicCoverStyle,
  MusicDirectorMessage,
  MusicDirectorShaderStatus,
  MusicPostFxConfig,
  MusicPostFxPreset,
  MusicSectionKind,
  MusicStoryboardSection,
  MusicStoryboardSectionPatch,
  MusicTransitionStyle,
  MusicVisualAudioMeta,
  MusicVisualBackgroundImage,
  MusicVisualCoverAsset,
  MusicVisualForegroundMode,
  MusicVisualLyricStyle,
  MusicVisualProject,
  MusicVisualSafeAreaPreset,
  MusicVisualScene,
  MusicVisualShaderId,
  MusicVisualStoryboard,
  MusicVisualTemplate,
  ThemePalette,
} from '@prism-reel/shared';

import type { MusicDirectorMessageRow, MusicProjectRow, MusicTemplateRow } from '@/types';

import { getDatabase } from './database-service';
import {
  buildTemplateAssetOwnerId,
  cleanupProjectImageAssets,
  copyProjectImageAsset,
  readProjectImageAsset,
} from './music-asset-service';
import { sanitizeAssetAttribution, stripLocalPathsFromText } from './music-asset-store';

const ASPECT_RATIO_SET = new Set<AspectRatio>(['16:9', '9:16', '1:1']);
const SHADER_ID_SET = new Set<string>(MUSIC_VISUAL_SHADER_IDS);
const FOREGROUND_SET = new Set<string>(MUSIC_VISUAL_FOREGROUND_MODES);
const LYRIC_STYLE_SET = new Set<string>(MUSIC_VISUAL_LYRIC_STYLES);
const SAFE_AREA_SET = new Set<string>(MUSIC_VISUAL_SAFE_AREA_PRESETS);
const AUDIO_FX_PRESET_SET = new Set<string>(MUSIC_AUDIO_FX_PRESET_IDS);
const POST_FX_PRESET_SET = new Set<string>(MUSIC_POST_FX_PRESET_IDS);
const COVER_SOURCE_SET = new Set<string>(MUSIC_COVER_SOURCES);
const COVER_STYLE_SET = new Set<string>(MUSIC_COVER_STYLES);
const COVER_ANCHOR_SET = new Set<string>(MUSIC_COVER_ANCHORS);
const SECTION_KIND_SET = new Set<string>(MUSIC_SECTION_KINDS);
const TRANSITION_STYLE_SET = new Set<string>(MUSIC_TRANSITION_STYLES);
const BACKGROUND_IMAGE_FIT_SET = new Set<string>(MUSIC_BACKGROUND_IMAGE_FIT_MODES);
const BUILTIN_SHADER_SET = new Set<string>(
  MUSIC_VISUAL_SHADER_IDS.filter((id) => id !== 'custom' && id !== 'image-backdrop')
);
const SHADER_STATUS_SET = new Set<MusicDirectorShaderStatus>([
  'none',
  'builtin',
  'image-backdrop',
  'custom-ok',
  'custom-repaired',
  'custom-fallback',
]);

/**
 * 封面截图 Data URL 最大允许长度（约 768KB，兼顾项目封面与智能专辑封面安全持久化）
 */
const MAX_COVER_DATA_URL_LENGTH = 768 * 1024;

/**
 * 将数值约束到指定闭区间，遇到非法数字时回退默认值
 */
const clampNumber = (value: unknown, min: number, max: number, fallback: number): number => {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return fallback;
  }
  return Math.min(Math.max(value, min), max);
};

/**
 * 安全解析字符串并限制长度
 */
const sanitizeText = (value: unknown, maxLength: number, fallback = ''): string => {
  if (typeof value !== 'string') {
    return fallback;
  }
  return value.trim().slice(0, maxLength);
};

/**
 * 校验非空标识文本（如主键 ID、模板名）
 */
const requireText = (value: unknown, label: string, maxLength: number): string => {
  const normalized = sanitizeText(value, maxLength);
  if (!normalized) {
    throw new Error(`${label}不能为空。`);
  }
  return normalized;
};

/**
 * 校验并规范化封面 Data URL，仅接受安全的位图 data:image 协议或空串
 */
const sanitizeCoverDataUrl = (value: unknown, fallback = ''): string => {
  if (typeof value !== 'string') {
    return fallback;
  }
  const trimmed = value.trim();
  if (!trimmed) {
    return '';
  }
  if (trimmed.length > MAX_COVER_DATA_URL_LENGTH) {
    throw new Error('封面图片体积过大，已拒绝保存。');
  }
  if (!/^data:image\/(png|jpeg|webp);base64,[a-z0-9+/=]+$/i.test(trimmed)) {
    return fallback;
  }
  return trimmed;
};

/**
 * 校验并补齐五色色板字段
 */
const sanitizePalette = (raw: unknown, base: ThemePalette): ThemePalette => {
  if (!raw || typeof raw !== 'object') {
    return { ...base };
  }
  const candidate = raw as Record<string, unknown>;
  const pickHex = (value: unknown, fallback: string): string => {
    if (typeof value === 'string' && /^#[0-9a-f]{3,8}$/i.test(value.trim())) {
      return value.trim();
    }
    return fallback;
  };

  return {
    c1: pickHex(candidate.c1, base.c1),
    c2: pickHex(candidate.c2, base.c2),
    c3: pickHex(candidate.c3, base.c3),
    bg: pickHex(candidate.bg, base.bg),
    accent: pickHex(candidate.accent, base.accent),
  };
};

/**
 * 校验并规整 WebGL2 电影后期与虚拟镜头配置，缺省或非法字段安全回退基准配置
 */
const sanitizePostFx = (raw: unknown, base: MusicPostFxConfig = DEFAULT_MUSIC_POST_FX): MusicPostFxConfig => {
  if (!raw || typeof raw !== 'object') {
    return { ...base };
  }
  const candidate = raw as Record<string, unknown>;
  const preset: MusicPostFxPreset =
    typeof candidate.preset === 'string' && POST_FX_PRESET_SET.has(candidate.preset)
      ? (candidate.preset as MusicPostFxPreset)
      : base.preset;

  return {
    preset,
    bloom: clampNumber(candidate.bloom, 0, 1, base.bloom),
    grain: clampNumber(candidate.grain, 0, 1, base.grain),
    chromaticOnBeat: clampNumber(candidate.chromaticOnBeat, 0, 1, base.chromaticOnBeat),
    cameraPunch: clampNumber(candidate.cameraPunch, 0, 1, base.cameraPunch),
  };
};

/**
 * 校验并规整按需开启的智能封面资产与构图落点配置（未传入或未启用时安全保持关闭态）
 */
const sanitizeCoverAsset = (raw: unknown, basePalette: ThemePalette): MusicVisualCoverAsset | undefined => {
  if (!raw || typeof raw !== 'object') {
    return undefined;
  }

  const candidate = raw as Record<string, unknown>;
  const enabled = candidate.enabled === true;
  const source: MusicCoverSource =
    typeof candidate.source === 'string' && COVER_SOURCE_SET.has(candidate.source)
      ? (candidate.source as MusicCoverSource)
      : DEFAULT_MUSIC_COVER_ASSET.source;
  const style: MusicCoverStyle =
    typeof candidate.style === 'string' && COVER_STYLE_SET.has(candidate.style)
      ? (candidate.style as MusicCoverStyle)
      : DEFAULT_MUSIC_COVER_ASSET.style;
  const placementMode: MusicCoverPlacementMode = candidate.placementMode === 'manual' ? 'manual' : 'auto-ai';

  let safeDataUrl: string;
  try {
    safeDataUrl = sanitizeCoverDataUrl(candidate.dataUrl, '');
  } catch {
    safeDataUrl = '';
  }

  const rawPlacement =
    candidate.placement && typeof candidate.placement === 'object'
      ? (candidate.placement as Record<string, unknown>)
      : {};
  const anchor: MusicCoverAnchor =
    typeof rawPlacement.anchor === 'string' && COVER_ANCHOR_SET.has(rawPlacement.anchor)
      ? (rawPlacement.anchor as MusicCoverAnchor)
      : DEFAULT_MUSIC_COVER_PLACEMENT.anchor;
  const reason = sanitizeText(rawPlacement.reason, 160);
  const placement: MusicCoverPlacement = {
    anchor,
    xRatio: clampNumber(rawPlacement.xRatio, 0.08, 0.92, DEFAULT_MUSIC_COVER_PLACEMENT.xRatio),
    yRatio: clampNumber(rawPlacement.yRatio, 0.1, 0.88, DEFAULT_MUSIC_COVER_PLACEMENT.yRatio),
    scale: clampNumber(rawPlacement.scale, 0.65, 1.35, DEFAULT_MUSIC_COVER_PLACEMENT.scale),
    ...(reason ? { reason } : {}),
  };

  const attribution = sanitizeText(candidate.attribution, 200);
  const extractedPalette =
    candidate.extractedPalette && typeof candidate.extractedPalette === 'object'
      ? sanitizePalette(candidate.extractedPalette, basePalette)
      : undefined;

  return {
    enabled: enabled && Boolean(safeDataUrl),
    source,
    dataUrl: safeDataUrl,
    style,
    placementMode,
    placement,
    ...(attribution ? { attribution } : {}),
    ...(extractedPalette ? { extractedPalette } : {}),
  };
};

/**
 * 校验并规整内置参数化本地图片背景配置（仅存受控资产 ID 与构图/律动参数，不存 Base64）
 */
const sanitizeBackgroundImage = (raw: unknown): MusicVisualBackgroundImage | undefined => {
  if (!raw || typeof raw !== 'object') {
    return undefined;
  }
  const candidate = raw as Record<string, unknown>;
  const assetId = sanitizeText(candidate.assetId, 120);
  if (!assetId || !/^[a-zA-Z0-9_-]{4,120}$/.test(assetId)) {
    return undefined;
  }

  const fitMode: MusicBackgroundImageFitMode =
    typeof candidate.fitMode === 'string' && BACKGROUND_IMAGE_FIT_SET.has(candidate.fitMode)
      ? (candidate.fitMode as MusicBackgroundImageFitMode)
      : DEFAULT_MUSIC_BACKGROUND_IMAGE_PARAMS.fitMode;

  const round2 = (value: number): number => Math.round(value * 100) / 100;
  const attribution = sanitizeAssetAttribution(candidate.attribution);

  return {
    assetId,
    fileName: sanitizeText(candidate.fileName, 180, 'image.png') || 'image.png',
    width: Math.round(clampNumber(candidate.width, 1, 16384, 1920)),
    height: Math.round(clampNumber(candidate.height, 1, 16384, 1080)),
    fitMode,
    focalX: round2(clampNumber(candidate.focalX, 0, 1, DEFAULT_MUSIC_BACKGROUND_IMAGE_PARAMS.focalX)),
    focalY: round2(clampNumber(candidate.focalY, 0, 1, DEFAULT_MUSIC_BACKGROUND_IMAGE_PARAMS.focalY)),
    zoom: round2(clampNumber(candidate.zoom, 1, 2.2, DEFAULT_MUSIC_BACKGROUND_IMAGE_PARAMS.zoom)),
    dim: round2(clampNumber(candidate.dim, 0, 0.85, DEFAULT_MUSIC_BACKGROUND_IMAGE_PARAMS.dim)),
    blur: round2(clampNumber(candidate.blur, 0, 1, DEFAULT_MUSIC_BACKGROUND_IMAGE_PARAMS.blur)),
    drift: round2(clampNumber(candidate.drift, 0, 1, DEFAULT_MUSIC_BACKGROUND_IMAGE_PARAMS.drift)),
    beatZoom: round2(clampNumber(candidate.beatZoom, 0, 1, DEFAULT_MUSIC_BACKGROUND_IMAGE_PARAMS.beatZoom)),
    panParallax: round2(clampNumber(candidate.panParallax, 0, 1, DEFAULT_MUSIC_BACKGROUND_IMAGE_PARAMS.panParallax)),
    ...(attribution ? { attribution } : {}),
  };
};

/**
 * 校验并规整整曲情绪分镜剧本配置，确保所有时间边界、着色器 ID 与转场风格安全可控
 */
const sanitizeStoryboard = (raw: unknown): MusicVisualStoryboard | undefined => {
  if (!raw || typeof raw !== 'object') {
    return undefined;
  }

  const candidate = raw as Record<string, unknown>;
  const enabled = candidate.enabled === true;
  const advisor = candidate.advisor === 'ai-director' ? 'ai-director' : 'energy-director';
  const summary = sanitizeText(candidate.summary, 160);
  const rawSections = Array.isArray(candidate.sections) ? candidate.sections : [];

  const sections: MusicStoryboardSection[] = [];
  for (let i = 0; i < rawSections.length && sections.length < 16; i += 1) {
    const item = rawSections[i];
    if (!item || typeof item !== 'object') {
      continue;
    }
    const obj = item as Record<string, unknown>;
    const startSec = clampNumber(obj.startSec, 0, 7200, 0);
    const endSec = clampNumber(obj.endSec, startSec + 0.5, 7200, startSec + 4);
    const kind: MusicSectionKind =
      typeof obj.kind === 'string' && SECTION_KIND_SET.has(obj.kind) ? (obj.kind as MusicSectionKind) : 'verse';
    const transition: MusicTransitionStyle =
      typeof obj.transition === 'string' && TRANSITION_STYLE_SET.has(obj.transition)
        ? (obj.transition as MusicTransitionStyle)
        : 'crossfade';
    const rawPatch =
      obj.scenePatch && typeof obj.scenePatch === 'object' ? (obj.scenePatch as Record<string, unknown>) : {};
    const scenePatch: MusicStoryboardSectionPatch = {};

    if (typeof rawPatch.shaderId === 'string' && BUILTIN_SHADER_SET.has(rawPatch.shaderId)) {
      scenePatch.shaderId = rawPatch.shaderId as Exclude<MusicVisualShaderId, 'custom'>;
    }
    if (rawPatch.palette && typeof rawPatch.palette === 'object') {
      const pObj = rawPatch.palette as Record<string, unknown>;
      const palPatch: Partial<ThemePalette> = {};
      for (const key of ['bg', 'c1', 'c2', 'c3', 'accent'] as const) {
        if (typeof pObj[key] === 'string' && /^#[0-9a-f]{3,8}$/i.test(pObj[key].trim())) {
          palPatch[key] = pObj[key].trim();
        }
      }
      if (Object.keys(palPatch).length > 0) {
        scenePatch.palette = palPatch;
      }
    }
    if (typeof rawPatch.foregroundMode === 'string' && FOREGROUND_SET.has(rawPatch.foregroundMode)) {
      scenePatch.foregroundMode = rawPatch.foregroundMode as MusicVisualForegroundMode;
    }
    if (typeof rawPatch.lyricStyle === 'string' && LYRIC_STYLE_SET.has(rawPatch.lyricStyle)) {
      scenePatch.lyricStyle = rawPatch.lyricStyle as MusicVisualLyricStyle;
    }
    if (typeof rawPatch.intensity === 'number' && Number.isFinite(rawPatch.intensity)) {
      scenePatch.intensity = clampNumber(rawPatch.intensity, 0.2, 1.6, 1);
    }
    if (typeof rawPatch.speed === 'number' && Number.isFinite(rawPatch.speed)) {
      scenePatch.speed = clampNumber(rawPatch.speed, 0.3, 2, 1);
    }
    if (typeof rawPatch.postFxPreset === 'string' && POST_FX_PRESET_SET.has(rawPatch.postFxPreset)) {
      scenePatch.postFxPreset = rawPatch.postFxPreset as MusicPostFxPreset;
    }

    sections.push({
      id: sanitizeText(obj.id, 48) || `sec-${i + 1}`,
      kind,
      label: sanitizeText(obj.label, 48) || `段落 ${i + 1}`,
      startSec: Math.round(startSec * 100) / 100,
      endSec: Math.round(endSec * 100) / 100,
      avgEnergy: clampNumber(obj.avgEnergy, 0, 1, 0.5),
      transition,
      transitionSec: clampNumber(obj.transitionSec, 0.25, 2, 0.7),
      scenePatch,
    });
  }

  sections.sort((a, b) => a.startSec - b.startSec);

  return {
    enabled: enabled && sections.length > 0,
    ...(summary ? { summary } : {}),
    advisor,
    sections,
  };
};

/**
 * 校验并合并场景配置，缺失或越界字段均安全回退基准场景
 */
const sanitizeScene = (raw: unknown, base: MusicVisualScene = DEFAULT_MUSIC_VISUAL_SCENE): MusicVisualScene => {
  if (!raw || typeof raw !== 'object') {
    return { ...base, palette: { ...base.palette } };
  }

  const candidate = raw as Record<string, unknown>;
  const aspectRatio: AspectRatio =
    typeof candidate.aspectRatio === 'string' && ASPECT_RATIO_SET.has(candidate.aspectRatio as AspectRatio)
      ? (candidate.aspectRatio as AspectRatio)
      : base.aspectRatio;
  const shaderId: MusicVisualShaderId =
    typeof candidate.shaderId === 'string' && SHADER_ID_SET.has(candidate.shaderId)
      ? (candidate.shaderId as MusicVisualShaderId)
      : base.shaderId;
  const foregroundMode: MusicVisualForegroundMode =
    typeof candidate.foregroundMode === 'string' && FOREGROUND_SET.has(candidate.foregroundMode)
      ? (candidate.foregroundMode as MusicVisualForegroundMode)
      : base.foregroundMode;
  const lyricStyle: MusicVisualLyricStyle =
    typeof candidate.lyricStyle === 'string' && LYRIC_STYLE_SET.has(candidate.lyricStyle)
      ? (candidate.lyricStyle as MusicVisualLyricStyle)
      : base.lyricStyle;
  const safeAreaPreset: MusicVisualSafeAreaPreset =
    typeof candidate.safeAreaPreset === 'string' && SAFE_AREA_SET.has(candidate.safeAreaPreset)
      ? (candidate.safeAreaPreset as MusicVisualSafeAreaPreset)
      : base.safeAreaPreset;

  const customFragmentShader =
    typeof candidate.customFragmentShader === 'string'
      ? candidate.customFragmentShader.slice(0, 64 * 1024)
      : base.customFragmentShader;

  const sanitizedPalette = sanitizePalette(candidate.palette, base.palette);
  const sanitizedCover = sanitizeCoverAsset(candidate.cover ?? base.cover, sanitizedPalette);
  const sanitizedBackgroundImage =
    candidate.backgroundImage === null
      ? undefined
      : sanitizeBackgroundImage(
          candidate.backgroundImage !== undefined ? candidate.backgroundImage : base.backgroundImage
        );
  const sanitizedStoryboard = sanitizeStoryboard(candidate.storyboard ?? base.storyboard);

  return {
    aspectRatio,
    fps: clampNumber(candidate.fps, 24, 60, base.fps),
    shaderId,
    ...(customFragmentShader ? { customFragmentShader } : {}),
    palette: sanitizedPalette,
    intensity: clampNumber(candidate.intensity, 0.2, 1.6, base.intensity),
    speed: clampNumber(candidate.speed, 0.3, 2, base.speed),
    foregroundMode,
    lyricStyle,
    lyricOffsetSec: clampNumber(candidate.lyricOffsetSec, -30, 30, base.lyricOffsetSec),
    lyricScale:
      Math.round(
        clampNumber(candidate.lyricScale, MIN_LYRIC_SCALE, MAX_LYRIC_SCALE, base.lyricScale ?? DEFAULT_LYRIC_SCALE) *
          100
      ) / 100,
    safeAreaPreset,
    channelWatermark: sanitizeText(candidate.channelWatermark, 40, base.channelWatermark),
    moodPrompt: sanitizeText(candidate.moodPrompt, 1200, base.moodPrompt),
    postFx: sanitizePostFx(candidate.postFx, base.postFx ?? DEFAULT_MUSIC_POST_FX),
    ...(sanitizedCover ? { cover: sanitizedCover } : {}),
    ...(sanitizedBackgroundImage ? { backgroundImage: sanitizedBackgroundImage } : {}),
    ...(sanitizedStoryboard ? { storyboard: sanitizedStoryboard } : {}),
  };
};

/**
 * 校验并规范化音频裁剪区间
 */
const sanitizeTrimRange = (raw: unknown): AudioTrimRange => {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_AUDIO_TRIM_RANGE };
  }
  const candidate = raw as Record<string, unknown>;
  const startSec = clampNumber(candidate.startSec, 0, 7200, DEFAULT_AUDIO_TRIM_RANGE.startSec);
  const rawEnd = clampNumber(candidate.endSec, 0, 7200, DEFAULT_AUDIO_TRIM_RANGE.endSec);
  const endSec = rawEnd > 0 && rawEnd <= startSec ? 0 : rawEnd;

  return {
    startSec,
    endSec,
    fadeInSec: clampNumber(candidate.fadeInSec, 0, 10, DEFAULT_AUDIO_TRIM_RANGE.fadeInSec),
    fadeOutSec: clampNumber(candidate.fadeOutSec, 0, 10, DEFAULT_AUDIO_TRIM_RANGE.fadeOutSec),
  };
};

/**
 * 校验并规范化音频元信息与 8D 声场设置
 */
const sanitizeAudioMeta = (raw: unknown): MusicVisualAudioMeta | null => {
  if (raw === null || raw === undefined) {
    return null;
  }
  if (typeof raw !== 'object') {
    return null;
  }

  const candidate = raw as Record<string, unknown>;
  const fileName = sanitizeText(candidate.fileName, 260);
  if (!fileName) {
    return null;
  }

  const fallbackTitle = fileName.replace(/\.[^.]+$/, '') || '未命名曲目';
  const localPath =
    typeof candidate.localPath === 'string' && candidate.localPath.trim() ? candidate.localPath.trim() : null;

  const enable8DFlag = candidate.enable8D === true;
  const fxPreset: MusicAudioFxPreset =
    typeof candidate.fxPreset === 'string' && AUDIO_FX_PRESET_SET.has(candidate.fxPreset)
      ? (candidate.fxPreset as MusicAudioFxPreset)
      : enable8DFlag
        ? '8d-orbit'
        : 'off';
  const fxIntensity = clampNumber(candidate.fxIntensity, 0, 1, DEFAULT_AUDIO_FX_INTENSITY);
  const playbackRate =
    fxPreset === 'slowed-reverb' ? clampNumber(candidate.playbackRate, 0.78, 0.94, DEFAULT_SLOWED_PLAYBACK_RATE) : 1;

  return {
    fileName,
    localPath,
    durationSec: clampNumber(candidate.durationSec, 0, 7200, 0),
    trackTitle: sanitizeText(candidate.trackTitle, 120, fallbackTitle) || fallbackTitle,
    artist: sanitizeText(candidate.artist, 120, ''),
    trim: sanitizeTrimRange(candidate.trim),
    enable8D: fxPreset === '8d-orbit',
    panSpeedHz: clampNumber(candidate.panSpeedHz, 0.05, 1, 0.16),
    reverbMix: clampNumber(candidate.reverbMix, 0, 1, 0.28),
    fxPreset,
    fxIntensity,
    playbackRate,
  };
};

/**
 * 校验并过滤单语歌词时间轴数组
 */
const sanitizeLyrics = (raw: unknown): LyricLine[] => {
  if (!Array.isArray(raw)) {
    return [];
  }

  const result: LyricLine[] = [];
  for (const item of raw) {
    if (result.length >= 2000) {
      break;
    }
    if (!item || typeof item !== 'object') {
      continue;
    }
    const candidate = item as Record<string, unknown>;
    const text = sanitizeText(candidate.text, 240);
    if (!text) {
      continue;
    }
    const lineTimeSec = clampNumber(candidate.timeSec, 0, 7200, 0);
    let sanitizedWords: LyricWordSpan[] | undefined;
    if (Array.isArray(candidate.words) && candidate.words.length > 0) {
      const parsedWords: LyricWordSpan[] = [];
      for (const rawWord of candidate.words) {
        if (parsedWords.length >= 120) {
          break;
        }
        if (!rawWord || typeof rawWord !== 'object') {
          continue;
        }
        const wObj = rawWord as Record<string, unknown>;
        const wText = typeof wObj.text === 'string' ? wObj.text.slice(0, 64) : '';
        if (!wText) {
          continue;
        }
        const startSec = clampNumber(wObj.startSec, 0, 7200, lineTimeSec);
        const endSec = Math.max(startSec, clampNumber(wObj.endSec, 0, 7200, startSec + 0.25));
        parsedWords.push({ startSec, endSec, text: wText });
      }
      if (parsedWords.length > 0) {
        sanitizedWords = parsedWords;
      }
    }
    result.push({
      timeSec: lineTimeSec,
      text,
      ...(sanitizedWords ? { words: sanitizedWords } : {}),
    });
  }

  return result.sort((left, right) => left.timeSec - right.timeSec);
};

/**
 * 安全反序列化 JSON 字段，防止历史损坏数据阻塞整个列表加载
 */
const safeJsonParse = (raw: string, fallback: unknown): unknown => {
  if (!raw) {
    return fallback;
  }
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
};

/**
 * 将 SQLite 查询行收窄为强类型 MusicProjectRow
 */
const parseProjectRow = (raw: Record<string, unknown>): MusicProjectRow => ({
  id: String(raw.id ?? ''),
  name: String(raw.name ?? ''),
  scene_json: String(raw.scene_json ?? ''),
  audio_json: String(raw.audio_json ?? ''),
  lyrics_json: String(raw.lyrics_json ?? '[]'),
  cover_data_url: String(raw.cover_data_url ?? ''),
  last_model_id: String(raw.last_model_id ?? ''),
  created_at: Number(raw.created_at ?? 0),
  updated_at: Number(raw.updated_at ?? 0),
});

/**
 * 将数据库行转换为共享 MusicVisualProject 实体
 */
const toMusicProject = (row: MusicProjectRow): MusicVisualProject => ({
  id: row.id,
  name: row.name || '未命名音乐视效',
  scene: sanitizeScene(safeJsonParse(row.scene_json, null)),
  audio: sanitizeAudioMeta(safeJsonParse(row.audio_json, null)),
  lyrics: sanitizeLyrics(safeJsonParse(row.lyrics_json, [])),
  coverDataUrl: row.cover_data_url,
  lastModelId: row.last_model_id || null,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

/**
 * 将 SQLite 查询行收窄为强类型 MusicTemplateRow
 */
const parseTemplateRow = (raw: Record<string, unknown>): MusicTemplateRow => ({
  id: String(raw.id ?? ''),
  name: String(raw.name ?? ''),
  description: String(raw.description ?? ''),
  scene_json: String(raw.scene_json ?? ''),
  enable_8d: Number(raw.enable_8d ?? 0),
  cover_data_url: String(raw.cover_data_url ?? ''),
  created_at: Number(raw.created_at ?? 0),
  updated_at: Number(raw.updated_at ?? 0),
});

/**
 * 将数据库行转换为共享 MusicVisualTemplate 实体
 */
const toMusicTemplate = (row: MusicTemplateRow): MusicVisualTemplate => ({
  id: row.id,
  name: row.name || '未命名模板',
  description: row.description,
  scene: sanitizeScene(safeJsonParse(row.scene_json, null)),
  enable8D: row.enable_8d === 1,
  coverDataUrl: row.cover_data_url,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

/**
 * 根据显式名称、曲目名、图片素材名或清洗后的自然语言灵感推导简洁默认项目名
 */
const deriveProjectName = (
  name: string,
  audio: MusicVisualAudioMeta | null,
  prompt: string,
  backgroundImage?: MusicVisualBackgroundImage
): string => {
  const cleanExplicitName = stripLocalPathsFromText(name).slice(0, 80);
  if (cleanExplicitName) {
    return cleanExplicitName;
  }
  if (audio?.trackTitle) {
    return audio.trackTitle.slice(0, 48);
  }
  const cleanPrompt = stripLocalPathsFromText(prompt);
  if (cleanPrompt) {
    return cleanPrompt.slice(0, 24);
  }
  if (backgroundImage?.fileName) {
    const baseName = backgroundImage.fileName.replace(/\.[^.]+$/, '').trim();
    if (baseName) {
      return baseName.slice(0, 48);
    }
  }
  return '未命名音乐视效';
};

/**
 * 按 ID 读取原始项目行
 */
const findProjectRowById = (db: DatabaseSync, id: string): MusicProjectRow | null => {
  const raw = db.prepare('SELECT * FROM music_projects WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  return raw ? parseProjectRow(raw) : null;
};

/**
 * 按 ID 读取原始模板行
 */
const findTemplateRowById = (db: DatabaseSync, id: string): MusicTemplateRow | null => {
  const raw = db.prepare('SELECT * FROM music_templates WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  return raw ? parseTemplateRow(raw) : null;
};

/**
 * 读取全部音乐视效项目列表，按最近更新时间倒序返回
 */
export const listMusicProjects = (): MusicVisualProject[] => {
  const db = getDatabase();
  const rows = db.prepare('SELECT * FROM music_projects ORDER BY updated_at DESC, created_at DESC').all() as Record<
    string,
    unknown
  >[];

  return rows.map((row) => toMusicProject(parseProjectRow(row)));
};

/**
 * 按 ID 查询单个音乐视效项目详情
 *
 * @param rawId 项目 ID
 */
export const getMusicProject = (rawId: unknown): MusicVisualProject | null => {
  const id = requireText(rawId, '项目 ID', 120);
  const row = findProjectRowById(getDatabase(), id);
  return row ? toMusicProject(row) : null;
};

/**
 * 新建一条音乐视效项目并持久化到本地 SQLite
 *
 * 若由带本地图片背景的个人模板建项，先将模板专属资产独立复制到新项目目录并重绑 `assetId`；
 * 素材准备失败时直接中止建项并清理半成品目录，确保新项目与源项目、模板彻底解耦。
 *
 * @param rawInput 可选初始项目配置载荷
 */
export const createMusicProject = async (rawInput?: unknown): Promise<MusicVisualProject> => {
  const candidate = rawInput && typeof rawInput === 'object' ? (rawInput as Record<string, unknown>) : {};
  const prompt = sanitizeText(candidate.prompt, 1200);
  const baseScene = sanitizeScene(candidate.scene, DEFAULT_MUSIC_VISUAL_SCENE);
  let scene: MusicVisualScene = prompt && !baseScene.moodPrompt ? { ...baseScene, moodPrompt: prompt } : baseScene;
  const audio = sanitizeAudioMeta(candidate.audio);
  const lyrics = sanitizeLyrics(candidate.lyrics);
  const coverDataUrl = sanitizeCoverDataUrl(candidate.coverDataUrl);
  const lastModelId = sanitizeText(candidate.lastModelId, 120);
  const sourceTemplateId = sanitizeText(candidate.sourceTemplateId, 120);

  const id = randomUUID();
  let copiedAssetToProject = false;

  if (scene.shaderId === 'image-backdrop') {
    if (!scene.backgroundImage?.assetId) {
      throw new Error('图片背景场景缺少有效的素材引用，无法创建项目。');
    }
    if (!sourceTemplateId) {
      throw new Error('缺少图片背景素材来源归属，无法直接创建依赖外部图片的新项目。');
    }
    try {
      const copied = await copyProjectImageAsset({
        fromOwnerId: buildTemplateAssetOwnerId(sourceTemplateId),
        assetId: scene.backgroundImage.assetId,
        toOwnerId: id,
      });
      copiedAssetToProject = true;
      scene = {
        ...scene,
        backgroundImage: {
          ...scene.backgroundImage,
          assetId: copied.assetId,
          fileName: copied.fileName,
          width: copied.width,
          height: copied.height,
          ...(copied.attribution
            ? { attribution: { ...copied.attribution } }
            : scene.backgroundImage.attribution
              ? { attribution: { ...scene.backgroundImage.attribution } }
              : {}),
        },
      };
    } catch (error) {
      await cleanupProjectImageAssets(id);
      throw new Error('该模板引用的背景图片素材已缺失或无法读取，无法从该模板新建项目。', { cause: error });
    }
  } else if (scene.backgroundImage) {
    const restScene = { ...scene };
    delete restScene.backgroundImage;
    scene = restScene;
  }

  const name = deriveProjectName(
    sanitizeText(candidate.name, 80),
    audio,
    prompt || scene.moodPrompt,
    scene.backgroundImage
  );

  const now = Date.now();
  const db = getDatabase();

  try {
    db.prepare(
      `INSERT INTO music_projects (
        id, name, scene_json, audio_json, lyrics_json, cover_data_url, last_model_id, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      name,
      JSON.stringify(scene),
      audio ? JSON.stringify(audio) : '',
      JSON.stringify(lyrics),
      coverDataUrl,
      lastModelId,
      now,
      now
    );
  } catch (error) {
    if (copiedAssetToProject) {
      await cleanupProjectImageAssets(id);
    }
    throw error;
  }

  const saved = findProjectRowById(db, id);
  if (!saved) {
    if (copiedAssetToProject) {
      await cleanupProjectImageAssets(id);
    }
    throw new Error('创建音乐视效项目后未能读取记录。');
  }
  return toMusicProject(saved);
};

/**
 * 增量更新已有音乐视效项目，未传入的字段保留原值
 *
 * @param rawInput 更新载荷（必须包含有效项目 ID）
 */
export const updateMusicProject = (rawInput: unknown): MusicVisualProject => {
  if (!rawInput || typeof rawInput !== 'object') {
    throw new Error('项目更新参数格式无效。');
  }

  const candidate = rawInput as Record<string, unknown>;
  const id = requireText(candidate.id, '项目 ID', 120);
  const db = getDatabase();
  const existingRow = findProjectRowById(db, id);
  if (!existingRow) {
    throw new Error('要更新的项目不存在，请刷新后重试。');
  }

  const existing = toMusicProject(existingRow);
  const nextName = candidate.name !== undefined ? requireText(candidate.name, '项目名称', 80) : existing.name;
  const nextScene = candidate.scene !== undefined ? sanitizeScene(candidate.scene, existing.scene) : existing.scene;
  const nextAudio = candidate.audio !== undefined ? sanitizeAudioMeta(candidate.audio) : existing.audio;
  const nextLyrics = candidate.lyrics !== undefined ? sanitizeLyrics(candidate.lyrics) : existing.lyrics;
  const nextCover =
    candidate.coverDataUrl !== undefined
      ? sanitizeCoverDataUrl(candidate.coverDataUrl, existing.coverDataUrl)
      : existing.coverDataUrl;
  const nextModelId =
    candidate.lastModelId !== undefined ? sanitizeText(candidate.lastModelId, 120) : (existing.lastModelId ?? '');
  const now = Date.now();

  db.prepare(
    `UPDATE music_projects
     SET name = ?, scene_json = ?, audio_json = ?, lyrics_json = ?, cover_data_url = ?, last_model_id = ?, updated_at = ?
     WHERE id = ?`
  ).run(
    nextName,
    JSON.stringify(nextScene),
    nextAudio ? JSON.stringify(nextAudio) : '',
    JSON.stringify(nextLyrics),
    nextCover,
    nextModelId,
    now,
    id
  );

  const updated = findProjectRowById(db, id);
  if (!updated) {
    throw new Error('更新项目后未能读取最新记录。');
  }
  return toMusicProject(updated);
};

/**
 * 按 ID 删除音乐视效项目
 *
 * @param rawId 待删除的项目 ID
 */
export const deleteMusicProject = (rawId: unknown): void => {
  const id = requireText(rawId, '项目 ID', 120);
  getDatabase().prepare('DELETE FROM music_projects WHERE id = ?').run(id);
  void cleanupProjectImageAssets(id);
};

/**
 * 读取全部个人音乐视效模板，按更新时间倒序返回
 */
export const listMusicTemplates = (): MusicVisualTemplate[] => {
  const db = getDatabase();
  const rows = db.prepare('SELECT * FROM music_templates ORDER BY updated_at DESC, created_at DESC').all() as Record<
    string,
    unknown
  >[];

  return rows.map((row) => toMusicTemplate(parseTemplateRow(row)));
};

/**
 * 新增或更新一条个人专属模板；若模板引用本地图片背景，则将图片独立复制到模板专属资产目录
 *
 * @param rawInput 模板名称、场景参数、可选来源项目 ID 与默认 8D 配置
 */
export const saveMusicTemplate = async (rawInput: unknown): Promise<MusicVisualTemplate> => {
  if (!rawInput || typeof rawInput !== 'object') {
    throw new Error('模板保存参数格式无效。');
  }

  const candidate = rawInput as Record<string, unknown>;
  const existingId = sanitizeText(candidate.id, 120);
  const name = requireText(candidate.name, '模板名称', 60);
  const description = sanitizeText(candidate.description, 200);
  const enable8D = candidate.enable8D === true ? 1 : 0;
  const sourceProjectId = sanitizeText(candidate.sourceProjectId, 120);
  const db = getDatabase();
  const now = Date.now();

  /**
   * 为模板准备独立的本地背景图片资产归属，确保删除源项目后模板依然永久可用
   */
  const bindTemplateBackgroundAsset = async (
    targetTemplateId: string,
    targetScene: MusicVisualScene
  ): Promise<MusicVisualScene> => {
    if (targetScene.shaderId !== 'image-backdrop') {
      if (!targetScene.backgroundImage) {
        return targetScene;
      }
      const restScene = { ...targetScene };
      delete restScene.backgroundImage;
      return restScene;
    }

    const bg = targetScene.backgroundImage;
    if (!bg?.assetId) {
      throw new Error('当前图片背景缺少有效的素材引用，无法保存为模板。');
    }

    const templateOwnerId = buildTemplateAssetOwnerId(targetTemplateId);
    if (sourceProjectId) {
      try {
        const copied = await copyProjectImageAsset({
          fromOwnerId: sourceProjectId,
          assetId: bg.assetId,
          toOwnerId: templateOwnerId,
        });
        return {
          ...targetScene,
          backgroundImage: {
            ...bg,
            assetId: copied.assetId,
            fileName: copied.fileName,
            width: copied.width,
            height: copied.height,
            ...(copied.attribution
              ? { attribution: { ...copied.attribution } }
              : bg.attribution
                ? { attribution: { ...bg.attribution } }
                : {}),
          },
        };
      } catch (error) {
        throw new Error('无法复制当前项目的背景图片素材到模板，模板保存已取消。', { cause: error });
      }
    }

    // 未传来源项目时，校验该图片是否已归属于本模板自身目录
    try {
      await readProjectImageAsset({ projectId: templateOwnerId, assetId: bg.assetId });
      return targetScene;
    } catch (error) {
      throw new Error('模板引用的背景图片资产不可用，请从包含该图片的项目中重新保存模板。', { cause: error });
    }
  };

  if (existingId) {
    const existingRow = findTemplateRowById(db, existingId);
    if (!existingRow) {
      throw new Error('要更新的模板不存在。');
    }
    const existing = toMusicTemplate(existingRow);
    const sanitizedScene = sanitizeScene(candidate.scene, existing.scene);
    const nextScene = await bindTemplateBackgroundAsset(existingId, sanitizedScene);
    const nextCover =
      candidate.coverDataUrl !== undefined
        ? sanitizeCoverDataUrl(candidate.coverDataUrl, existing.coverDataUrl)
        : existing.coverDataUrl;

    db.prepare(
      `UPDATE music_templates
       SET name = ?, description = ?, scene_json = ?, enable_8d = ?, cover_data_url = ?, updated_at = ?
       WHERE id = ?`
    ).run(name, description, JSON.stringify(nextScene), enable8D, nextCover, now, existingId);

    const updated = findTemplateRowById(db, existingId);
    if (!updated) {
      throw new Error('更新模板后未能读取记录。');
    }
    return toMusicTemplate(updated);
  }

  const id = randomUUID();
  const sanitizedScene = sanitizeScene(candidate.scene, DEFAULT_MUSIC_VISUAL_SCENE);
  let scene: MusicVisualScene;
  try {
    scene = await bindTemplateBackgroundAsset(id, sanitizedScene);
  } catch (error) {
    await cleanupProjectImageAssets(buildTemplateAssetOwnerId(id));
    throw error;
  }
  const coverDataUrl = sanitizeCoverDataUrl(candidate.coverDataUrl);

  try {
    db.prepare(
      `INSERT INTO music_templates (
        id, name, description, scene_json, enable_8d, cover_data_url, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(id, name, description, JSON.stringify(scene), enable8D, coverDataUrl, now, now);
  } catch (error) {
    await cleanupProjectImageAssets(buildTemplateAssetOwnerId(id));
    throw error;
  }

  const saved = findTemplateRowById(db, id);
  if (!saved) {
    await cleanupProjectImageAssets(buildTemplateAssetOwnerId(id));
    throw new Error('保存模板后未能读取记录。');
  }
  return toMusicTemplate(saved);
};

/**
 * 按 ID 删除个人专属模板并清理模板专属图片资产目录
 *
 * @param rawId 待删除的模板 ID
 */
export const deleteMusicTemplate = (rawId: unknown): void => {
  const id = requireText(rawId, '模板 ID', 120);
  getDatabase().prepare('DELETE FROM music_templates WHERE id = ?').run(id);
  void cleanupProjectImageAssets(buildTemplateAssetOwnerId(id));
};

/**
 * 将 SQLite 原始行收窄为 MusicDirectorMessageRow
 */
const parseDirectorMessageRow = (raw: Record<string, unknown>): MusicDirectorMessageRow => ({
  id: String(raw.id ?? ''),
  project_id: String(raw.project_id ?? ''),
  role: raw.role === 'user' ? 'user' : 'assistant',
  content: String(raw.content ?? ''),
  reasoning: String(raw.reasoning ?? ''),
  version_label: String(raw.version_label ?? ''),
  version_title: String(raw.version_title ?? ''),
  scene_snapshot_json: String(raw.scene_snapshot_json ?? ''),
  shader_status: String(raw.shader_status ?? 'none'),
  model_name: String(raw.model_name ?? ''),
  created_at: Number(raw.created_at ?? 0),
});

/**
 * 将数据库行转换为共享 MusicDirectorMessage 实体
 */
const toDirectorMessage = (row: MusicDirectorMessageRow): MusicDirectorMessage => {
  const parsedSnapshot = row.scene_snapshot_json ? safeJsonParse(row.scene_snapshot_json, null) : null;
  const shaderStatus: MusicDirectorShaderStatus = SHADER_STATUS_SET.has(row.shader_status as MusicDirectorShaderStatus)
    ? (row.shader_status as MusicDirectorShaderStatus)
    : 'none';

  return {
    id: row.id,
    projectId: row.project_id,
    role: row.role,
    content: row.content,
    ...(row.reasoning ? { reasoning: row.reasoning } : {}),
    versionLabel: row.version_label,
    versionTitle: row.version_title,
    sceneSnapshot: parsedSnapshot ? sanitizeScene(parsedSnapshot) : null,
    shaderStatus,
    modelName: row.model_name,
    createdAt: row.created_at,
  };
};

/**
 * 按时间升序读取指定音乐视效项目的全部 AI 导演对话与场景版本记录
 *
 * @param rawProjectId 目标项目 ID
 */
export const listMusicDirectorMessages = (rawProjectId: unknown): MusicDirectorMessage[] => {
  const projectId = requireText(rawProjectId, '项目 ID', 120);
  const rows = getDatabase()
    .prepare('SELECT * FROM music_director_messages WHERE project_id = ? ORDER BY created_at ASC, rowid ASC')
    .all(projectId) as Record<string, unknown>[];
  return rows.map((row) => toDirectorMessage(parseDirectorMessageRow(row)));
};

/**
 * 向指定音乐视效项目追加一条 AI 导演对话或场景版本快照记录
 *
 * @param rawInput 对话角色、文案、可选版本快照与模型名称
 */
export const appendMusicDirectorMessage = (rawInput: unknown): MusicDirectorMessage => {
  if (!rawInput || typeof rawInput !== 'object') {
    throw new Error('导演消息参数格式无效。');
  }

  const candidate = rawInput as Record<string, unknown>;
  const projectId = requireText(candidate.projectId, '项目 ID', 120);
  const role: 'user' | 'assistant' = candidate.role === 'user' ? 'user' : 'assistant';
  const content = sanitizeText(candidate.content, 8000);
  if (!content) {
    throw new Error('对话内容不能为空。');
  }

  const reasoning = sanitizeText(candidate.reasoning, 8000);
  const versionLabel = sanitizeText(candidate.versionLabel, 16);
  const versionTitle = sanitizeText(candidate.versionTitle, 80);
  const shaderStatus: MusicDirectorShaderStatus =
    typeof candidate.shaderStatus === 'string' &&
    SHADER_STATUS_SET.has(candidate.shaderStatus as MusicDirectorShaderStatus)
      ? (candidate.shaderStatus as MusicDirectorShaderStatus)
      : 'none';
  const modelName = sanitizeText(candidate.modelName, 80);
  const sceneSnapshotJson =
    candidate.sceneSnapshot && typeof candidate.sceneSnapshot === 'object'
      ? JSON.stringify(sanitizeScene(candidate.sceneSnapshot))
      : '';

  const db = getDatabase();
  const id = randomUUID();
  const now = Date.now();

  db.prepare(
    `INSERT INTO music_director_messages (
      id, project_id, role, content, reasoning, version_label, version_title,
      scene_snapshot_json, shader_status, model_name, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    projectId,
    role,
    content,
    reasoning,
    versionLabel,
    versionTitle,
    sceneSnapshotJson,
    shaderStatus,
    modelName,
    now
  );

  const saved = db.prepare('SELECT * FROM music_director_messages WHERE id = ?').get(id) as
    | Record<string, unknown>
    | undefined;
  if (!saved) {
    throw new Error('保存 AI 导演消息后未能读取记录。');
  }
  return toDirectorMessage(parseDirectorMessageRow(saved));
};

/**
 * 清空指定音乐视效项目的 AI 导演对话记录
 *
 * @param rawProjectId 目标项目 ID
 */
export const clearMusicDirectorMessages = (rawProjectId: unknown): void => {
  const projectId = requireText(rawProjectId, '项目 ID', 120);
  getDatabase().prepare('DELETE FROM music_director_messages WHERE project_id = ?').run(projectId);
};
