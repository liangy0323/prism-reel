import type { AgentClientMessage, AgentServerMessage } from '@prism-reel/shared';

import type { ResolvedModelCredentials } from './database';

/**
 * 主进程发往 AI 导演 UtilityProcess 的父端口控制消息
 */
export type AgentMainToWorkerMessage =
  | {
      type: 'init-port';
    }
  | {
      type: 'credentials-resolved';
      lookupId: string;
      credentials: ResolvedModelCredentials | null;
    };

/**
 * AI 导演 UtilityProcess 发回主进程的父端口内部请求消息（仅内存传递，严禁回传渲染端）
 */
export interface AgentWorkerToMainMessage {
  type: 'resolve-credentials';
  lookupId: string;
  modelId: string | null;
}

/**
 * Electron 启动 UtilityProcess 时注入的进程对象，普通 Node 进程不提供父端口。
 */
export interface AgentWorkerProcess {
  /**
   * 接收与回复主进程内部消息的父端口，仅在 UtilityProcess 环境中存在。
   */
  parentPort?: AgentParentPort;
}

/**
 * 导演工作进程使用的父端口接口，用于接收直连端口及按需向主进程索取解密凭据。
 */
export interface AgentParentPort {
  /**
   * 监听主进程消息，接收直连端口与凭据解析结果。
   */
  on(event: 'message', listener: (message: AgentParentMessageEvent) => void): void;

  /**
   * 向主进程发送内部请求消息（如按模型 ID 索取解密凭据）。
   */
  postMessage(message: AgentWorkerToMainMessage): void;
}

/**
 * 父端口收到的消息事件。
 */
export interface AgentParentMessageEvent {
  /**
   * 主进程发送的结构化消息载荷。
   */
  data?: AgentMainToWorkerMessage;

  /**
   * 主进程移交的端口列表，首个端口用于与渲染进程直连。
   */
  ports?: AgentMessagePort[];
}

/**
 * 导演工作进程与渲染进程直连的端口接口，方向与消息内容由共享契约约束。
 */
export interface AgentMessagePort {
  /**
   * 启动端口的消息队列，使已排队的渲染端请求可被接收。
   */
  start(): void;

  /**
   * 将导演响应发送至渲染端，包括流式文本、场景补丁和结束状态。
   */
  postMessage(message: AgentServerMessage): void;

  /**
   * 订阅渲染端请求，处理心跳、流式导演指令与中止请求。
   */
  on(event: 'message', listener: (message: AgentMessageEvent) => void): void;

  /**
   * 关闭当前直连端口并释放监听句柄，在渲染端重新建立连接时调用。
   */
  close?(): void;
}

/**
 * 直连端口收到的消息事件，导演请求的结构由共享契约定义。
 */
export interface AgentMessageEvent {
  /**
   * 渲染端通过 MessagePort 传给导演的请求。
   */
  data: AgentClientMessage;
}
