import { open, readFile, stat } from 'node:fs/promises';
import { basename, dirname, extname, isAbsolute, join, normalize } from 'node:path';
import type {
  MusicCoverCandidate,
  ResolvedMusicCoverResult,
  ResolveMusicCoverInput,
  SearchMusicCoverInput,
} from '@prism-reel/shared';

/**
 * 允许提取内嵌封面的本地音频后缀白名单
 */
const ALLOWED_AUDIO_EXTENSIONS = new Set(['.mp3', '.wav', '.flac', '.m4a', '.aac', '.ogg']);

/**
 * 允许读取的同目录封面图片后缀清单（按优先级排序）
 */
const ALLOWED_IMAGE_EXTENSIONS = ['.jpg', '.jpeg', '.png', '.webp'] as const;

/**
 * 单个本地或在线封面图片允许读取/下载的最大体积上限（8 MB，严格遵守安全红线）
 */
const MAX_COVER_BYTES = 8 * 1024 * 1024;

/**
 * 解析 MP3 / FLAC / M4A 内嵌封面时的最大头部预读字节数（8 MB，覆盖高分辨率无损内嵌封面）
 */
const MAX_EMBEDDED_COVER_SCAN_BYTES = 8 * 1024 * 1024;

/**
 * 免 Key 公开封面接口（iTunes / Openverse / Wikimedia Commons）单次网络请求超时时间（毫秒）
 */
const COVER_FETCH_TIMEOUT_MS = 9_000;

export type HttpFetcher = (url: string, init: RequestInit) => Promise<Response>;

/**
 * 优先使用 Electron 主进程 `net.fetch`（原生继承系统代理与系统证书），纯 Node 单测环境平滑回退 `globalThis.fetch`
 */
const performHttpFetch: HttpFetcher = async (url, init) => {
  if (typeof process !== 'undefined' && process.versions?.electron) {
    try {
      const electronModule = await import('electron');
      if (typeof electronModule.net?.fetch === 'function') {
        // 网络错误交给图库调用方处理，避免绕过系统代理再次发送同一查询。
        return electronModule.net.fetch(url, init);
      }
    } catch {
      // 非 Electron 主进程环境静默回退标准 fetch。
    }
  }
  return fetch(url, init);
};

/**
 * 规范化并筛选允许视频二创与公开发布的开源 CC 许可证（过滤缺失许可、NC 非商业、ND 禁止演绎及未知版权）
 *
 * 仅接受明确可改编与分发的公开许可：CC0、PDM（公有领域）、CC BY、CC BY-SA。
 */
export const normalizeAllowedCcLicense = (rawLicense?: string, rawVersion?: string): string | null => {
  if (typeof rawLicense !== 'string') {
    return null;
  }
  const normalized = rawLicense.trim().toLowerCase().replace(/\s+/g, ' ');
  const match = /^(.+?)(?: (\d+\.\d+)(?: (?:international|unported))?)?$/.exec(normalized);
  const name = match?.[1];
  if (!name) {
    return null;
  }

  const statedVersion = typeof rawVersion === 'string' ? rawVersion.trim() : '';
  if (statedVersion && (!/^\d+\.\d+$/.test(statedVersion) || (match[2] && match[2] !== statedVersion))) {
    return null;
  }
  const version = match[2] ?? statedVersion;
  const suffix = version ? ` ${version}` : '';

  if (/^(?:cc0|cc 0|cc-zero|creative commons zero)$/.test(name)) {
    return `CC0${suffix}`;
  }

  if (/^(?:pdm|public domain(?: mark)?)$/.test(name)) {
    return 'PDM';
  }

  if (/^(?:(?:cc[ -]?)?by[ -]sa|(?:creative commons )?attribution[ -]sharealike)$/.test(name)) {
    return `CC BY-SA${suffix}`;
  }

  if (/^(?:(?:cc[ -]?)?by|(?:creative commons )?attribution)$/.test(name)) {
    return `CC BY${suffix}`;
  }

  return null;
};

/**
 * 校验外部来源页面 URL（仅接受 http/https）
 */
const sanitizeSourcePageUrl = (raw?: string): string | undefined => {
  if (typeof raw !== 'string' || !raw.trim()) {
    return undefined;
  }
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString().slice(0, 512);
    }
  } catch {
    return undefined;
  }
  return undefined;
};

/**
 * 在线检索请求头（标识开源桌面端身份，遵守 Openverse / iTunes 友好调用礼仪）
 */
const COVER_FETCH_HEADERS = {
  Accept: 'application/json',
  'User-Agent': 'PrismReel/0.1 (Open-Source Desktop Music Visualizer)',
};

/**
 * 中文音乐情绪/意象词到高审美英文摄影意境关键词的映射表（离线无模型或 Demo 小样搜图兜底）
 */
