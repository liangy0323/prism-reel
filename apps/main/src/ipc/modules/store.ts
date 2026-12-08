import { ipcMain } from 'electron';
import { IPC_CHANNELS } from '@prism-reel/shared';

import { storeService } from '@/core/store-service';

/**
 * 注册本地偏好的查询、写入与删除操作，持久化交由主进程的存储服务处理。
 */
export const registerStoreHandlers = (): void => {
  ipcMain.handle(IPC_CHANNELS.STORE_GET, (_event, key: string) => {
    return storeService.get(key);
  });

  ipcMain.handle(IPC_CHANNELS.STORE_SET, (_event, key: string, value: unknown) => {
    storeService.set(key, value);
  });

  ipcMain.handle(IPC_CHANNELS.STORE_DELETE, (_event, key: string) => {
    storeService.delete(key);
  });

  ipcMain.handle(IPC_CHANNELS.STORE_HAS, (_event, key: string) => {
    return storeService.has(key);
  });

  ipcMain.handle(IPC_CHANNELS.STORE_CLEAR, () => {
    storeService.clear();
  });
};
