import { ipcMain } from 'electron';
import { IPC_CHANNELS, type ExportStartOptions } from '@prism-reel/shared';

export const registerExportIpc = (): void => {
  ipcMain.handle(IPC_CHANNELS.EXPORT_START, (_event, _options: ExportStartOptions) => {
    // 骨架占位：Step 0.4 接入 ffmpeg-static + MessagePort 背压帧管道
    return { ok: false, reason: 'FFmpeg exporter will be wired in Step 0.4' };
  });

  ipcMain.handle(IPC_CHANNELS.EXPORT_CANCEL, () => {
    // 骨架占位
  });
};
