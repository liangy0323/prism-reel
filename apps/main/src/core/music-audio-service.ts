import { open, readFile, stat } from 'node:fs/promises';
import { basename, dirname, extname, isAbsolute, join, normalize } from 'node:path';
import type {
  LocalAudioBinaryPayload,
  LyricLine,
  LyricWordSpan,
  ResolvedMusicLyricsResult,
  ResolveMusicLyricsInput,
} from '@prism-reel/shared';

/**
 * 允许主进程读取的音频文件后缀白名单，严防任意磁盘文件读取风险
 */
const ALLOWED_AUDIO_EXTENSIONS = new Set(['.mp3', '.wav', '.flac', '.m4a', '.aac', '.ogg']);

/**
 * 单个本地音频文件允许读取的最大体积（150 MB）
 */
const MAX_AUDIO_FILE_BYTES = 150 * 1024 * 1024;

/**
 * 单个 `.lrc` 歌词文件允许读取的最大体积（2 MB）
 */
const MAX_LRC_FILE_BYTES = 2 * 1024 * 1024;

/**
 * 扫描音频文件头标签时的最大预读字节数（512 KB）
 */
const MAX_TAG_HEADER_BYTES = 512 * 1024;

/**
 * 在线查询免 Key LRCLIB 的单次网络超时（毫秒）
 */
const LRCLIB_TIMEOUT_MS = 6_000;

/**
 * 匹配标准 LRC 行级时间标签
 */
const LRC_TAG_REGEX = /\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g;

/**
 * 匹配增强型逐字 LRC 内联时间标签（如 `<00:12.35>`）
 */
