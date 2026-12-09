import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import {
  DEFAULT_AUDIO_TRIM_RANGE,
  DEFAULT_MUSIC_VISUAL_SCENE,
  MUSIC_VISUAL_FOREGROUND_MODES,
  MUSIC_VISUAL_LYRIC_STYLES,
  MUSIC_VISUAL_SAFE_AREA_PRESETS,
  MUSIC_VISUAL_SHADER_IDS,
} from '@prism-reel/shared';
import type {
  AspectRatio,
  AudioTrimRange,
  LyricLine,
  MusicDirectorMessage,
  MusicDirectorShaderStatus,
  MusicVisualAudioMeta,
  MusicVisualForegroundMode,
  MusicVisualLyricStyle,
  MusicVisualProject,
  MusicVisualSafeAreaPreset,
  MusicVisualScene,
  MusicVisualShaderId,
  MusicVisualTemplate,
  ThemePalette,
} from '@prism-reel/shared';

import type { MusicDirectorMessageRow, MusicProjectRow, MusicTemplateRow } from '@/types';

import { getDatabase } from './database-service';

const ASPECT_RATIO_SET = new Set<AspectRatio>(['16:9', '9:16', '1:1']);
const SHADER_ID_SET = new Set<string>(MUSIC_VISUAL_SHADER_IDS);
const FOREGROUND_SET = new Set<string>(MUSIC_VISUAL_FOREGROUND_MODES);
const LYRIC_STYLE_SET = new Set<string>(MUSIC_VISUAL_LYRIC_STYLES);
const SAFE_AREA_SET = new Set<string>(MUSIC_VISUAL_SAFE_AREA_PRESETS);
const SHADER_STATUS_SET = new Set<MusicDirectorShaderStatus>([
  'none',
  'builtin',
  'custom-ok',
  'custom-repaired',
  'custom-fallback',
]);

/**
 * 封面截图 Data URL 最大允许长度（约 512KB，避免超大图片撑爆数据库）
 */
const MAX_COVER_DATA_URL_LENGTH = 512 * 1024;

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

  return {
    aspectRatio,
    fps: clampNumber(candidate.fps, 24, 60, base.fps),
    shaderId,
    ...(customFragmentShader ? { customFragmentShader } : {}),
    palette: sanitizePalette(candidate.palette, base.palette),
    intensity: clampNumber(candidate.intensity, 0.2, 1.6, base.intensity),
    speed: clampNumber(candidate.speed, 0.3, 2, base.speed),
    foregroundMode,
    lyricStyle,
    lyricOffsetSec: clampNumber(candidate.lyricOffsetSec, -30, 30, base.lyricOffsetSec),
    safeAreaPreset,
    channelWatermark: sanitizeText(candidate.channelWatermark, 40, base.channelWatermark),
    moodPrompt: sanitizeText(candidate.moodPrompt, 1200, base.moodPrompt),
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

  return {
    fileName,
    localPath,
    durationSec: clampNumber(candidate.durationSec, 0, 7200, 0),
    trackTitle: sanitizeText(candidate.trackTitle, 120, fallbackTitle) || fallbackTitle,
    artist: sanitizeText(candidate.artist, 120, ''),
    trim: sanitizeTrimRange(candidate.trim),
    enable8D: candidate.enable8D === true,
    panSpeedHz: clampNumber(candidate.panSpeedHz, 0.05, 1, 0.16),
    reverbMix: clampNumber(candidate.reverbMix, 0, 1, 0.28),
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
    result.push({
      timeSec: clampNumber(candidate.timeSec, 0, 7200, 0),
      text,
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
 * 根据显式名称、曲目名或自然语言灵感推导简洁默认项目名
 */
const deriveProjectName = (name: string, audio: MusicVisualAudioMeta | null, prompt: string): string => {
  if (name) {
    return name;
  }
  if (audio?.trackTitle) {
    return audio.trackTitle.slice(0, 48);
  }
  if (prompt) {
    return prompt.replace(/\s+/g, ' ').slice(0, 24);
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
 * @param rawInput 可选初始项目配置载荷
 */
export const createMusicProject = (rawInput?: unknown): MusicVisualProject => {
  const candidate = rawInput && typeof rawInput === 'object' ? (rawInput as Record<string, unknown>) : {};
  const prompt = sanitizeText(candidate.prompt, 1200);
  const baseScene = sanitizeScene(candidate.scene, DEFAULT_MUSIC_VISUAL_SCENE);
  const scene: MusicVisualScene = prompt && !baseScene.moodPrompt ? { ...baseScene, moodPrompt: prompt } : baseScene;
  const audio = sanitizeAudioMeta(candidate.audio);
  const lyrics = sanitizeLyrics(candidate.lyrics);
  const coverDataUrl = sanitizeCoverDataUrl(candidate.coverDataUrl);
  const lastModelId = sanitizeText(candidate.lastModelId, 120);
  const name = deriveProjectName(sanitizeText(candidate.name, 80), audio, prompt || scene.moodPrompt);

  const id = randomUUID();
  const now = Date.now();
  const db = getDatabase();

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

  const saved = findProjectRowById(db, id);
  if (!saved) {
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
 * 新增或更新一条个人专属模板
 *
 * @param rawInput 模板名称、场景参数与默认 8D 配置
 */
export const saveMusicTemplate = (rawInput: unknown): MusicVisualTemplate => {
  if (!rawInput || typeof rawInput !== 'object') {
    throw new Error('模板保存参数格式无效。');
  }

  const candidate = rawInput as Record<string, unknown>;
  const existingId = sanitizeText(candidate.id, 120);
  const name = requireText(candidate.name, '模板名称', 60);
  const description = sanitizeText(candidate.description, 200);
  const enable8D = candidate.enable8D === true ? 1 : 0;
  const db = getDatabase();
  const now = Date.now();

  if (existingId) {
    const existingRow = findTemplateRowById(db, existingId);
    if (!existingRow) {
      throw new Error('要更新的模板不存在。');
    }
    const existing = toMusicTemplate(existingRow);
    const nextScene = sanitizeScene(candidate.scene, existing.scene);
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
  const scene = sanitizeScene(candidate.scene, DEFAULT_MUSIC_VISUAL_SCENE);
  const coverDataUrl = sanitizeCoverDataUrl(candidate.coverDataUrl);

  db.prepare(
    `INSERT INTO music_templates (
      id, name, description, scene_json, enable_8d, cover_data_url, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(id, name, description, JSON.stringify(scene), enable8D, coverDataUrl, now, now);

  const saved = findTemplateRowById(db, id);
  if (!saved) {
    throw new Error('保存模板后未能读取记录。');
  }
  return toMusicTemplate(saved);
};

/**
 * 按 ID 删除个人专属模板
 *
 * @param rawId 待删除的模板 ID
 */
export const deleteMusicTemplate = (rawId: unknown): void => {
  const id = requireText(rawId, '模板 ID', 120);
  getDatabase().prepare('DELETE FROM music_templates WHERE id = ?').run(id);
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
