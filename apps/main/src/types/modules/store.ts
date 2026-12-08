/**
 * 主进程持久化服务使用的 electron-store 方法。显式声明调用面，避免依赖 pnpm 对基类 conf 的类型解析。
 */
export interface PersistentStore {
  /**
   * 读取指定键的值，键不存在时返回 undefined。
   */
  get<T>(key: string): T | undefined;

  /**
   * 写入指定键的值，由底层存储执行序列化与落盘。
   */
  set(key: string, value: unknown): void;

  /**
   * 从持久化存储中删除指定键。
   */
  delete(key: string): void;

  /**
   * 判断指定键是否已保存，不读取对应值。
   */
  has(key: string): boolean;

  /**
   * 删除当前存储中的全部持久化键。
   */
  clear(): void;
}