const ENHANCED_WORD_TAG_REGEX = /<(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?>/g;

/**
 * 解析单行增强型逐字 LRC 片段，提取纯文本与有序逐字时间片
 */
const parseEnhancedWordSpans = (
  rawContent: string,
  lineStartSec: number
): { text: string; words?: LyricWordSpan[] } => {
  ENHANCED_WORD_TAG_REGEX.lastIndex = 0;
  const tokens: { startSec: number; index: number; endIndex: number }[] = [];
  let match = ENHANCED_WORD_TAG_REGEX.exec(rawContent);
  while (match !== null) {
    const minutes = Number(match[1] ?? 0);
    const seconds = Number(match[2] ?? 0);
    const fracRaw = match[3] ?? '';
    const fracSec = fracRaw ? Number(fracRaw) / Math.pow(10, fracRaw.length) : 0;
    const totalSec = Math.round((minutes * 60 + seconds + fracSec) * 1000) / 1000;
    if (Number.isFinite(totalSec) && totalSec >= 0) {
      tokens.push({ startSec: totalSec, index: match.index, endIndex: match.index + match[0].length });
    }
    match = ENHANCED_WORD_TAG_REGEX.exec(rawContent);
  }

  if (tokens.length === 0) {
    return { text: rawContent.trim() };
  }

  const words: LyricWordSpan[] = [];
  const prefix = rawContent.slice(0, tokens[0]!.index);
  if (prefix) {
    words.push({
      startSec: Math.min(lineStartSec, tokens[0]!.startSec),
      endSec: tokens[0]!.startSec,
      text: prefix,
    });
  }

  for (let i = 0; i < tokens.length; i += 1) {
    const cur = tokens[i]!;
    const next = tokens[i + 1];
    const segText = rawContent.slice(cur.endIndex, next ? next.index : rawContent.length);
    if (!segText) {
      continue;
    }
    const endSec = next ? Math.max(cur.startSec + 0.05, next.startSec) : cur.startSec + 0.45;
    words.push({
      startSec: cur.startSec,
      endSec: Math.round(endSec * 1000) / 1000,
      text: segText,
    });
  }

  const plainText = rawContent.replace(ENHANCED_WORD_TAG_REGEX, '').trim();
  return words.length > 0 ? { text: plainText, words } : { text: plainText };
};

/**
 * 从音频头解析出的内嵌元信息与歌词结构
 */
interface ParsedEmbeddedAudioTags {
  trackTitle?: string;
  artist?: string;
  lyrics: LyricLine[];
}

/**
 * LRCLIB 单条歌词记录接口结构
 */
interface LrclibRecord {
  trackName?: string;
  artistName?: string;
  duration?: number;
  syncedLyrics?: string | null;
}

/**
 * 校验本地音频文件路径合法性（必须为绝对路径、无空字符且命中音频后缀白名单）
 */
const validateLocalAudioPath = (rawPath: unknown): string => {
  if (typeof rawPath !== 'string') {
    throw new Error('音频文件路径无效。');
  }
  const trimmed = rawPath.trim();
  if (!trimmed || trimmed.includes('\0') || !isAbsolute(trimmed)) {
    throw new Error('音频路径必须为有效的本地绝对路径。');
  }

  const normalized = normalize(trimmed);
  const ext = extname(normalized).toLowerCase();
  if (!ALLOWED_AUDIO_EXTENSIONS.has(ext)) {
    throw new Error(`不支持的音频文件格式：${ext || '未知'}。`);
  }
  return normalized;
};

/**
 * 安全解码本地 `.lrc` 文本字节流，优先 UTF-8，遇到中文传统 GBK/GB18030 文件自动降级解码
 */
const decodeLrcBuffer = (buffer: Buffer): string => {
  try {
    const utf8 = new TextDecoder('utf-8', { fatal: true }).decode(buffer);
    return utf8.replace(/^\uFEFF/, '');
  } catch {
    try {
      return new TextDecoder('gb18030').decode(buffer).replace(/^\uFEFF/, '');
    } catch {
      return buffer.toString('utf8').replace(/^\uFEFF/, '');
    }
  }
};

/**
 * 解析 LRC 文本并按 PRD「单语纯净歌词」红线合并同时间戳双语翻译行（仅保留原始首行）
 */
const parseSingleLanguageLrc = (raw: string): LyricLine[] => {
  if (!raw.trim()) {
    return [];
  }

  const parsed: LyricLine[] = [];
  for (const rawLine of raw.split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      continue;
    }

    LRC_TAG_REGEX.lastIndex = 0;
    const stamps: number[] = [];
    let match = LRC_TAG_REGEX.exec(trimmed);
    while (match !== null) {
      const minutes = Number(match[1] ?? 0);
      const seconds = Number(match[2] ?? 0);
      const fracRaw = match[3] ?? '';
      const fracSec = fracRaw ? Number(fracRaw) / Math.pow(10, fracRaw.length) : 0;
      const totalSec = minutes * 60 + seconds + fracSec;
      if (Number.isFinite(totalSec) && totalSec >= 0) {
        stamps.push(Math.round(totalSec * 1000) / 1000);
      }
      match = LRC_TAG_REGEX.exec(trimmed);
    }

    if (stamps.length === 0) {
      continue;
    }

    const rawContent = trimmed.replace(LRC_TAG_REGEX, '').trim();
    if (!rawContent) {
      continue;
    }

    for (const timeSec of stamps) {
      const enhanced = parseEnhancedWordSpans(rawContent, timeSec);
      if (!enhanced.text) {
        continue;
      }
      parsed.push({
        timeSec,
        text: enhanced.text,
        ...(enhanced.words && stamps.length === 1 ? { words: enhanced.words } : {}),
      });
    }
  }

  parsed.sort((left, right) => left.timeSec - right.timeSec);

  // 单语去重：同一时间戳（误差 < 80ms）若出现双语对照行，仅保留第一行原声歌词。
  const deduplicated: LyricLine[] = [];
  for (const item of parsed) {
    const prev = deduplicated[deduplicated.length - 1];
    if (prev && Math.abs(item.timeSec - prev.timeSec) < 0.08) {
      continue;
    }
    deduplicated.push(item);
  }
  return deduplicated;
};

/**
 * 解码 ID3v2 文本字节片段（0=ISO-8859-1, 1=UTF-16 with BOM, 2=UTF-16BE, 3=UTF-8）
 */
const decodeId3Text = (bytes: Uint8Array, encoding: number): string => {
  if (bytes.length === 0) {
    return '';
  }

  let decoded: string;
  if (encoding === 3) {
    decoded = new TextDecoder('utf-8').decode(bytes);
  } else if (encoding === 1) {
    if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
      decoded = new TextDecoder('utf-16be').decode(bytes.subarray(2));
    } else if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
      decoded = new TextDecoder('utf-16le').decode(bytes.subarray(2));
    } else {
      decoded = new TextDecoder('utf-16le').decode(bytes);
    }
  } else if (encoding === 2) {
    decoded = new TextDecoder('utf-16be').decode(bytes);
  } else {
    decoded = new TextDecoder('latin1').decode(bytes);
  }

  return decoded.replace(/\0+$/g, '').trim();
};

/**
 * 查找 ID3 编码字符串的空终止符位置（单字节或双字节对齐）
 */
