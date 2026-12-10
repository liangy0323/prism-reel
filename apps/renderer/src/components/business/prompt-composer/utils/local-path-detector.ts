import type { DetectedLocalImagePath } from '@/types';

const IMAGE_EXT_PATTERN = /\.(png|jpe?g|webp)$/i;

/**
 * 从路径字符串末尾提取纯文件名（同时兼容 Windows 反斜杠与 POSIX 正斜杠）
 */
const extractFileName = (filePath: string): string => {
  const segments = filePath.split(/[\\/]/).filter(Boolean);
  return segments[segments.length - 1] ?? filePath;
};

/**
 * 探测用户在创作输入框中粘贴的本机图片绝对路径（支持引号包裹、空格与中文目录名）
 *
 * 仅用于渲染端展示显式「导入这张图」确认操作条，绝不静默读盘。
 *
 * @param text 输入框原始文本
 */
export const detectLocalImagePathsInText = (text: string): DetectedLocalImagePath[] => {
  if (!text.trim()) {
    return [];
  }

  const results: DetectedLocalImagePath[] = [];
  const seenPaths = new Set<string>();

  const pushCandidate = (rawMatch: string, innerPath: string): void => {
    const cleaned = innerPath.trim();
    if (!cleaned || !IMAGE_EXT_PATTERN.test(cleaned)) {
      return;
    }
    const key = cleaned.toLowerCase();
    if (seenPaths.has(key)) {
      return;
    }
    seenPaths.add(key);
    results.push({
      rawMatch,
      normalizedPath: cleaned,
      fileName: extractFileName(cleaned),
    });
  };

  // 1. 优先匹配双引号、单引号或中文引号包裹的绝对路径（允许内部包含空格与中文）
  const quotedPattern = /(["'“”‘’])((?:[a-zA-Z]:[\\/]|\/)[^"'“”‘’\r\n]+?\.(?:png|jpe?g|webp))\1/gi;
  let masked = text;
  for (const match of text.matchAll(quotedPattern)) {
    const rawMatch = match[0];
    const innerPath = match[2];
    if (rawMatch && innerPath) {
      pushCandidate(rawMatch, innerPath);
      masked = masked.replace(rawMatch, ' '.repeat(rawMatch.length));
    }
  }

  // 2. 匹配未加引号的 Windows 盘符绝对路径
  const bareWindowsPattern = /([a-zA-Z]:[\\/][^\s"'“”‘’<>|?*\r\n]+?\.(?:png|jpe?g|webp))/gi;
  for (const match of masked.matchAll(bareWindowsPattern)) {
    const rawMatch = match[1];
    if (rawMatch) {
      pushCandidate(rawMatch, rawMatch);
      masked = masked.replace(rawMatch, ' '.repeat(rawMatch.length));
    }
  }

  // 3. 匹配未加引号的常见 POSIX 绝对路径（如 macOS / Linux 用户目录）
  const barePosixPattern =
    /(?:^|[\s,，；;])(\/(?:Users|home|tmp|var|mnt|Volumes|opt|srv)\/[^\s"'“”‘’<>|?*\r\n]+?\.(?:png|jpe?g|webp))/gi;
  for (const match of masked.matchAll(barePosixPattern)) {
    const rawMatch = match[1];
    if (rawMatch) {
      pushCandidate(rawMatch, rawMatch);
    }
  }

  return results;
};

/**
 * 用户确认导入路径图片后，从输入框文本中干净剥离对应原始路径片段并规整空白换行
 *
 * @param text 输入框原始文本
 * @param rawMatch 匹配到的原始路径片段（含首尾引号）
 */
export const removeDetectedPathFromText = (text: string, rawMatch: string): string => {
  if (!text || !rawMatch) {
    return text;
  }
  const removed = text.replace(rawMatch, '');
  return removed
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .join('\n')
    .trim();
};

/**
 * 剥离自然语言文本中残留的本地绝对路径片段，用于项目标题推导与灵感关键词匹配前清洗
 *
 * @param text 原始输入文本
 */
export const stripLocalImagePathsFromPrompt = (text: string): string => {
  let cleaned = text;
  for (const item of detectLocalImagePathsInText(text)) {
    cleaned = removeDetectedPathFromText(cleaned, item.rawMatch);
  }
  return cleaned
    .replace(/["'“”‘’](?:[a-zA-Z]:[\\/]|\/)[^"'“”‘’\r\n]+["'“”‘’]/g, ' ')
    .replace(/(?:^|[\s,，；;])[a-zA-Z]:[\\/][^\s"'<>|?*\r\n]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
};
