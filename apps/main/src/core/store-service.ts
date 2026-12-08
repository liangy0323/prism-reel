import Store from 'electron-store';

import type { PersistentStore } from '@/types';

/**
 * electron-store 单例，非敏感用户偏好保存在应用 userData 下的 config.json。
 * BYOK API Key 使用 safeStorage 加密存储。
 */
const store = new Store() as unknown as PersistentStore;

/**
 * 为存储 IPC 提供同步读取与持久化操作，底层文件异常由 IPC 调用方接收。
 */
export const storeService = {
  /**
   * 按键读取已保存的值，键缺失时返回 undefined。
   */
  get: <T = unknown>(key: string): T | undefined => {
    return store.get<T>(key);
  },

  /**
   * 按键写入值并保存到本地 JSON。
   */
  set: <T = unknown>(key: string, value: T): void => {
    store.set(key, value);
  },

  /**
   * 从本地存储中删除指定键并保存结果。
   */
  delete: (key: string): void => {
    store.delete(key);
  },

  /**
   * 判断指定键是否存在，不读取其值。
   */
  has: (key: string): boolean => {
    return store.has(key);
  },

  /**
   * 清空此服务管理的所有本地偏好。
   */
  clear: (): void => {
    store.clear();
  },
};