const findId3Terminator = (bytes: Uint8Array, startOffset: number, encoding: number): number => {
  const isTwoByte = encoding === 1 || encoding === 2;
  if (!isTwoByte) {
    for (let i = startOffset; i < bytes.length; i += 1) {
      if (bytes[i] === 0) {
        return i;
      }
    }
    return bytes.length;
  }

  for (let i = startOffset; i + 1 < bytes.length; i += 2) {
    if (bytes[i] === 0 && bytes[i + 1] === 0) {
      return i;
    }
  }
  return bytes.length;
};

/**
 * 读取 ID3v2 synchsafe 28 位整数
 */
const readSynchsafeInt = (buf: Uint8Array, offset: number): number =>
  ((buf[offset]! & 0x7f) << 21) |
  ((buf[offset + 1]! & 0x7f) << 14) |
  ((buf[offset + 2]! & 0x7f) << 7) |
  (buf[offset + 3]! & 0x7f);

/**
 * 解析 MP3 内嵌 ID3v2.3 / ID3v2.4 标签（提取 TIT2 歌名、TPE1 歌手、SYLT 同步歌词与 USLT 歌词）
 */
const parseId3v2Tags = (buf: Uint8Array): ParsedEmbeddedAudioTags => {
  const result: ParsedEmbeddedAudioTags = { lyrics: [] };
  if (buf.length < 10 || buf[0] !== 0x49 || buf[1] !== 0x44 || buf[2] !== 0x33) {
    return result;
  }

  const majorVersion = buf[3]!;
  if (majorVersion !== 3 && majorVersion !== 4) {
    return result;
  }

  const flags = buf[5]!;
  const tagSize = readSynchsafeInt(buf, 6);
  const tagEnd = Math.min(buf.length, 10 + tagSize);
  let cursor = 10;

  // 若存在扩展头（Extended Header）则跳过
  if ((flags & 0x40) !== 0 && cursor + 4 <= tagEnd) {
    const extSize =
      majorVersion === 4
        ? readSynchsafeInt(buf, cursor)
        : ((buf[cursor]! << 24) | (buf[cursor + 1]! << 16) | (buf[cursor + 2]! << 8) | buf[cursor + 3]!) >>> 0;
    cursor += majorVersion === 4 ? extSize : extSize + 4;
  }

  let usltFallbackLyrics: LyricLine[] = [];

  while (cursor + 10 <= tagEnd) {
    const frameId = String.fromCharCode(buf[cursor]!, buf[cursor + 1]!, buf[cursor + 2]!, buf[cursor + 3]!);
    if (!/^[A-Z0-9]{4}$/.test(frameId)) {
      break;
    }

    const frameSize =
      majorVersion === 4
        ? readSynchsafeInt(buf, cursor + 4)
        : ((buf[cursor + 4]! << 24) | (buf[cursor + 5]! << 16) | (buf[cursor + 6]! << 8) | buf[cursor + 7]!) >>> 0;
    const dataStart = cursor + 10;
    const dataEnd = Math.min(tagEnd, dataStart + frameSize);
    cursor = dataEnd;

    if (frameSize <= 1 || dataEnd <= dataStart) {
      continue;
    }

    const payload = buf.subarray(dataStart, dataEnd);
    const encoding = payload[0]!;

    if (frameId === 'TIT2' && !result.trackTitle) {
      const title = decodeId3Text(payload.subarray(1), encoding);
      if (title) {
        result.trackTitle = title;
      }
    } else if (frameId === 'TPE1' && !result.artist) {
      const artist = decodeId3Text(payload.subarray(1), encoding);
      if (artist) {
        result.artist = artist;
      }
    } else if (frameId === 'USLT' && payload.length > 5 && usltFallbackLyrics.length === 0) {
      const descEnd = findId3Terminator(payload, 4, encoding);
      const textStart = descEnd + (encoding === 1 || encoding === 2 ? 2 : 1);
      if (textStart < payload.length) {
        const rawText = decodeId3Text(payload.subarray(textStart), encoding);
        usltFallbackLyrics = parseSingleLanguageLrc(rawText);
      }
    } else if (frameId === 'SYLT' && payload.length > 7 && result.lyrics.length === 0) {
      const timestampFormat = payload[4]!;
      // 仅解析标准毫秒级时间戳（timestampFormat === 2）
      if (timestampFormat === 2) {
        const descEnd = findId3Terminator(payload, 6, encoding);
        const stepBytes = encoding === 1 || encoding === 2 ? 2 : 1;
        let offset = descEnd + stepBytes;
        const synced: LyricLine[] = [];

        while (offset < payload.length) {
          const lineEnd = findId3Terminator(payload, offset, encoding);
          const stampStart = lineEnd + stepBytes;
          if (stampStart + 4 > payload.length) {
            break;
          }
          const lineText = decodeId3Text(payload.subarray(offset, lineEnd), encoding);
          const ms =
            ((payload[stampStart]! << 24) |
              (payload[stampStart + 1]! << 16) |
              (payload[stampStart + 2]! << 8) |
              payload[stampStart + 3]!) >>>
            0;
          if (lineText) {
            synced.push({ timeSec: Math.round(ms) / 1000, text: lineText });
          }
          offset = stampStart + 4;
        }
        if (synced.length > 0) {
          result.lyrics = synced.sort((left, right) => left.timeSec - right.timeSec);
        }
      }
    }
  }

  if (result.lyrics.length === 0 && usltFallbackLyrics.length > 0) {
    result.lyrics = usltFallbackLyrics;
  }
  return result;
};

