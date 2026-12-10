import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { basename, extname, isAbsolute, join, normalize, relative } from 'node:path';
import type {
  ImportMusicImageAssetInput,
  LocalImageBinaryPayload,
  MusicAssetAttribution,
  MusicProjectImageAssetSummary,
  ReadMusicImageAssetInput,
} from '@prism-reel/shared';

import { detectImageMime } from './music-cover-service';

/**
 * 允许作为本地图片背景导入的文件扩展名白名单
 */
export const ALLOWED_PROJECT_IMAGE_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.webp']);

/**
 * 允许导入的单个本地原始图片体积上限（50 MiB，足够覆盖 8K 高清 PNG 素材）
 */
export const MAX_IMPORT_IMAGE_BYTES = 50 * 1024 * 1024;

/**
 * 规范化落盘图片的最长边像素上限（兼顾 1080p/2K 清晰度与 WebGL2 显存开销）
 */
export const MAX_NORMALIZED_IMAGE_EDGE = 2560;

const SAFE_ID_PATTERN = /^[a-zA-Z0-9_-]{4,120}$/;
const MANIFEST_FILE_NAME = 'manifest.json';

type SupportedImageMime = 'image/png' | 'image/jpeg' | 'image/webp';

/**
 * 落盘清单单条资产元数据
 */
export interface StoredAssetManifestEntry extends MusicProjectImageAssetSummary {
  diskFileName: string;
  importedAt: number;
}

/**
 * 图像解码与尺寸规范化钩子返回结构
 */
export interface NormalizedImageOutput {
  bytes: Uint8Array;
  mimeType: SupportedImageMime;
  width: number;
  height: number;
}

/**
 * 跨归属方复制受控图片资产入参（用于项目 ↔ 模板之间建立独立资产副本）
 */
export interface CopyImageAssetInput {
  fromOwnerId: string;
  assetId: string;
  toOwnerId: string;
}

/**
 * 项目图片资产存储服务外部依赖（便于单元测试隔离 Electron 运行时与故障注入）
 */
export interface ProjectImageAssetStoreDeps {
  /**
   * 返回存放全部项目与模板图片资产的根目录绝对路径（如 `userData/assets`）
   */
  getAssetsRootDir: () => string;

  /**
   * 解码校验真实像素并在超限时等比缩放图片
   */
  decodeAndNormalizeImage: (
    rawBytes: Uint8Array,
    detectedMime: SupportedImageMime
  ) => Promise<NormalizedImageOutput> | NormalizedImageOutput;

  /**
   * 可选清单写入钩子（供单元测试注入写入失败故障，默认执行临时文件原子替换）
   */
  writeManifest?: (ownerDir: string, entries: StoredAssetManifestEntry[]) => Promise<void>;
}

/**
 * 构造个人模板专属受控资产目录标识，彻底与源项目目录物理隔离
 *
 * @param templateId 模板 UUID
 */
export const buildTemplateAssetOwnerId = (templateId: string): string => {
  return `tpl-${templateId.trim()}`;
};

/**
 * 从自然语言输入中剥离本地磁盘文件路径文本（含引号包裹与中文/空格），避免截断路径污染项目标题
 *
 * @param raw 原始输入文本
 */