const MOOD_KEYWORD_DICTIONARY: readonly [RegExp, string][] = [
  [/午夜|深夜|暗夜|凌晨|黑夜|夜色|晚安|失眠|night|midnight/i, 'midnight dark atmospheric moody'],
  [/雨|暴雨|梅雨|烟雨|雨滴|窗外|rain|drizzle/i, 'rainy night window neon reflection'],
  [/海|海洋|深海|海浪|潮汐|海岸|月海|ocean|sea|wave|tide/i, 'dark ocean waves moonlight reflection'],
  [/樱|樱花|落花|花瓣|春|sakura|cherry|blossom/i, 'cherry blossom night aesthetic petals'],
  [/星|星空|银河|宇宙|黑洞|星球|流星|star|galaxy|cosmos|space/i, 'deep space nebula starry night sky'],
  [/日落|落日|黄昏|晚霞|夕阳|余晖|sunset|dusk|golden/i, 'cinematic sunset golden hour clouds'],
  [/赛博|霓虹|电音|未来|都市|街头|cyber|neon|synth|city/i, 'cyberpunk neon city street night'],
  [/森林|山|云|雾|风|清晨|森|forest|mountain|mist|cloud/i, 'misty pine forest atmospheric landscape'],
  [/江南|古风|国风|水墨|青花|江湖|禅|竹|烟|ink|bamboo|ancient/i, 'misty chinese mountain lake ink aesthetic'],
  [/黑胶|咖啡|爵士|慵懒|复古|旧时光|vinyl|lofi|jazz|retro/i, 'vintage vinyl record warm cafe aesthetic'],
  [/雪|冬|冰|极光|寒|snow|winter|aurora/i, 'winter snowfall aurora night sky'],
  [/火焰|燃烧|摇滚|高燃|狂欢|fire|flame|rock|live/i, 'concert stage dramatic spotlight glow'],
  [
    /孤独|回忆|思念|梦|梦幻|温柔|治愈|寂寞|失落|等待|爱|恋|心动|想念|dream|memory|lonely|love/i,
    'dreamy minimalist twilight silhouette',
  ],
];

/**
 * 内嵌二进制封面提取结果
 */
export interface ExtractedEmbeddedCover {
  mime: 'image/jpeg' | 'image/png' | 'image/webp';
  bytes: Uint8Array;
}

interface ItunesSearchResult {
  results?: {
    trackName?: string;
    artistName?: string;
    trackTimeMillis?: number;
    artworkUrl100?: string;
    artworkUrl60?: string;
  }[];
}

interface OpenverseSearchResult {
  results?: {
    id?: string;
    title?: string;
    url?: string;
    thumbnail?: string;
    foreign_landing_url?: string;
    creator?: string;
    license?: string;
    license_version?: string;
    width?: number;
    height?: number;
  }[];
}

interface WikimediaCommonsSearchResult {
  query?: {
    pages?: Record<
      string,
      {
        pageid?: number;
        title?: string;
        imageinfo?: {
          url?: string;
          thumburl?: string;
          descriptionurl?: string;
          mime?: string;
          width?: number;
          height?: number;
          extmetadata?: {
            Artist?: { value?: string };
            LicenseShortName?: { value?: string };
          };
        }[];
      }
    >;
  };
}

/**
 * 清理 Wikimedia 扩展元数据中的 HTML 标签与冗余空白
 */
const stripHtmlMetadata = (raw?: string): string =>
  (raw ?? '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/**
 * 通过文件魔数严格嗅探位图真实 MIME 类型（仅允许 JPEG / PNG / WebP，拒绝 SVG/HTML 等非位图载荷）
 *
 * @param bytes 原始图像字节切片
 */
export const detectImageMime = (bytes: Uint8Array): 'image/jpeg' | 'image/png' | 'image/webp' | null => {
  if (bytes.length < 12) {
    return null;
  }

  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return 'image/png';
  }

  // WebP: RIFF....WEBP
  if (
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return 'image/webp';
  }

  return null;
};

/**
 * 将通过魔数校验的图片字节转换为安全位图 Data URL
 */
const encodeCoverBytesToDataUrl = (bytes: Uint8Array, mime: 'image/jpeg' | 'image/png' | 'image/webp'): string => {
  const base64 = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('base64');
  return `data:${mime};base64,${base64}`;
};

/**
 * 校验本地音频绝对路径合法性（严防任意路径穿越）
 */