/**
 * 解析 FLAC 文件内的 Vorbis Comment 元数据块（TITLE / ARTIST / LYRICS / SYNCEDLYRICS）
 */
const parseFlacVorbisTags = (buf: Uint8Array): ParsedEmbeddedAudioTags => {
  const result: ParsedEmbeddedAudioTags = { lyrics: [] };
  if (buf.length < 8 || buf[0] !== 0x66 || buf[1] !== 0x4c || buf[2] !== 0x61 || buf[3] !== 0x43) {
    return result;
  }

  let cursor = 4;
  while (cursor + 4 <= buf.length) {
    const header = buf[cursor]!;
    const isLast = (header & 0x80) !== 0;
    const blockType = header & 0x7f;
    const blockLen = (buf[cursor + 1]! << 16) | (buf[cursor + 2]! << 8) | buf[cursor + 3]!;
    const blockStart = cursor + 4;
    const blockEnd = Math.min(buf.length, blockStart + blockLen);
    cursor = blockEnd;

    if (blockType === 4 && blockEnd - blockStart >= 8) {
      const view = new DataView(buf.buffer, buf.byteOffset + blockStart, blockEnd - blockStart);
      const vendorLen = view.getUint32(0, true);
      let pos = 4 + vendorLen;
      if (pos + 4 <= view.byteLength) {
        const count = view.getUint32(pos, true);
        pos += 4;
        const decoder = new TextDecoder('utf-8');
        for (let i = 0; i < count && pos + 4 <= view.byteLength; i += 1) {
          const itemLen = view.getUint32(pos, true);
          pos += 4;
          if (pos + itemLen > view.byteLength) {
            break;
          }
          const entry = decoder.decode(buf.subarray(blockStart + pos, blockStart + pos + itemLen));
          pos += itemLen;
          const eqIdx = entry.indexOf('=');
          if (eqIdx <= 0) {
            continue;
          }
          const key = entry.slice(0, eqIdx).trim().toUpperCase();
          const val = entry.slice(eqIdx + 1).trim();
          if (!val) {
            continue;
          }
          if (key === 'TITLE' && !result.trackTitle) {
            result.trackTitle = val;
          } else if (key === 'ARTIST' && !result.artist) {
            result.artist = val;
          } else if ((key === 'SYNCEDLYRICS' || key === 'LYRICS') && result.lyrics.length === 0) {
            result.lyrics = parseSingleLanguageLrc(val);
          }
        }
      }
      break;
    }

    if (isLast) {
      break;
    }
  }

  return result;
};

/**
 * 仅预读音频文件头部 512KB，提取内嵌标签与内嵌歌词
 */
const readEmbeddedTagsFromFile = async (audioPath: string): Promise<ParsedEmbeddedAudioTags> => {
  const handle = await open(audioPath, 'r');
  try {
    const fileStat = await handle.stat();
    const readSize = Math.min(fileStat.size, MAX_TAG_HEADER_BYTES);
    if (readSize <= 0) {
      return { lyrics: [] };
    }
    const buffer = Buffer.allocUnsafe(readSize);
    const { bytesRead } = await handle.read(buffer, 0, readSize, 0);
    const slice = buffer.subarray(0, bytesRead);
    const ext = extname(audioPath).toLowerCase();
    if (ext === '.flac') {
      return parseFlacVorbisTags(slice);
    }
    return parseId3v2Tags(slice);
  } catch {
    return { lyrics: [] };
  } finally {
    await handle.close();
  }
};

