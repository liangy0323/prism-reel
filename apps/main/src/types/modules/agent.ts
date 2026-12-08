import type { AgentClientMessage, AgentServerMessage } from '@prism-reel/shared';

/**
 * Electron 启动 UtilityProcess 时注入的进程对象，普通 Node 进程不提供父端口。
 */
export interface AgentWorkerProcess {
  /**
   * 接收主进程初始化消息的端口，仅在 UtilityProcess 环境中存在。
   */
  parentPort?: AgentParentPort;
}

/**
 * 导演工作进程使用的父端口接口，仅描述接收初始化消息所需的方法。
 */
export interface AgentParentPort {
  /**
   * 监听主进程消息，接收主进程移交的渲染端直连端口。
   */
  on(event: 'message', listener: (message: AgentParentMessageEvent) => void): void;
}

/**
 * 父端口收到的初始化事件，导演从传输列表中获取直连端口。
 */
export interface AgentParentMessageEvent {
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
   * 订阅渲染端请求，处理心跳或导演指令。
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