const validateLocalAudioPath = (rawPath: unknown): string | null => {
  if (typeof rawPath !== 'string') {
    return null;
  }
  const trimmed = rawPath.trim();
  if (!trimmed || trimmed.includes('\0') || !isAbsolute(trimmed)) {
    return null;
  }
  const normalized = normalize(trimmed);
  if (!ALLOWED_AUDIO_EXTENSIONS.has(extname(normalized).toLowerCase())) {
    return null;
  }
  return normalized;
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
 * 读取大端无符号 32 位整数
 */
const readUint32BE = (buf: Uint8Array, offset: number): number =>
  ((buf[offset]! << 24) | (buf[offset + 1]! << 16) | (buf[offset + 2]! << 8) | buf[offset + 3]!) >>> 0;

/**
 * 在 ID3 载荷中查找空终止符位置（适配单字节 ISO/UTF-8 与双字节 UTF-16）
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
 * 解析 MP3 内嵌 ID3v2.3 / ID3v2.4 `APIC` 专辑封面帧（优先选取 Front Cover 类型 0x03）
 */
const extractId3v2Cover = (buf: Uint8Array): ExtractedEmbeddedCover | null => {
  if (buf.length < 10 || buf[0] !== 0x49 || buf[1] !== 0x44 || buf[2] !== 0x33) {
    return null;
  }
  const majorVersion = buf[3]!;
  if (majorVersion !== 3 && majorVersion !== 4) {
    return null;
  }

  const flags = buf[5]!;
  const tagSize = readSynchsafeInt(buf, 6);
  const tagEnd = Math.min(buf.length, 10 + tagSize);
  let cursor = 10;

  if ((flags & 0x40) !== 0 && cursor + 4 <= tagEnd) {
    const extSize = majorVersion === 4 ? readSynchsafeInt(buf, cursor) : readUint32BE(buf, cursor);
    cursor += majorVersion === 4 ? extSize : extSize + 4;
  }

  let fallbackCover: ExtractedEmbeddedCover | null = null;

  while (cursor + 10 <= tagEnd) {
    const frameId = String.fromCharCode(buf[cursor]!, buf[cursor + 1]!, buf[cursor + 2]!, buf[cursor + 3]!);
    if (!/^[A-Z0-9]{4}$/.test(frameId)) {
      break;
    }

    const frameSize = majorVersion === 4 ? readSynchsafeInt(buf, cursor + 4) : readUint32BE(buf, cursor + 4);
    const dataStart = cursor + 10;
    const dataEnd = Math.min(tagEnd, dataStart + frameSize);
    cursor = dataEnd;

    if (frameId !== 'APIC' || dataEnd - dataStart < 16) {
      continue;
    }

    const payload = buf.subarray(dataStart, dataEnd);
    const encoding = payload[0]!;
    const mimeEnd = findId3Terminator(payload, 1, 0);
    const pictureTypeOffset = mimeEnd + 1;
    if (pictureTypeOffset + 1 >= payload.length) {
      continue;
    }

    const pictureType = payload[pictureTypeOffset]!;
    const descStart = pictureTypeOffset + 1;
    const descEnd = findId3Terminator(payload, descStart, encoding);
    const imgStart = descEnd + (encoding === 1 || encoding === 2 ? 2 : 1);
    if (imgStart >= payload.length) {
      continue;
    }

    const imgBytes = payload.subarray(imgStart);
    const mime = detectImageMime(imgBytes);
    if (!mime) {
      continue;
    }

    const candidate: ExtractedEmbeddedCover = { mime, bytes: imgBytes };
    if (pictureType === 0x03) {
      return candidate;
    }
    if (!fallbackCover) {
      fallbackCover = candidate;
    }
  }

  return fallbackCover;
};

/**
 * 解析 FLAC 内嵌 `METADATA_BLOCK_PICTURE`（块类型 6）封面图片
 */
const extractFlacCover = (buf: Uint8Array): ExtractedEmbeddedCover | null => {
  if (buf.length < 8 || buf[0] !== 0x66 || buf[1] !== 0x4c || buf[2] !== 0x61 || buf[3] !== 0x43) {
    return null;
  }

  let cursor = 4;
  let fallbackCover: ExtractedEmbeddedCover | null = null;

  while (cursor + 4 <= buf.length) {
    const header = buf[cursor]!;
    const isLast = (header & 0x80) !== 0;
    const blockType = header & 0x7f;
    const blockLen = (buf[cursor + 1]! << 16) | (buf[cursor + 2]! << 8) | buf[cursor + 3]!;
    const blockStart = cursor + 4;
    const blockEnd = Math.min(buf.length, blockStart + blockLen);
    cursor = blockEnd;

    if (blockType === 6 && blockEnd - blockStart >= 32) {
      const payload = buf.subarray(blockStart, blockEnd);
      const pictureType = readUint32BE(payload, 0);
      const mimeLen = readUint32BE(payload, 4);
      let pos = 8 + mimeLen;
      if (pos + 4 <= payload.length) {
        const descLen = readUint32BE(payload, pos);
        pos += 4 + descLen + 16;
        if (pos + 4 <= payload.length) {
          const dataLen = readUint32BE(payload, pos);
          pos += 4;
          if (dataLen > 12 && pos + dataLen <= payload.length) {
            const imgBytes = payload.subarray(pos, pos + dataLen);
            const mime = detectImageMime(imgBytes);
            if (mime) {
              const found: ExtractedEmbeddedCover = { mime, bytes: imgBytes };
              if (pictureType === 3) {
                return found;
              }
              if (!fallbackCover) {
                fallbackCover = found;
              }
            }
          }
        }
      }
    }

    if (isLast) {
      break;
    }
  }

  return fallbackCover;
};

/**
 * 递归遍历 MP4 / M4A ISO-BMFF 容器盒，提取 `moov → udta → meta → ilst → covr → data` 内嵌封面
 */
const walkMp4BoxesForCovr = (buf: Uint8Array, start: number, end: number, depth = 0): ExtractedEmbeddedCover | null => {
  if (depth > 8 || end - start < 8) {
    return null;
  }

  let cursor = start;
  while (cursor + 8 <= end) {
    let boxSize = readUint32BE(buf, cursor);
    const boxType = String.fromCharCode(buf[cursor + 4]!, buf[cursor + 5]!, buf[cursor + 6]!, buf[cursor + 7]!);
    let headerSize = 8;

    if (boxSize === 1 && cursor + 16 <= end) {
      const hi = readUint32BE(buf, cursor + 8);
      const lo = readUint32BE(buf, cursor + 12);
      boxSize = hi * 0x100000000 + lo;
      headerSize = 16;
    } else if (boxSize === 0) {
      boxSize = end - cursor;
    }

    if (boxSize < headerSize) {
      break;
    }

    const boxEnd = Math.min(end, cursor + boxSize);
    const bodyStart = cursor + headerSize;

    if (boxType === 'covr') {
      // covr 内嵌套一个或多个 data 盒（data 载荷前 8 字节为 type + locale，之后为图片原字节）
      let inner = bodyStart;
      while (inner + 16 <= boxEnd) {
        const innerSize = readUint32BE(buf, inner);
        const innerType = String.fromCharCode(buf[inner + 4]!, buf[inner + 5]!, buf[inner + 6]!, buf[inner + 7]!);
        if (innerSize < 16) {
          break;
        }
        const innerEnd = Math.min(boxEnd, inner + innerSize);
        if (innerType === 'data' && innerEnd > inner + 16) {
          const imgBytes = buf.subarray(inner + 16, innerEnd);
          const mime = detectImageMime(imgBytes);
          if (mime) {
            return { mime, bytes: imgBytes };
          }
        }
        inner = innerEnd;
      }
    } else if (boxType === 'moov' || boxType === 'udta' || boxType === 'ilst') {
      const found = walkMp4BoxesForCovr(buf, bodyStart, boxEnd, depth + 1);
      if (found) {
        return found;
      }
    } else if (boxType === 'meta' && bodyStart + 4 < boxEnd) {
      // meta 属于 FullBox，跳过 4 字节 version + flags 后继续遍历子盒
      const found = walkMp4BoxesForCovr(buf, bodyStart + 4, boxEnd, depth + 1);
      if (found) {
        return found;
      }
    }

    cursor = boxEnd;
  }

  return null;
};

/**
 * 从 MP3 / FLAC / M4A 音频二进制字节流中原生离线提取内嵌专辑封面
 *
 * @param buf 音频二进制切片
 * @param ext 音频后缀（如 `.mp3` / `.flac` / `.m4a`）
 */
export const extractEmbeddedCoverFromBuffer = (buf: Uint8Array, ext = ''): ExtractedEmbeddedCover | null => {
  const normalizedExt = ext.toLowerCase();
  if (normalizedExt === '.flac' || (buf.length >= 4 && buf[0] === 0x66 && buf[1] === 0x4c && buf[2] === 0x61)) {
    return extractFlacCover(buf);
  }
  if (normalizedExt === '.m4a' || (buf.length >= 8 && buf[4] === 0x66 && buf[5] === 0x74 && buf[6] === 0x79)) {
    return walkMp4BoxesForCovr(buf, 0, buf.length);
  }
  const id3 = extractId3v2Cover(buf);
  if (id3) {
    return id3;
  }
  return walkMp4BoxesForCovr(buf, 0, buf.length);
};

/**
 * 预读音频文件头并提取内嵌封面（最多预读 8MB，避免完整读取超大无损文件）
 */
const tryReadEmbeddedCoverFromFile = async (audioPath: string): Promise<MusicCoverCandidate | null> => {
  const handle = await open(audioPath, 'r');
  try {
    const fileStat = await handle.stat();
    const readSize = Math.min(fileStat.size, MAX_EMBEDDED_COVER_SCAN_BYTES);
    if (readSize <= 16) {
      return null;
    }
    const buffer = Buffer.allocUnsafe(readSize);
    const { bytesRead } = await handle.read(buffer, 0, readSize, 0);
    const extracted = extractEmbeddedCoverFromBuffer(buffer.subarray(0, bytesRead), extname(audioPath));
    if (!extracted || extracted.bytes.byteLength > MAX_COVER_BYTES) {
      return null;
    }
    return {
      id: `embedded-${basename(audioPath)}`,
      source: 'embedded',
      dataUrl: encodeCoverBytesToDataUrl(extracted.bytes, extracted.mime),
      title: '音频内嵌封面',
    };
  } catch {
    return null;
  } finally {
    await handle.close();
  }
};

/**
 * 扫描音频文件同目录下的同名图片或常见封面文件（`<track>.*` / `cover.*` / `folder.*` / `front.*`）
 */
const tryReadSiblingCover = async (audioPath: string): Promise<MusicCoverCandidate | null> => {
  const dir = dirname(audioPath);
  const stem = basename(audioPath, extname(audioPath));
  const stemNames = [stem, 'cover', 'Cover', 'folder', 'Folder', 'front'];

  for (const name of stemNames) {
    for (const ext of ALLOWED_IMAGE_EXTENSIONS) {
      const candidatePath = join(dir, `${name}${ext}`);
      try {
        const info = await stat(candidatePath);
        if (!info.isFile() || info.size < 16 || info.size > MAX_COVER_BYTES) {
          continue;
        }
        const rawBuffer = await readFile(candidatePath);
        const bytes = new Uint8Array(rawBuffer.buffer, rawBuffer.byteOffset, rawBuffer.byteLength);
        const mime = detectImageMime(bytes);
        if (!mime) {
          continue;
        }
        return {
          id: `sibling-${basename(candidatePath)}`,
          source: 'sibling',
          dataUrl: encodeCoverBytesToDataUrl(bytes, mime),
          title: `同目录封面 · ${basename(candidatePath)}`,
        };
      } catch {
        // 文件不存在属于正常情况，继续扫描下一个候选名。
      }
    }
  }

  return null;
};

/**
 * 将中文歌名、歌手或用户关键词映射为高审美英文摄影意境词，供免 Key Openverse CC 图库检索
 *
 * @param rawQuery 用户主动输入的意境检索词或 AI 建议词
 * @param trackTitle 可选曲目标题
 * @param artist 可选歌手名
 */
export const buildMoodSearchQuery = (rawQuery = '', trackTitle = '', artist = ''): string => {
  const cleanedRaw = rawQuery.trim();
  // 若已包含明确的英文摄影关键词且不含中文或本地路径特征，清洗为纯英文词组后保留
  if (
    cleanedRaw &&
    /[a-z]{3,}/i.test(cleanedRaw) &&
    !/[\u4e00-\u9fa5]/.test(cleanedRaw) &&
    !/[\\/:]/.test(cleanedRaw)
  ) {
    const safeWords = cleanedRaw
      .replace(/[^a-zA-Z0-9\s-]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .split(' ')
      .filter((word) => word.length >= 2)
      .slice(0, 8);
    if (safeWords.length > 0) {
      return safeWords.join(' ').slice(0, 80);
    }
  }

  const combinedText = [cleanedRaw, trackTitle, artist].filter(Boolean).join(' ');
  const matchedPhrases: string[] = [];
  for (const [pattern, phrase] of MOOD_KEYWORD_DICTIONARY) {
    if (pattern.test(combinedText)) {
      matchedPhrases.push(phrase);
      if (matchedPhrases.length >= 2) {
        break;
      }
    }
  }

  if (matchedPhrases.length > 0) {
    return `${matchedPhrases.join(' ')} cinematic`;
  }

  return 'midnight atmospheric abstract light minimal aesthetic';
};

/**
 * 安全下载远程位图，严格限制体积 <= 8MB 并执行字节魔数校验（绝不信任远程 Content-Type）
 */
const downloadVerifiedImageAsDataUrl = async (
  url: string,
  fetcher: HttpFetcher = performHttpFetch
): Promise<string | null> => {
  try {
    const parsedUrl = new URL(url);
    if (parsedUrl.protocol !== 'https:' && parsedUrl.protocol !== 'http:') {
      return null;
    }

    const response = await fetcher(parsedUrl.toString(), {
      headers: { 'User-Agent': COVER_FETCH_HEADERS['User-Agent'] },
      signal: AbortSignal.timeout(COVER_FETCH_TIMEOUT_MS),
    });
    if (!response.ok) {
      return null;
    }

    const contentLengthHeader = Number(response.headers.get('content-length') ?? 0);
    if (Number.isFinite(contentLengthHeader) && contentLengthHeader > MAX_COVER_BYTES) {
      return null;
    }

    const arrayBuffer = await response.arrayBuffer();
    if (arrayBuffer.byteLength < 64 || arrayBuffer.byteLength > MAX_COVER_BYTES) {
      return null;
    }

    const bytes = new Uint8Array(arrayBuffer);
    const mime = detectImageMime(bytes);
    if (!mime) {
      return null;
    }

    return encodeCoverBytesToDataUrl(bytes, mime);
  } catch {
    return null;
  }
};

/**
 * 规整字符串以便进行歌名/歌手相似度匹配
 */
const normalizeMatchText = (value: string): string =>
  value
    .toLowerCase()
    .replace(/\(.*?\)|\[.*?\]|（.*?）|【.*?】/g, ' ')
    .replace(/[^\p{L}\p{N}]+/gu, '')
    .trim();

/**
 * 第 2 级：查询免 Key iTunes Search API 获取正规发行歌曲高清专辑封面（带时长容差防串歌）
 */
const queryItunesCover = async (
  trackTitle: string,
  artist: string,
  durationSec: number
): Promise<MusicCoverCandidate | null> => {
  const cleanTitle = trackTitle.trim();
  const cleanArtist = artist.trim();
  if (!cleanTitle) {
    return null;
  }

  try {
    const term = [cleanArtist, cleanTitle].filter(Boolean).join(' ');
    const params = new URLSearchParams({
      term,
      entity: 'song',
      limit: '6',
    });
    const response = await performHttpFetch(`https://itunes.apple.com/search?${params.toString()}`, {
      headers: COVER_FETCH_HEADERS,
      signal: AbortSignal.timeout(COVER_FETCH_TIMEOUT_MS),
    });
    if (!response.ok) {
      return null;
    }

    const payload = (await response.json()) as ItunesSearchResult;
    const list = Array.isArray(payload.results) ? payload.results : [];
    if (list.length === 0) {
      return null;
    }

    const normTitle = normalizeMatchText(cleanTitle);
    const normArtist = normalizeMatchText(cleanArtist);

    let bestItem: NonNullable<ItunesSearchResult['results']>[number] | null = null;
    let bestScore = -1;

    for (const item of list) {
      if (!item.artworkUrl100 && !item.artworkUrl60) {
        continue;
      }
      const itemTitle = normalizeMatchText(item.trackName ?? '');
      const itemArtist = normalizeMatchText(item.artistName ?? '');
      if (!itemTitle) {
        continue;
      }

      let score = 0;
      if (itemTitle === normTitle) {
        score += 5;
      } else if (itemTitle.includes(normTitle) || normTitle.includes(itemTitle)) {
        score += 3;
      } else {
        continue;
      }

      if (normArtist && itemArtist) {
        if (itemArtist === normArtist || itemArtist.includes(normArtist) || normArtist.includes(itemArtist)) {
          score += 3;
        }
      }

      if (durationSec > 10 && typeof item.trackTimeMillis === 'number' && item.trackTimeMillis > 0) {
        const diffSec = Math.abs(item.trackTimeMillis / 1000 - durationSec);
        if (diffSec <= 6) {
          score += 4;
        } else if (diffSec > 18) {
          score -= 4;
        }
      }

      if (score > bestScore) {
        bestScore = score;
        bestItem = item;
      }
    }

    if (!bestItem || bestScore < 3) {
      return null;
    }

    const rawArtUrl = bestItem.artworkUrl100 ?? bestItem.artworkUrl60 ?? '';
    const highResUrl = rawArtUrl.replace(/\/\d+x\d+bb\.(jpg|png|webp)/i, '/600x600bb.jpg');
    const dataUrl = await downloadVerifiedImageAsDataUrl(highResUrl);
    if (!dataUrl) {
      return null;
    }

    const label = [bestItem.artistName, bestItem.trackName].filter(Boolean).join(' - ') || cleanTitle;
    return {
      id: `itunes-${Date.now()}`,
      source: 'itunes',
      dataUrl,
      title: `专辑封面 · ${label}`,
    };
  } catch {
    return null;
  }
};

/**
 * 第 3 级：查询免 Key 开源 CC 协议图库 Openverse 获取 4~6 张高契合意境候选图（天然适配 Demo 小样与原创曲）
 */
const queryOpenverseCovers = async (
  query: string,
  limit = 4,
  fetcher: HttpFetcher = performHttpFetch
): Promise<MusicCoverCandidate[]> => {
  const safeLimit = Math.min(6, Math.max(1, Math.round(limit)));
  const cleanQuery = query.trim();
  if (!cleanQuery) {
    return [];
  }

  try {
    const params = new URLSearchParams({
      q: cleanQuery,
      page_size: String(Math.min(12, safeLimit * 3)),
      license_type: 'commercial,modification',
      mature: 'false',
    });
    const response = await fetcher(`https://api.openverse.org/v1/images/?${params.toString()}`, {
      headers: COVER_FETCH_HEADERS,
      signal: AbortSignal.timeout(COVER_FETCH_TIMEOUT_MS),
    });
    if (!response.ok) {
      throw new Error(`Openverse 请求失败（HTTP ${response.status}）。`);
    }

    const payload = (await response.json()) as OpenverseSearchResult;
    const rawItems = Array.isArray(payload.results) ? payload.results : [];

    // 严格校验开源许可（仅保留允许二创和公开发布的 CC0/PDM/CC BY/CC BY-SA），同时过滤极端宽高比
    const filtered = rawItems
      .map((item) => ({
        item,
        normalizedLicense: normalizeAllowedCcLicense(item.license, item.license_version),
      }))
      .filter(({ item, normalizedLicense }) => {
        if (!normalizedLicense) {
          return false;
        }
        const targetUrl = item.thumbnail || item.url;
        if (!targetUrl) {
          return false;
        }
        if (item.width && item.height) {
          const aspect = item.width / Math.max(1, item.height);
          if (aspect < 0.45 || aspect > 2.4) {
            return false;
          }
        }
        return true;
      });

    const batch = filtered.slice(0, safeLimit + 2);
    const settled = await Promise.allSettled(
      batch.map(async ({ item, normalizedLicense }, index): Promise<MusicCoverCandidate | null> => {
        const imgUrl = item.thumbnail || item.url || '';
        const dataUrl = await downloadVerifiedImageAsDataUrl(imgUrl, fetcher);
        if (!dataUrl || !normalizedLicense) {
          return null;
        }
        const creator = item.creator?.trim().slice(0, 60) || 'Openverse Contributor';
        const sourcePageUrl = sanitizeSourcePageUrl(item.foreign_landing_url || item.url);
        return {
          id: `openverse-${item.id || index}`,
          source: 'openverse',
          dataUrl,
          title: item.title?.trim().slice(0, 40) || `意境候选 ${index + 1}`,
          creator,
          license: normalizedLicense,
          ...(sourcePageUrl ? { sourcePageUrl } : {}),
          attribution: `${creator} (${normalizedLicense}) · Openverse`,
        };
      })
    );

    const candidates: MusicCoverCandidate[] = [];
    for (const entry of settled) {
      if (entry.status === 'fulfilled' && entry.value) {
        candidates.push(entry.value);
        if (candidates.length >= safeLimit) {
          break;
        }
      }
    }
    return candidates;
  } catch (error) {
    throw new Error('Openverse 图片检索失败。', { cause: error });
  }
};

/**
 * 第 3 级冗余源：查询免 Key Wikimedia Commons 开源 CC 摄影图库（如实标注 `source: 'wikimedia'` 并按许可严格筛选）
 */
const queryWikimediaCommonsCovers = async (
  query: string,
  limit = 4,
  fetcher: HttpFetcher = performHttpFetch
): Promise<MusicCoverCandidate[]> => {
  const safeLimit = Math.min(6, Math.max(1, Math.round(limit)));
  const cleanQuery = query.trim();
  if (!cleanQuery) {
    return [];
  }

  try {
    const params = new URLSearchParams({
      action: 'query',
      generator: 'search',
      gsrsearch: `filetype:bitmap ${cleanQuery}`,
      gsrnamespace: '6',
      gsrlimit: String(Math.min(10, safeLimit * 2 + 2)),
      prop: 'imageinfo',
      iiprop: 'url|size|mime|extmetadata',
      iiurlwidth: '1280',
      format: 'json',
    });

    const response = await fetcher(`https://commons.wikimedia.org/w/api.php?${params.toString()}`, {
      headers: COVER_FETCH_HEADERS,
      signal: AbortSignal.timeout(COVER_FETCH_TIMEOUT_MS),
    });
    if (!response.ok) {
      throw new Error(`Wikimedia Commons 请求失败（HTTP ${response.status}）。`);
    }

    const payload = (await response.json()) as WikimediaCommonsSearchResult;
    const pages = Object.values(payload.query?.pages ?? {});
    const filtered = pages
      .map((page) => {
        const info = page.imageinfo?.[0];
        const rawLicense = stripHtmlMetadata(info?.extmetadata?.LicenseShortName?.value);
        return {
          page,
          info,
          normalizedLicense: normalizeAllowedCcLicense(rawLicense),
        };
      })
      .filter(({ info, normalizedLicense }) => {
        if (!info || !normalizedLicense) {
          return false;
        }
        if (info.mime !== 'image/jpeg' && info.mime !== 'image/png' && info.mime !== 'image/webp') {
          return false;
        }
        const targetUrl = info.thumburl || info.url;
        if (!targetUrl) {
          return false;
        }
        if (info.width && info.height) {
          if (info.width < 480 || info.height < 320) {
            return false;
          }
          const aspect = info.width / Math.max(1, info.height);
          if (aspect < 0.45 || aspect > 2.4) {
            return false;
          }
        }
        return true;
      });

    const batch = filtered.slice(0, safeLimit + 2);
    const settled = await Promise.allSettled(
      batch.map(async ({ page, info, normalizedLicense }, index): Promise<MusicCoverCandidate | null> => {
        const imgUrl = info?.thumburl || info?.url || '';
        if (!imgUrl || !normalizedLicense) {
          return null;
        }
        const dataUrl = await downloadVerifiedImageAsDataUrl(imgUrl, fetcher);
        if (!dataUrl) {
          return null;
        }
        const rawTitle = (page.title ?? '')
          .replace(/^File:/i, '')
          .replace(/\.[^.]+$/, '')
          .replace(/_/g, ' ')
          .trim();
        const creator = stripHtmlMetadata(info?.extmetadata?.Artist?.value).slice(0, 60) || 'Wikimedia Contributor';
        const sourcePageUrl = sanitizeSourcePageUrl(info?.descriptionurl || info?.url);
        return {
          id: `wikimedia-${page.pageid || index}`,
          source: 'wikimedia',
          dataUrl,
          title: rawTitle.slice(0, 40) || `意境候选 ${index + 1}`,
          creator,
          license: normalizedLicense,
          ...(sourcePageUrl ? { sourcePageUrl } : {}),
          attribution: `${creator} (${normalizedLicense}) · Wikimedia Commons`,
        };
      })
    );

    const candidates: MusicCoverCandidate[] = [];
    for (const entry of settled) {
      if (entry.status === 'fulfilled' && entry.value) {
        candidates.push(entry.value);
        if (candidates.length >= safeLimit) {
          break;
        }
      }
    }
    return candidates;
  } catch (error) {
    throw new Error('Wikimedia Commons 图片检索失败。', { cause: error });
  }
};

/**
 * 并行查询免 Key Openverse 与 Wikimedia Commons 开源摄影图库并汇总去重，避免单源 504 导致搜图空手而归
 */
const queryFreeCcMoodCovers = async (
  query: string,
  limit = 4,
  fetcher: HttpFetcher = performHttpFetch
): Promise<MusicCoverCandidate[]> => {
  const safeLimit = Math.min(6, Math.max(1, Math.round(limit)));
  const [openverseRes, wikimediaRes] = await Promise.allSettled([
    queryOpenverseCovers(query, safeLimit, fetcher),
    queryWikimediaCommonsCovers(query, safeLimit, fetcher),
  ]);
  if (openverseRes.status === 'rejected' && wikimediaRes.status === 'rejected') {
    throw new AggregateError([openverseRes.reason, wikimediaRes.reason], '开源图库连接失败，请稍后重试。');
  }

  const combined: MusicCoverCandidate[] = [];
  const seenIds = new Set<string>();
  const lists = [
    openverseRes.status === 'fulfilled' ? openverseRes.value : [],
    wikimediaRes.status === 'fulfilled' ? wikimediaRes.value : [],
  ];

  for (const list of lists) {
    for (const item of list) {
      if (seenIds.has(item.id)) {
        continue;
      }
      seenIds.add(item.id);
      combined.push(item);
      if (combined.length >= safeLimit) {
        return combined;
      }
    }
  }
  return combined;
};

/**
 * 执行 4 级零 Key 智能封面解析瀑布流（由用户主动开启智能封面后调用）：
 * 1. 离线秒读本地音频内嵌封面（MP3 APIC / FLAC PICTURE / M4A covr）与同目录封面图；
 * 2. 若允许联网且未命中本地封面，检索免 Key iTunes 曲库高清封面（防串歌时长校验）；
 * 3. 若为无曲库记录的 Demo 小样或仍无封面，自动用英文摄影意境词检索免 Key Openverse CC 候选图；
 * 4. 全部未命中时返回 `source: 'none'`，由渲染内核无感降级为离线艺术封套兜底。
 *
 * @param rawInput 音频路径、歌名、歌手、时长与意境关键词
 */
export const resolveMusicCover = async (rawInput: unknown): Promise<ResolvedMusicCoverResult> => {
  const input = rawInput && typeof rawInput === 'object' ? (rawInput as ResolveMusicCoverInput) : {};
  const allowOnline = input.allowOnline !== false;
  const trackTitle = typeof input.trackTitle === 'string' ? input.trackTitle.trim() : '';
  const artist = typeof input.artist === 'string' ? input.artist.trim() : '';
  const durationSec =
    typeof input.durationSec === 'number' && Number.isFinite(input.durationSec) ? input.durationSec : 0;
  const moodKeywords = typeof input.moodKeywords === 'string' ? input.moodKeywords.trim() : '';
  const searchQuery = buildMoodSearchQuery(moodKeywords, trackTitle, artist);

  const candidates: MusicCoverCandidate[] = [];
  const safePath = validateLocalAudioPath(input.localPath);

  // 第 1 级：本地离线秒读（音频内嵌封面 + 同目录封面图）
  if (safePath) {
    const embedded = await tryReadEmbeddedCoverFromFile(safePath);
    if (embedded) {
      candidates.push(embedded);
    }

    const sibling = await tryReadSiblingCover(safePath);
    if (sibling) {
      candidates.push(sibling);
    }

    if (candidates.length > 0) {
      const primary = candidates[0]!;
      return {
        primary,
        candidates,
        source: primary.source,
        searchQuery,
        message: primary.source === 'embedded' ? '已离线提取音频内嵌专辑封面' : `已加载${primary.title}`,
      };
    }
  }

  // 第 2 级：正规歌曲免 Key iTunes 高清专辑封面
  if (allowOnline && trackTitle) {
    const itunesCover = await queryItunesCover(trackTitle, artist, durationSec);
    if (itunesCover) {
      candidates.push(itunesCover);
      return {
        primary: itunesCover,
        candidates,
        source: 'itunes',
        searchQuery,
        message: '已从曲库匹配高清专辑封面（可随时切换意境图或本地换图）',
      };
    }
  }

  // 第 3 级：Demo 小样 / 非曲库曲目免 Key 开源 CC 意境图并行检索（Openverse + Wikimedia Commons）
  if (allowOnline) {
    // 自动封面仍可降级为本地艺术封套；显式搜图则向导演回传真实的联网失败。
    const moodList = await queryFreeCcMoodCovers(searchQuery, 4).catch(() => []);
    if (moodList.length > 0) {
      const primary = moodList[0]!;
      return {
        primary,
        candidates: moodList,
        source: primary.source,
        searchQuery,
        message: `未命中专辑曲库，已按「${searchQuery}」精选 ${moodList.length} 张开源 CC 意境候选图`,
      };
    }
  }

  return {
    primary: null,
    candidates: [],
    source: 'none',
    searchQuery,
    message: '当前离线或未搜到外部图片，已启用本地程序艺术封套（可随时手动选图或搜索意境词）',
  };
};

/**
 * 响应用户手动输入关键词，从免 Key Openverse 与 Wikimedia Commons 开源 CC 图库检索 4~6 张意境候选图
 *
 * @param rawInput 检索关键词、可选歌名与数量上限
 * @param deps 可选 HTTP 请求注入（供单元测试隔离外部网络并验证许可筛选）
 */
export const searchMusicCover = async (
  rawInput: unknown,
  deps?: { fetcher?: HttpFetcher }
): Promise<ResolvedMusicCoverResult> => {
  const input = rawInput && typeof rawInput === 'object' ? (rawInput as Partial<SearchMusicCoverInput>) : {};
  const rawQuery = typeof input.query === 'string' ? input.query.trim() : '';
  const trackTitle = typeof input.trackTitle === 'string' ? input.trackTitle.trim() : '';
  const artist = typeof input.artist === 'string' ? input.artist.trim() : '';
  const limit = typeof input.limit === 'number' && Number.isFinite(input.limit) ? input.limit : 4;

  const searchQuery = buildMoodSearchQuery(rawQuery, trackTitle, artist);
  const freeCcList = await queryFreeCcMoodCovers(searchQuery, limit, deps?.fetcher ?? performHttpFetch);

  if (freeCcList.length > 0) {
    const primary = freeCcList[0]!;
    return {
      primary,
      candidates: freeCcList,
      source: primary.source,
      searchQuery,
      message: `已按「${searchQuery}」找到 ${freeCcList.length} 张开源 CC 意境候选图`,
    };
  }

  return {
    primary: null,
    candidates: [],
    source: 'none',
    searchQuery,
    message: `未找到「${rawQuery || searchQuery}」对应的开源 CC 意境图，可换个关键词或直接选本地图片`,
  };
};