/**
 * 查找并解析与音频文件同目录、同主文件名的离线 `.lrc` 歌词文件
 */
const tryReadSiblingLrc = async (audioPath: string): Promise<LyricLine[]> => {
  const dir = dirname(audioPath);
  const ext = extname(audioPath);
  const stem = basename(audioPath, ext);
  const candidates = [join(dir, `${stem}.lrc`), join(dir, `${stem}.LRC`)];

  for (const candidatePath of candidates) {
    try {
      const info = await stat(candidatePath);
      if (!info.isFile() || info.size <= 0 || info.size > MAX_LRC_FILE_BYTES) {
        continue;
      }
      const rawBuffer = await readFile(candidatePath);
      const parsed = parseSingleLanguageLrc(decodeLrcBuffer(rawBuffer));
      if (parsed.length > 0) {
        return parsed;
      }
    } catch {
      // 同名 .lrc 不存在属于正常分支，继续后续瀑布流策略。
    }
  }

  return [];
};

/**
 * 查询免费免 Key 的公开同步歌词库 LRCLIB，按歌名 + 歌手 + 精确时长精准匹配
 */
const queryLrclibLyrics = async (trackTitle: string, artist: string, durationSec: number): Promise<LyricLine[]> => {
  const cleanTitle = trackTitle.trim();
  const cleanArtist = artist.trim();
  if (!cleanTitle) {
    return [];
  }

  const headers = {
    Accept: 'application/json',
    'User-Agent': 'PrismReel/0.1 (Desktop Music Visualizer)',
  };

  // 1. 优先精确匹配接口 `/api/get`
  try {
    const params = new URLSearchParams({ track_name: cleanTitle });
    if (cleanArtist) {
      params.set('artist_name', cleanArtist);
    }
    if (Number.isFinite(durationSec) && durationSec > 10) {
      params.set('duration', String(Math.round(durationSec)));
    }
    const response = await fetch(`https://lrclib.net/api/get?${params.toString()}`, {
      headers,
      signal: AbortSignal.timeout(LRCLIB_TIMEOUT_MS),
    });
    if (response.ok) {
      const data = (await response.json()) as LrclibRecord;
      if (data.syncedLyrics) {
        const parsed = parseSingleLanguageLrc(data.syncedLyrics);
        if (parsed.length > 0) {
          return parsed;
        }
      }
    }
  } catch {
    // 离线或超时时平滑降级，不中断主流程。
  }

  // 2. 退回模糊检索接口 `/api/search` 并按时长最接近项挑选
  try {
    const query = [cleanArtist, cleanTitle].filter(Boolean).join(' ');
    const params = new URLSearchParams({ q: query });
    const response = await fetch(`https://lrclib.net/api/search?${params.toString()}`, {
      headers,
      signal: AbortSignal.timeout(LRCLIB_TIMEOUT_MS),
    });
    if (!response.ok) {
      return [];
    }

    const list = (await response.json()) as unknown;
    if (!Array.isArray(list)) {
      return [];
    }

    const syncedCandidates = (list as LrclibRecord[]).filter(
      (item) => typeof item.syncedLyrics === 'string' && item.syncedLyrics.trim().length > 0
    );
    if (syncedCandidates.length === 0) {
      return [];
    }

    syncedCandidates.sort((left, right) => {
      if (durationSec <= 10) {
        return 0;
      }
      const leftDiff = typeof left.duration === 'number' ? Math.abs(left.duration - durationSec) : 9_999;
      const rightDiff = typeof right.duration === 'number' ? Math.abs(right.duration - durationSec) : 9_999;
      return leftDiff - rightDiff;
    });

    const best = syncedCandidates[0];
    if (best?.syncedLyrics) {
      const withinTolerance =
        durationSec <= 10 || typeof best.duration !== 'number' || Math.abs(best.duration - durationSec) <= 15;
      if (withinTolerance) {
        return parseSingleLanguageLrc(best.syncedLyrics);
      }
    }
  } catch {
    // 离线环境静默返回空数组。
  }

  return [];
};

/**
 * 安全读取白名单内的本地音频文件字节流，供渲染进程重建真实波形与 Web Audio 播放
 *
 * @param rawPath 本地音频绝对路径
 */
