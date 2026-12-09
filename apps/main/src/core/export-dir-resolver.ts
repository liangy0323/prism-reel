import { mkdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { isAbsolute, join, normalize } from 'node:path';

/**
 * 跨平台默认视频导出子目录名
 */
export const EXPORT_DOWNLOAD_FOLDER_NAME = 'prism-reel-download';

/**
 * 平台默认导出目录解析器的可注入依赖（零 Electron 依赖，支持跨平台纯 Node 单元测试）
 */
export interface ResolvePlatformExportDirInput {
  /**
   * 目标运行平台（如 win32 / darwin / linux）
   */
  platform: NodeJS.Platform;

  /**
   * 校验指定磁盘根目录是否存在的探针（Windows 下检测 D:\）
   */
  pathExists: (targetPath: string) => boolean;

  /**
   * 确保目录已创建且具备真实写权限的探针（排除只读光驱或无权限盘符）
   */
  ensureWritable: (dirPath: string) => boolean;

  /**
   * 系统标准「下载」目录
   */
  downloadsDir: string;

  /**
   * 系统标准「视频 / 影片」目录
   */
  videosDir: string;

  /**
   * 系统标准「桌面」目录
   */
  desktopDir: string;
}

/**
 * 尝试创建目标目录并写入一枚极小探针文件验证真实可写性（规避 Windows 光驱、只读卷或受限 ACL 假阳性）
 *
 * @param dirPath 目标目录绝对路径
 */
export const ensureDirectoryWritable = (dirPath: string): boolean => {
  const trimmed = dirPath.trim();
  if (!trimmed || !isAbsolute(trimmed)) {
    return false;
  }

  try {
    mkdirSync(trimmed, { recursive: true });
    const probePath = join(trimmed, `.prism-reel-write-probe-${process.pid}-${Date.now()}`);
    writeFileSync(probePath, '');
    unlinkSync(probePath);
    return true;
  } catch {
    return false;
  }
};

/**
 * 纯函数解析当前操作系统的推荐默认视频导出目录：
 * - Windows：优先检查 `D:\` 存在且可读写 → `D:\prism-reel-download`，否则平滑降级到 `Videos/prism-reel-download` 等目录
 * - macOS：优先 `~/Downloads/prism-reel-download`（符合 Mac 习惯且免额外相册/影片权限弹窗），兜底 `Movies` / `Desktop`
 * - Linux 及其他平台：优先 `Downloads/prism-reel-download`
 *
 * @param input 平台标识与路径探针依赖
 */
export const resolvePlatformDefaultExportDir = (input: ResolvePlatformExportDirInput): string => {
  const candidates: string[] = [];

  if (input.platform === 'win32') {
    const winDDriveRoot = 'D:\\';
    if (input.pathExists(winDDriveRoot)) {
      candidates.push(`${winDDriveRoot}${EXPORT_DOWNLOAD_FOLDER_NAME}`);
    }
    if (input.videosDir) {
      candidates.push(join(input.videosDir, EXPORT_DOWNLOAD_FOLDER_NAME));
    }
    if (input.downloadsDir) {
      candidates.push(join(input.downloadsDir, EXPORT_DOWNLOAD_FOLDER_NAME));
    }
    if (input.desktopDir) {
      candidates.push(join(input.desktopDir, EXPORT_DOWNLOAD_FOLDER_NAME));
    }
  } else {
    // macOS (darwin) 与 Linux 均优先使用系统 Downloads 下的独立子目录，兼顾直观查找与系统权限友好度
    if (input.downloadsDir) {
      candidates.push(join(input.downloadsDir, EXPORT_DOWNLOAD_FOLDER_NAME));
    }
    if (input.videosDir) {
      candidates.push(join(input.videosDir, EXPORT_DOWNLOAD_FOLDER_NAME));
    }
    if (input.desktopDir) {
      candidates.push(join(input.desktopDir, EXPORT_DOWNLOAD_FOLDER_NAME));
    }
  }

  for (const candidate of candidates) {
    const normalized = input.platform === 'win32' ? candidate.replace(/\//g, '\\') : normalize(candidate);
    if (input.ensureWritable(normalized)) {
      return normalized;
    }
  }

  return normalize(candidates[0] ?? join(tmpdir(), EXPORT_DOWNLOAD_FOLDER_NAME));
};
