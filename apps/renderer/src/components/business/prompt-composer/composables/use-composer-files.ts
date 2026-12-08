import { ref } from 'vue';
import type { MaybeRefOrGetter } from 'vue';
import { toValue } from 'vue';

import type { ComposerAttachment } from '@/types';

/**
 * 附件管理配置项
 */
interface UseComposerFilesOptions {
  /**
   * 是否允许拖拽添加文件
   */
  allowDrop: MaybeRefOrGetter<boolean>;

  /**
   * 允许的文件后缀或 MIME 前缀列表，为空时接受任意文件
   */
  accept: MaybeRefOrGetter<string[]>;

  /**
   * 允许附带的最大文件数量
   */
  maxFiles: MaybeRefOrGetter<number>;

  /**
   * 单个文件允许的最大体积（MB）
   */
  maxFileSizeMb: MaybeRefOrGetter<number>;
}

/**
 * 判断单个文件是否符合 accept 规则（支持 `.mp3` 后缀与 `audio/*` 通配 MIME）
 */
const matchesAcceptRule = (file: File, rules: string[]): boolean => {
  if (rules.length === 0) {
    return true;
  }

  const fileName = file.name.toLowerCase();
  const mimeType = file.type.toLowerCase();

  return rules.some((rawRule) => {
    const rule = rawRule.trim().toLowerCase();
    if (!rule) {
      return true;
    }
    if (rule.startsWith('.')) {
      return fileName.endsWith(rule);
    }
    if (rule.endsWith('/*')) {
      return mimeType.startsWith(rule.slice(0, -1));
    }
    return mimeType === rule;
  });
};

/**
 * 在 Electron 环境下安全读取拖拽文件对应的磁盘绝对路径
 */
const resolveLocalFilePath = (file: File): string | null => {
  try {
    const filePath = window.electronAPI?.file.getPathForFile(file);
    return filePath ? filePath : null;
  } catch {
    return null;
  }
};

/**
 * 将字节数格式化为紧凑的可读文件体积文本
 *
 * @param bytes 文件字节数
 */
export const formatFileSize = (bytes: number): string => {
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return '0 B';
  }
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
};

/**
 * 管理通用创作输入框的拖拽交互、附件校验与列表增删状态
 *
 * @param options 拖拽开关、允许格式与体积上限配置
 */
export const useComposerFiles = (options: UseComposerFilesOptions) => {
  const attachmentList = ref<ComposerAttachment[]>([]);
  const isDraggingOver = ref(false);
  const fileNotice = ref('');

  let dragDepth = 0;
  let attachmentSeq = 0;

  /**
   * 将一批 File 对象校验去重后并入当前附件列表
   */
  const addFiles = (files: FileList | File[]): ComposerAttachment[] => {
    const incoming = Array.from(files);
    if (incoming.length === 0) {
      return [];
    }

    const acceptRules = toValue(options.accept);
    const maxFiles = toValue(options.maxFiles);
    const maxFileSizeMb = toValue(options.maxFileSizeMb);
    const maxBytes = maxFileSizeMb * 1024 * 1024;

    const added: ComposerAttachment[] = [];
    const warnings: string[] = [];

    for (const file of incoming) {
      if (attachmentList.value.length + added.length >= maxFiles) {
        warnings.push(`最多附带 ${maxFiles} 个文件`);
        break;
      }

      if (!matchesAcceptRule(file, acceptRules)) {
        warnings.push(`不支持的文件格式：${file.name}`);
        continue;
      }

      if (maxBytes > 0 && file.size > maxBytes) {
        warnings.push(`${file.name} 超过 ${maxFileSizeMb} MB 上限`);
        continue;
      }

      const localPath = resolveLocalFilePath(file);
      const isDuplicate = [...attachmentList.value, ...added].some((item) =>
        localPath && item.localPath
          ? item.localPath === localPath
          : item.name === file.name && item.size === file.size && item.file.lastModified === file.lastModified
      );
      if (isDuplicate) {
        continue;
      }

      attachmentSeq += 1;
      added.push({
        id: `attachment-${Date.now()}-${attachmentSeq}`,
        name: file.name,
        size: file.size,
        mimeType: file.type,
        localPath,
        file,
      });
    }

    if (added.length > 0) {
      attachmentList.value = [...attachmentList.value, ...added];
    }

    fileNotice.value = warnings[0] ?? '';
    return added;
  };

  /**
   * 移除单条附件
   */
  const removeAttachment = (id: string): void => {
    attachmentList.value = attachmentList.value.filter((item) => item.id !== id);
    fileNotice.value = '';
  };

  /**
   * 清空全部附件与提示
   */
  const clearAttachments = (): void => {
    attachmentList.value = [];
    fileNotice.value = '';
  };

  /**
   * 清除文件校验提示
   */
  const clearFileNotice = (): void => {
    fileNotice.value = '';
  };

  /**
   * 判断拖拽载荷中是否包含文件类型
   */
  const hasDraggedFiles = (event: DragEvent): boolean => {
    return Boolean(event.dataTransfer?.types.includes('Files'));
  };

  /**
   * 拖入容器时维护嵌套计数，避免经过子元素时遮罩闪烁
   */
  const handleDragEnter = (event: DragEvent): void => {
    if (!toValue(options.allowDrop) || !hasDraggedFiles(event)) {
      return;
    }
    event.preventDefault();
    dragDepth += 1;
    isDraggingOver.value = true;
  };

  /**
   * 悬停期间显式声明复制释放效果
   */
  const handleDragOver = (event: DragEvent): void => {
    if (!toValue(options.allowDrop) || !hasDraggedFiles(event)) {
      return;
    }
    event.preventDefault();
    if (event.dataTransfer) {
      event.dataTransfer.dropEffect = 'copy';
    }
  };

  /**
   * 拖离容器时递减嵌套计数，归零后关闭拖拽态
   */
  const handleDragLeave = (event: DragEvent): void => {
    if (!toValue(options.allowDrop)) {
      return;
    }
    event.preventDefault();
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0) {
      isDraggingOver.value = false;
    }
  };

  /**
   * 释放文件时重置拖拽态并写入附件列表
   */
  const handleDrop = (event: DragEvent): ComposerAttachment[] => {
    if (!toValue(options.allowDrop)) {
      return [];
    }
    event.preventDefault();
    dragDepth = 0;
    isDraggingOver.value = false;

    const files = event.dataTransfer?.files;
    if (!files || files.length === 0) {
      return [];
    }

    return addFiles(files);
  };

  return {
    attachmentList,
    isDraggingOver,
    fileNotice,
    addFiles,
    removeAttachment,
    clearAttachments,
    clearFileNotice,
    handleDragEnter,
    handleDragOver,
    handleDragLeave,
    handleDrop,
  };
};