export const readLocalAudioFile = async (rawPath: unknown): Promise<LocalAudioBinaryPayload> => {
  const safePath = validateLocalAudioPath(rawPath);
  const info = await stat(safePath);
  if (!info.isFile()) {
    throw new Error('目标音频路径不是有效文件。');
  }
  if (info.size <= 0) {
    throw new Error('音频文件内容为空。');
  }
  if (info.size > MAX_AUDIO_FILE_BYTES) {
    throw new Error('单个音频文件超过 150MB 上限，暂不支持载入。');
  }

  const buffer = await readFile(safePath);
  return {
    fileName: basename(safePath),
    byteLength: buffer.byteLength,
    data: new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength),
  };
};

/**
 * 执行 PRD 三级单语歌词与元数据自动解析瀑布流：
 * 1. 离线秒读本地音频内嵌 ID3v2 / FLAC Vorbis 标签与同目录同名 `.lrc`；
 * 2. 若仍未命中且允许联网，查询免 Key 公开同步歌词库 LRCLIB；
 * 3. 返回结构化来源说明，供界面透明提示或手动微调。
 *
 * @param rawInput 音频路径、曲目名、歌手名与精确时长
 */
export const resolveMusicLyrics = async (rawInput: unknown): Promise<ResolvedMusicLyricsResult> => {
  const candidate = rawInput && typeof rawInput === 'object' ? (rawInput as ResolveMusicLyricsInput) : {};
  const allowOnline = candidate.allowOnline !== false;
  const durationSec =
    typeof candidate.durationSec === 'number' && Number.isFinite(candidate.durationSec) ? candidate.durationSec : 0;

  let resolvedTitle = typeof candidate.trackTitle === 'string' ? candidate.trackTitle.trim() : '';
  let resolvedArtist = typeof candidate.artist === 'string' ? candidate.artist.trim() : '';
  let embeddedTags: ParsedEmbeddedAudioTags = { lyrics: [] };

  // 1. 若存在有效本地音频路径，优先离线扫描内嵌标签与同目录同名 `.lrc`
  if (typeof candidate.localPath === 'string' && candidate.localPath.trim()) {
    try {
      const safePath = validateLocalAudioPath(candidate.localPath);
      embeddedTags = await readEmbeddedTagsFromFile(safePath);
      if (embeddedTags.trackTitle) {
        resolvedTitle = embeddedTags.trackTitle;
      }
      if (embeddedTags.artist) {
        resolvedArtist = embeddedTags.artist;
      }

      const siblingLyrics = await tryReadSiblingLrc(safePath);
      if (siblingLyrics.length > 0) {
        return {
          source: 'sibling-lrc',
          lyrics: siblingLyrics,
          ...(embeddedTags.trackTitle ? { trackTitle: embeddedTags.trackTitle } : {}),
          ...(embeddedTags.artist ? { artist: embeddedTags.artist } : {}),
          message: `已自动加载同名 .lrc 歌词（${siblingLyrics.length} 句）`,
        };
      }

      if (embeddedTags.lyrics.length > 0) {
        return {
          source: 'embedded-tag',
          lyrics: embeddedTags.lyrics,
          ...(embeddedTags.trackTitle ? { trackTitle: embeddedTags.trackTitle } : {}),
          ...(embeddedTags.artist ? { artist: embeddedTags.artist } : {}),
          message: `已读取音频内嵌同步歌词（${embeddedTags.lyrics.length} 句）`,
        };
      }
    } catch {
      // 路径失效或音频已被移动时，退回曲目名在线检索。
    }
  }

  // 2. 免费免 Key 在线同步歌词库 LRCLIB 检索
  if (allowOnline && resolvedTitle) {
    const lrclibLyrics = await queryLrclibLyrics(resolvedTitle, resolvedArtist, durationSec);
    if (lrclibLyrics.length > 0) {
      return {
        source: 'lrclib',
        lyrics: lrclibLyrics,
        ...(embeddedTags.trackTitle ? { trackTitle: embeddedTags.trackTitle } : {}),
        ...(embeddedTags.artist ? { artist: embeddedTags.artist } : {}),
        message: `已从 LRCLIB 匹配单语同步歌词（${lrclibLyrics.length} 句）`,
      };
    }
  }

  return {
    source: 'none',
    lyrics: [],
    ...(embeddedTags.trackTitle ? { trackTitle: embeddedTags.trackTitle } : {}),
    ...(embeddedTags.artist ? { artist: embeddedTags.artist } : {}),
    message: '未自动命中同步歌词，可手动导入 .lrc 或填入示例歌词',
  };
};
