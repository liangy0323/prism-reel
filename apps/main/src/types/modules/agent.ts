import type {
  AgentClientMessage,
  AgentServerMessage,
  DirectorModelOutput,
  MusicDirectorScenePatch,
} from '@prism-reel/shared';

import type { ResolvedModelCredentials } from './database';

/**
 * 主进程发往 AI 导演 UtilityProcess 的父端口控制消息
 */
export type AgentMainToWorkerMessage =
  | {
      /**
       * 随消息转移渲染端直连端口，供导演进程接收请求。
       */
      type: 'init-port';
    }
  | {
      /**
       * 返回导演进程此前向主进程请求的模型凭据。
       */
      type: 'credentials-resolved';
      /**
       * 原凭据查询编号，用来唤醒对应的等待请求。
       */
      lookupId: string;
      /**
       * 临时解密的模型凭据。未找到配置或无法解密时为空。
       */
      credentials: ResolvedModelCredentials | null;
    };

/**
 * AI 导演 UtilityProcess 发回主进程的父端口内部请求消息（仅内存传递，严禁回传渲染端）
 */
export interface AgentWorkerToMainMessage {
  /**
   * 请求主进程从本地配置解析模型凭据。
   */
  type: 'resolve-credentials';
  /**
   * 凭据查询编号，与主进程的应答配对。
   */
  lookupId: string;
  /**
   * 指定模型配置编号。为空时解析默认模型。
   */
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
/**
 * 导演工作进程向场景处理器提供的凭据与取消能力。
 */
export interface AgentStudioContext {
  /**
   * 通过私有父端口获取凭据。不存在或等待超时时返回空值。
   */
  requestModelCredentials: (modelId: string | null) => Promise<ResolvedModelCredentials | null>;
  /**
   * 为当前请求分配取消控制器，供通用消息分发取消请求。
   */
  startRequest: (requestId: string) => AbortController;
  /**
   * 请求结束时移除仍属于当前控制器的记录。
   */
  finishRequest: (requestId: string, controller: AbortController) => void;
}

/**
 * 原生 SSE 客户端发送给模型的一条上下文消息。
 */
export interface LlmChatMessage {
  /**
   * 系统约束、用户输入或历史助手回复。
   */
  role: 'system' | 'user' | 'assistant';
  /**
   * 发送给供应商的文本。
   */
  content: string;
}

/**
 * 音乐导演校验后的回合输出，场景草稿与搜图候选分别交给宿主执行。
 */
export interface ParsedDirectorOutput extends DirectorModelOutput {
  /**
   * 同轮场景动作合成的受控补丁。
   */
  patch: MusicDirectorScenePatch | null;
  /**
   * 等待宿主检查用户授权的搜图意境词。
   */
  suggestedImageQuery?: string;
}

/**
 * 流式预览和最终解析共用的围栏读取回调，避免协议正文进入聊天气泡。
 */
export interface DirectorFenceCallbacks {
  /**
   * 分发可以展示的 Markdown 文本，包括普通示例代码块。
   */
  prose: (text: string) => void;
  /**
   * 识别出完整的协议块名称后发送阶段进度。
   */
  start?: (name: string) => void;
  /**
   * 交付协议原文，截断的块仅用于报错。
   */
  block?: (name: string, body: string, closed: boolean) => void;
}
