/**
 * 将可能包含 Vue 响应式 Proxy 的对象转换为纯 JS 数据，避免 Electron IPC 结构化克隆抛出 DataCloneError。
 *
 * 仅用于 JSON 兼容的控制面 IPC 载荷；二进制帧传输仍直接走 MessagePort Transferable ArrayBuffer。
 *
 * @param payload 待通过 Preload 发送给主进程的业务载荷
 */
export const toIpcPayload = <T>(payload: T): T => {
  if (payload === null || payload === undefined || typeof payload !== 'object') {
    return payload;
  }

  return JSON.parse(JSON.stringify(payload)) as T;
};
