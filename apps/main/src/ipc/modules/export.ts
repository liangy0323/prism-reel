import { IPC_CHANNELS } from '@prism-reel/shared';
import type { ExportPickSavePathOptions, ExportStartOptions } from '@prism-reel/shared';

import {
  cancelActiveExport,
  getExportCapabilities,
  pickExportSavePath,
  revealExportedFile,
  startExportSession,
} from '@/core/ffmpeg-export-service';

import { handleRendererRequest } from '../renderer';

/**
 * 注册本地 FFmpeg 零拷贝背压视频导出的全部 IPC 请求处理器
 */
export const registerExportHandlers = (): void => {
  handleRendererRequest(IPC_CHANNELS.EXPORT_CAPABILITIES, () => {
    return getExportCapabilities();
  });

  handleRendererRequest(IPC_CHANNELS.EXPORT_PICK_SAVE_PATH, (win, options?: ExportPickSavePathOptions) => {
    return pickExportSavePath(win, options);
  });

  handleRendererRequest(IPC_CHANNELS.EXPORT_START, (win, options: ExportStartOptions) => {
    return startExportSession(win, options);
  });

  handleRendererRequest(IPC_CHANNELS.EXPORT_CANCEL, () => {
    return cancelActiveExport();
  });

  handleRendererRequest(IPC_CHANNELS.EXPORT_REVEAL_FILE, (_win, filePath: string) => {
    return revealExportedFile(filePath);
  });
};