export const stripLocalPathsFromText = (raw: string): string => {
  if (!raw) {
    return '';
  }

  return (
    raw
      // 1. 引号包裹的 Windows 或 POSIX 绝对路径（允许包含空格与中文）
      .replace(/["'“”‘’](?:[a-zA-Z]:[\\/]|\/)[^"'“”‘’\r\n]+["'“”‘’]/g, ' ')
      // 2. 非引号包裹的 Windows 盘符路径（匹配至换行或空白）
      .replace(/(?:^|[\s,，；;])([a-zA-Z]:[\\/][^\s"'<>|?*]+)/g, ' ')
      // 3. 非引号包裹的 POSIX 常见目录路径（如 /Users/... /home/... /tmp/...）
      .replace(/(?:^|[\s,，；;])(\/(?:Users|home|tmp|var|mnt|Volumes|opt|srv)\/[^\s"'<>|?*]+)/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
  );
};

/**
 * 校验受控标识（projectId / templateOwnerId / assetId）格式合法性，彻底杜绝目录穿越字符
 */
const assertSafeIdentifier = (raw: unknown, label: string): string => {
  if (typeof raw !== 'string') {
    throw new Error(`${label}格式无效。`);
  }
  const trimmed = raw.trim();
  if (!SAFE_ID_PATTERN.test(trimmed)) {
    throw new Error(`${label}包含非法字符，已拒绝访问。`);
  }
  return trimmed;
};

/**
 * 确认目标路径严格位于指定根目录内部
 */
const assertInsideDirectory = (targetPath: string, rootDir: string): string => {
  const normTarget = normalize(targetPath);
  const normRoot = normalize(rootDir);
  const rel = relative(normRoot, normTarget);
  if (!rel || rel.startsWith('..') || isAbsolute(rel)) {
    throw new Error('检测到越权资产路径，已拒绝访问。');
  }
  return normTarget;
};

/**
 * 将 MIME 类型映射为受控落盘后缀
 */
const mimeToExtension = (mimeType: SupportedImageMime): string => {
  if (mimeType === 'image/jpeg') {
    return '.jpg';
  }
  if (mimeType === 'image/webp') {
    return '.webp';
  }
  return '.png';
};

/**
 * 清洗展示用图片文件名，剔除路径分隔符并限制长度
 */
const sanitizeDisplayFileName = (raw: unknown, fallbackExt: string): string => {
  if (typeof raw !== 'string') {
    return `image${fallbackExt}`;
  }
  const base = basename(raw.trim())
    .replace(/[<>:"/\\|?*\0]/g, '')
    .trim();
  return base ? base.slice(0, 180) : `image${fallbackExt}`;
};

/**
 * 校验用户显式确认的本地图片绝对路径
 */
const validateLocalImageSourcePath = (rawPath: string): string => {
  const trimmed = rawPath
    .trim()
    .replace(/^["'“”‘’]+|["'“”‘’]+$/g, '')
    .trim();
  if (!trimmed || trimmed.includes('\0') || !isAbsolute(trimmed)) {
    throw new Error('请提供有效的本地图片绝对路径。');
  }
  const normalized = normalize(trimmed);
  const ext = extname(normalized).toLowerCase();
  if (!ALLOWED_PROJECT_IMAGE_EXTENSIONS.has(ext)) {
    throw new Error('暂不支持该图片格式，请选择 PNG、JPG 或 WebP 图片。');
  }
  return normalized;
};

const ALLOWED_ATTRIBUTION_SOURCES = new Set<MusicAssetAttribution['source']>([
  'openverse',
  'wikimedia',
  'itunes',
  'local',
]);

/**
 * 校验并规整可选图片资产来源与许可署名元数据，确保落盘与重开项目安全无注入
 */
export const sanitizeAssetAttribution = (raw: unknown): MusicAssetAttribution | undefined => {
  if (!raw || typeof raw !== 'object') {
    return undefined;
  }
  const obj = raw as Record<string, unknown>;
  const source =
    typeof obj.source === 'string' && ALLOWED_ATTRIBUTION_SOURCES.has(obj.source as MusicAssetAttribution['source'])
      ? (obj.source as MusicAssetAttribution['source'])
      : null;
  if (!source) {
    return undefined;
  }

  const pickText = (value: unknown, maxLen: number): string | undefined => {
    if (typeof value !== 'string') {
      return undefined;
    }
    const trimmed = value.trim().slice(0, maxLen);
    return trimmed || undefined;
  };

  let sourcePageUrl: string | undefined;
  if (typeof obj.sourcePageUrl === 'string' && obj.sourcePageUrl.trim()) {
    try {
      const parsed = new URL(obj.sourcePageUrl.trim());
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        sourcePageUrl = parsed.toString().slice(0, 512);
      }
    } catch {
      sourcePageUrl = undefined;
    }
  }

  const title = pickText(obj.title, 120);
  const creator = pickText(obj.creator, 100);
  const license = pickText(obj.license, 48);

  return {
    source,
    ...(title ? { title } : {}),
    ...(creator ? { creator } : {}),
    ...(license ? { license } : {}),
    ...(sourcePageUrl ? { sourcePageUrl } : {}),
  };
};

/**
 * 读取指定归属目录的图片资产清单文件，缺失或损坏时安全回退空数组
 */
const readOwnerManifest = async (ownerDir: string): Promise<StoredAssetManifestEntry[]> => {
  const manifestPath = join(ownerDir, MANIFEST_FILE_NAME);
  try {
    const text = await readFile(manifestPath, 'utf8');
    const parsed = JSON.parse(text) as unknown;
    if (!Array.isArray(parsed)) {
      return [];
    }
    const entries: StoredAssetManifestEntry[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== 'object') {
        continue;
      }
      const obj = item as Record<string, unknown>;
      if (
        typeof obj.assetId !== 'string' ||
        !SAFE_ID_PATTERN.test(obj.assetId) ||
        typeof obj.diskFileName !== 'string' ||
        !obj.diskFileName.trim()
      ) {
        continue;
      }
      const mimeType: SupportedImageMime =
        obj.mimeType === 'image/jpeg' || obj.mimeType === 'image/webp' ? obj.mimeType : 'image/png';
      const attribution = sanitizeAssetAttribution(obj.attribution);
      entries.push({
        assetId: obj.assetId,
        fileName: sanitizeDisplayFileName(obj.fileName, mimeToExtension(mimeType)),
        mimeType,
        width: typeof obj.width === 'number' && Number.isFinite(obj.width) ? Math.max(1, Math.round(obj.width)) : 0,
        height: typeof obj.height === 'number' && Number.isFinite(obj.height) ? Math.max(1, Math.round(obj.height)) : 0,
        byteLength:
          typeof obj.byteLength === 'number' && Number.isFinite(obj.byteLength)
            ? Math.max(0, Math.round(obj.byteLength))
            : 0,
        ...(attribution ? { attribution } : {}),
        diskFileName: basename(obj.diskFileName),
        importedAt: typeof obj.importedAt === 'number' && Number.isFinite(obj.importedAt) ? obj.importedAt : 0,
      });
    }
    return entries;
  } catch {
    return [];
  }
};

/**
 * 通过同目录临时文件 + rename 原子替换资产清单（Windows 短时文件锁自动轻重试）
 */
const writeOwnerManifestAtomic = async (ownerDir: string, entries: StoredAssetManifestEntry[]): Promise<void> => {
  const manifestPath = join(ownerDir, MANIFEST_FILE_NAME);
  const tempPath = join(ownerDir, `.manifest-${randomUUID().replace(/-/g, '').slice(0, 12)}.tmp`);

  try {
    await writeFile(tempPath, JSON.stringify(entries, null, 2), 'utf8');

    let lastError: unknown = null;
    for (let attempt = 0; attempt < 6; attempt += 1) {
      try {
        await rename(tempPath, manifestPath);
        return;
      } catch (error) {
        lastError = error;
        const code = (error as NodeJS.ErrnoException | null)?.code;
        if (code === 'EPERM' || code === 'EBUSY' || code === 'EACCES') {
          await new Promise((resolve) => setTimeout(resolve, 40 * (attempt + 1)));
          continue;
        }
        break;
      }
    }
    throw lastError instanceof Error ? lastError : new Error('原子写入图片资产清单失败。');
  } catch (error) {
    await rm(tempPath, { force: true }).catch(() => undefined);
    throw error;
  }
};

/**
 * 创建项目与模板受控本地图片资产存储管理器（纯 Node 实现，支持隔离单元测试）
 *
 * 并发与一致性保障：
 * 1. 按归属方（项目或模板 ID）维度的异步串行锁保护清单读-合-写与删除，并发多图导入零条目丢失；
 * 2. 清单写入采用同目录临时文件原子替换；任一落盘或清单更新失败时自动回滚清理新写入文件，已有资产不受影响；
 * 3. 支持跨归属方受控资产复制，确保模板与衍生项目各自拥有独立可持久读取的图片副本。
 */
export const createProjectImageAssetStore = (deps: ProjectImageAssetStoreDeps) => {
  const writeManifestImpl = deps.writeManifest ?? writeOwnerManifestAtomic;
  const ownerLocks = new Map<string, Promise<void>>();

  /**
   * 按归属方 ID 串行化清单与目录变更操作，彻底消除并发读写覆盖竞态
   */
  const withOwnerLock = async <T>(ownerId: string, task: () => Promise<T>): Promise<T> => {
    const previous = ownerLocks.get(ownerId) ?? Promise.resolve();
    let releaseCurrent!: () => void;
    const current = new Promise<void>((resolve) => {
      releaseCurrent = resolve;
    });
    const tail = previous.catch(() => undefined).then(() => current);
    ownerLocks.set(ownerId, tail);

    await previous.catch(() => undefined);
    try {
      return await task();
    } finally {
      releaseCurrent();
      if (ownerLocks.get(ownerId) === tail) {
        ownerLocks.delete(ownerId);
      }
    }
  };

  const resolveOwnerDir = (ownerId: string): string => {
    const rootDir = deps.getAssetsRootDir();
    return assertInsideDirectory(join(rootDir, ownerId), rootDir);
  };

  /**
   * 在归属锁内将规范化后的图片字节写入磁盘并原子追加清单条目；清单写入失败时清理孤立图片文件
   */
  const persistNormalizedAssetLocked = async (
    ownerId: string,
    payload: {
      bytes: Uint8Array;
      mimeType: SupportedImageMime;
      width: number;
      height: number;
      fileName: string;
      attribution?: MusicAssetAttribution;
    }
  ): Promise<MusicProjectImageAssetSummary> => {
    const ownerDir = resolveOwnerDir(ownerId);
    await mkdir(ownerDir, { recursive: true });

    const assetId = `img-${randomUUID().replace(/-/g, '').slice(0, 16)}`;
    const ext = mimeToExtension(payload.mimeType);
    const diskFileName = `${assetId}${ext}`;
    const diskPath = assertInsideDirectory(join(ownerDir, diskFileName), ownerDir);

    await writeFile(diskPath, payload.bytes);

    const safeAttribution = sanitizeAssetAttribution(payload.attribution);
    const entry: StoredAssetManifestEntry = {
      assetId,
      fileName: sanitizeDisplayFileName(payload.fileName, ext),
      mimeType: payload.mimeType,
      width: Math.round(payload.width),
      height: Math.round(payload.height),
      byteLength: payload.bytes.byteLength,
      ...(safeAttribution ? { attribution: safeAttribution } : {}),
      diskFileName,
      importedAt: Date.now(),
    };

    try {
      const existing = await readOwnerManifest(ownerDir);
      const nextManifest = [...existing.filter((item) => item.assetId !== assetId), entry];
      await writeManifestImpl(ownerDir, nextManifest);
    } catch (error) {
      await rm(diskPath, { force: true }).catch(() => undefined);
      throw new Error('保存图片资产清单失败，已回滚本次导入且保留原有素材。', { cause: error });
    }

    return {
      assetId: entry.assetId,
      fileName: entry.fileName,
      mimeType: entry.mimeType,
      width: entry.width,
      height: entry.height,
      byteLength: entry.byteLength,
      ...(entry.attribution ? { attribution: { ...entry.attribution } } : {}),
    };
  };

  /**
   * 校验并导入一张本地图片到指定项目的受控资产目录
   */
  const importImageAsset = async (rawInput: unknown): Promise<MusicProjectImageAssetSummary> => {
    if (!rawInput || typeof rawInput !== 'object') {
      throw new Error('图片导入参数格式无效。');
    }

    const input = rawInput as Partial<ImportMusicImageAssetInput>;
    const projectId = assertSafeIdentifier(input.projectId, '项目 ID');

    let rawBytes: Uint8Array;
    let displayFileName: string;

    if (typeof input.sourcePath === 'string' && input.sourcePath.trim()) {
      const safePath = validateLocalImageSourcePath(input.sourcePath);
      displayFileName = sanitizeDisplayFileName(input.fileName || basename(safePath), extname(safePath) || '.png');

      let fileInfo;
      try {
        fileInfo = await stat(safePath);
      } catch (error) {
        const code = (error as NodeJS.ErrnoException | null)?.code;
        if (code === 'ENOENT') {
          throw new Error('指定的图片文件不存在，请检查路径或重新选择图片。', { cause: error });
        }
        if (code === 'EACCES' || code === 'EPERM') {
          throw new Error('无权读取指定图片文件，请检查文件权限或重新选择图片。', { cause: error });
        }
        throw new Error('无法访问指定的图片文件，请重新选择图片。', { cause: error });
      }

      if (!fileInfo.isFile()) {
        throw new Error('指定路径不是有效的图片文件，请重新选择图片。');
      }
      if (fileInfo.size <= 0) {
        throw new Error('指定的图片文件为空，请更换为有效的图片文件。');
      }
      if (fileInfo.size > MAX_IMPORT_IMAGE_BYTES) {
        throw new Error('图片体积超过 50 MB 上限，请压缩后再导入。');
      }

      try {
        const buf = await readFile(safePath);
        rawBytes = new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
      } catch (error) {
        const code = (error as NodeJS.ErrnoException | null)?.code;
        if (code === 'EACCES' || code === 'EPERM') {
          throw new Error('无权读取指定图片文件，请检查文件权限或重新选择图片。', { cause: error });
        }
        throw new Error('读取图片文件失败，请重新选择图片。', { cause: error });
      }
    } else if (input.bytes instanceof Uint8Array && input.bytes.byteLength > 0) {
      if (input.bytes.byteLength > MAX_IMPORT_IMAGE_BYTES) {
        throw new Error('图片体积超过 50 MB 上限，请压缩后再导入。');
      }
      rawBytes = input.bytes;
      displayFileName = sanitizeDisplayFileName(input.fileName, '.png');
    } else {
      throw new Error('缺少可导入的图片文件，请通过选文件或拖入重新添加。');
    }

    const detectedMime = detectImageMime(rawBytes);
    if (!detectedMime) {
      throw new Error('文件内容不是有效的 PNG、JPG 或 WebP 位图，已拒绝导入。');
    }

    const normalized = await deps.decodeAndNormalizeImage(rawBytes, detectedMime);
    if (!normalized.bytes || normalized.bytes.byteLength === 0 || normalized.width <= 0 || normalized.height <= 0) {
      throw new Error('图片解码失败，文件可能已损坏，请更换其他图片。');
    }

    const attribution = sanitizeAssetAttribution(input.attribution);
    return withOwnerLock(projectId, () =>
      persistNormalizedAssetLocked(projectId, {
        bytes: normalized.bytes,
        mimeType: normalized.mimeType,
        width: normalized.width,
        height: normalized.height,
        fileName: displayFileName,
        ...(attribution ? { attribution } : {}),
      })
    );
  };

  /**
   * 按受控归属 ID 与资产 ID 读取已落盘图片二进制数据
   */
  const readImageAsset = async (rawInput: unknown): Promise<LocalImageBinaryPayload> => {
    if (!rawInput || typeof rawInput !== 'object') {
      throw new Error('读取图片资产参数无效。');
    }

    const input = rawInput as Partial<ReadMusicImageAssetInput>;
    const ownerId = assertSafeIdentifier(input.projectId, '项目 ID');
    const assetId = assertSafeIdentifier(input.assetId, '图片资产 ID');
    const ownerDir = resolveOwnerDir(ownerId);
    const manifest = await readOwnerManifest(ownerDir);
    const entry = manifest.find((item) => item.assetId === assetId);
    if (!entry) {
      throw new Error('该项目下未找到对应的背景图片素材，可能已被清理。');
    }

    const diskPath = assertInsideDirectory(join(ownerDir, entry.diskFileName), ownerDir);
    let buf: Buffer;
    try {
      buf = await readFile(diskPath);
    } catch (error) {
      throw new Error('背景图片素材文件已丢失或无法读取，请重新导入图片。', { cause: error });
    }

    return {
      assetId: entry.assetId,
      fileName: entry.fileName,
      mimeType: entry.mimeType,
      width: entry.width,
      height: entry.height,
      byteLength: buf.byteLength,
      ...(entry.attribution ? { attribution: { ...entry.attribution } } : {}),
      data: new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength),
    };
  };

  /**
   * 将指定归属方下的单个受控图片资产独立复制到另一个归属方（如项目 → 模板，或模板 → 新项目），返回新资产摘要
   */
  const copyImageAsset = async (rawInput: CopyImageAssetInput): Promise<MusicProjectImageAssetSummary> => {
    const fromOwnerId = assertSafeIdentifier(rawInput.fromOwnerId, '来源资产归属 ID');
    const assetId = assertSafeIdentifier(rawInput.assetId, '图片资产 ID');
    const toOwnerId = assertSafeIdentifier(rawInput.toOwnerId, '目标资产归属 ID');

    const source = await readImageAsset({ projectId: fromOwnerId, assetId });
    return withOwnerLock(toOwnerId, () =>
      persistNormalizedAssetLocked(toOwnerId, {
        bytes: source.data,
        mimeType: source.mimeType,
        width: source.width,
        height: source.height,
        fileName: source.fileName,
        ...(source.attribution ? { attribution: { ...source.attribution } } : {}),
      })
    );
  };

  /**
   * 列出指定归属方当前磁盘可用图片资产清单
   */
  const listImageAssets = async (rawOwnerId: unknown): Promise<MusicProjectImageAssetSummary[]> => {
    const ownerId = assertSafeIdentifier(rawOwnerId, '项目 ID');
    const ownerDir = resolveOwnerDir(ownerId);
    const manifest = await readOwnerManifest(ownerDir);
    if (manifest.length === 0) {
      return [];
    }

    const valid: MusicProjectImageAssetSummary[] = [];
    for (const entry of manifest) {
      try {
        const diskPath = assertInsideDirectory(join(ownerDir, entry.diskFileName), ownerDir);
        const info = await stat(diskPath);
        if (info.isFile() && info.size > 0) {
          valid.push({
            assetId: entry.assetId,
            fileName: entry.fileName,
            mimeType: entry.mimeType,
            width: entry.width,
            height: entry.height,
            byteLength: info.size,
            ...(entry.attribution ? { attribution: { ...entry.attribution } } : {}),
          });
        }
      } catch {
        // 忽略磁盘上已缺失的陈旧条目。
      }
    }
    return valid;
  };

  /**
   * 清理指定归属方的受控图片资产目录（删除项目或模板时调用）
   */
  const cleanupProjectAssets = async (rawOwnerId: unknown): Promise<void> => {
    if (typeof rawOwnerId !== 'string' || !SAFE_ID_PATTERN.test(rawOwnerId.trim())) {
      return;
    }
    const ownerId = rawOwnerId.trim();
    await withOwnerLock(ownerId, async () => {
      const ownerDir = resolveOwnerDir(ownerId);
      await rm(ownerDir, { recursive: true, force: true }).catch(() => undefined);
    });
  };

  return {
    importImageAsset,
    readImageAsset,
    copyImageAsset,
    listImageAssets,
    cleanupProjectAssets,
  };
};
