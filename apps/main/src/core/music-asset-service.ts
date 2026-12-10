import { join } from 'node:path';
import { app, nativeImage } from 'electron';

import {
  buildTemplateAssetOwnerId,
  createProjectImageAssetStore,
  MAX_NORMALIZED_IMAGE_EDGE,
} from './music-asset-store';
import type { NormalizedImageOutput } from './music-asset-store';

/**
 * 未超分辨上限时可直接无损原样保留的最大原始字节数（8 MiB）
 */
const DIRECT_KEEP_MAX_BYTES = 8 * 1024 * 1024;

/**
 * 缩放后 PNG 体积超过该阈值时转存高质量 JPEG，兼顾清晰度与磁盘/加载效率
 */
const NORMALIZED_PNG_FALLBACK_JPEG_BYTES = 10 * 1024 * 1024;

/**
 * 使用 Electron 内置 nativeImage 解码校验位图真实像素，并在超分辨率上限（2560px）时等比缩放
 */
const decodeAndNormalizeWithNativeImage = (
  rawBytes: Uint8Array,
  detectedMime: 'image/png' | 'image/jpeg' | 'image/webp'
): NormalizedImageOutput => {
  const image = nativeImage.createFromBuffer(Buffer.from(rawBytes.buffer, rawBytes.byteOffset, rawBytes.byteLength));
  if (image.isEmpty()) {
    throw new Error('图片解码失败，文件可能已损坏或不受支持，请更换有效的 PNG、JPG 或 WebP 图片。');
  }

  const size = image.getSize();
  if (size.width <= 0 || size.height <= 0) {
    throw new Error('无法识别图片有效尺寸，请更换有效的图片文件。');
  }

  const maxEdge = Math.max(size.width, size.height);
  if (maxEdge <= MAX_NORMALIZED_IMAGE_EDGE && rawBytes.byteLength <= DIRECT_KEEP_MAX_BYTES) {
    return {
      bytes: rawBytes,
      mimeType: detectedMime,
      width: size.width,
      height: size.height,
    };
  }

  const scale = maxEdge > MAX_NORMALIZED_IMAGE_EDGE ? MAX_NORMALIZED_IMAGE_EDGE / maxEdge : 1;
  const targetWidth = Math.max(1, Math.round(size.width * scale));
  const targetHeight = Math.max(1, Math.round(size.height * scale));
  const resized = scale < 1 ? image.resize({ width: targetWidth, height: targetHeight, quality: 'best' }) : image;
  const finalSize = resized.getSize();

  if (detectedMime === 'image/jpeg') {
    const jpegBuf = resized.toJPEG(92);
    return {
      bytes: new Uint8Array(jpegBuf.buffer, jpegBuf.byteOffset, jpegBuf.byteLength),
      mimeType: 'image/jpeg',
      width: finalSize.width,
      height: finalSize.height,
    };
  }

  const pngBuf = resized.toPNG();
  if (pngBuf.byteLength > NORMALIZED_PNG_FALLBACK_JPEG_BYTES) {
    const jpegBuf = resized.toJPEG(92);
    return {
      bytes: new Uint8Array(jpegBuf.buffer, jpegBuf.byteOffset, jpegBuf.byteLength),
      mimeType: 'image/jpeg',
      width: finalSize.width,
      height: finalSize.height,
    };
  }

  return {
    bytes: new Uint8Array(pngBuf.buffer, pngBuf.byteOffset, pngBuf.byteLength),
    mimeType: 'image/png',
    width: finalSize.width,
    height: finalSize.height,
  };
};

const assetStore = createProjectImageAssetStore({
  getAssetsRootDir: () => join(app.getPath('userData'), 'assets'),
  decodeAndNormalizeImage: decodeAndNormalizeWithNativeImage,
});

/**
 * 校验并将用户点选、拖入或显式确认的本地图片落盘为项目受控资产
 */
export const importProjectImageAsset = assetStore.importImageAsset;

/**
 * 按受控项目与资产 ID 读取项目图片资产二进制数据
 */
export const readProjectImageAsset = assetStore.readImageAsset;

/**
 * 跨项目/模板复制受控图片资产（保障模板与衍生项目拥有独立磁盘副本）
 */
export const copyProjectImageAsset = assetStore.copyImageAsset;

/**
 * 列出指定项目当前可用的图片资产摘要列表
 */
export const listProjectImageAssets = assetStore.listImageAssets;

/**
 * 清理指定项目或模板在本地资产目录中的全部图片文件
 */
export const cleanupProjectImageAssets = assetStore.cleanupProjectAssets;

export { buildTemplateAssetOwnerId };
