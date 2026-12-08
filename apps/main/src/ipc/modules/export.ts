import { IPC_CHANNELS } from '@prism-reel/shared';

import { handleRendererRequest } from '../renderer';

/**
 * 保留视频导出的 IPC 入口。当前开始请求会返回不可用，取消请求直接完成。
 */
export const registerExportHandlers = (): void => {
  handleRendererRequest(IPC_CHANNELS.EXPORT_START, () => {
    return { ok: false, reason: 'FFmpeg exporter will be wired in Step 0.4' };
  });

  handleRendererRequest(IPC_CHANNELS.EXPORT_CANCEL, () => {
    // 当前没有正在运行的导出任务，取消请求无需清理文件或子进程。
  });
};
