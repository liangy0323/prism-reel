import type { PORT_BRIDGE_TAG } from '../../constants/modules/ipc';
import type { ScenePatch, SceneSpec } from './scene';

/**
 * Preload 通过 window.postMessage 向渲染主世界移交 MessagePort 时的载荷格式
 */
export interface PortBridgeWindowMessage {
  /**
   * 协议识别标记，用于过滤非本应用派发的 window message
   */
  tag: typeof PORT_BRIDGE_TAG;

  /**
   * 对应的 IPC 端口通道名（如 export:port 或 agent:port）
   */
  channel: string;
}

/**
 * 渲染进程经导出 MessagePort 发送给主进程的消息协议
 */
export type ExportRendererMessage =
  | {
      /**
       * 单帧原始像素数据（buffer 必须通过 Transferable 零拷贝移交）
       */
      type: 'frame';
      /**
       * 帧序号（从 0 递增）
       */
      seq: number;
      /**
       * RGBA 原始像素缓冲区
       */
      buffer: ArrayBuffer;
    }
  | {
      /**
       * 通知主进程全部帧已渲染并发送完毕
       */
      type: 'finish';
    }
  | {
      /**
       * 通知主进程主动中止当前导出任务
       */
      type: 'cancel';
    };

/**
 * 主进程经导出 MessagePort 回传给渲染进程的背压与进度消息协议
 */
export type ExportMainMessage =
  | {
      /**
       * FFmpeg 子进程就绪并下发初始背压信用窗口大小
       */
      type: 'ready';
      /**
       * 允许同时在途传输的最大帧数
       */
      initialCredits: number;
    }
  | {
      /**
       * 确认指定帧已写入编码管道，归还 1 个背压信用额度
       */
      type: 'ack';
      /**
       * 已确认写入的帧序号
       */
      seq: number;
      /**
       * 累计完成写入的帧总数
       */
      encodedFrames: number;
    }
  | {
      /**
       * 视频合成导出完成
       */
      type: 'done';
      /**
       * 成片输出路径
       */
      outputPath: string;
      /**
       * 总耗时（毫秒）
       */
      durationMs: number;
    }
  | {
      /**
       * 导出过程中发生不可恢复错误
       */
      type: 'error';
      /**
       * 可读错误描述
       */
      message: string;
    };

/**
 * 渲染进程经直连 MessagePort 发送给 AI 导演进程的消息协议
 */
export type AgentClientMessage =
  | {
      /**
       * 连通性探针请求
       */
      type: 'ping';
      /**
       * 客户端发送时间戳
       */
      timestamp: number;
    }
  | {
      /**
       * 向 AI 导演下发自然语言编排指令
       */
      type: 'direct';
      /**
       * 本次请求唯一 ID，用于关联流式分片与结果
       */
      requestId: string;
      /**
       * 用户输入的导演指令文本
       */
      prompt: string;
      /**
       * 当前舞台完整场景快照
       */
      currentScene: SceneSpec;
    };

/**
 * AI 导演进程经直连 MessagePort 推送给渲染进程的流式消息协议
 */
export type AgentServerMessage =
  | {
      /**
       * 连通性探针响应
       */
      type: 'pong';
      /**
       * 服务端响应时间戳
       */
      timestamp: number;
      /**
       * 导演模块版本号
       */
      agentVersion: string;
    }
  | {
      /**
       * 自然语言流式回复分片
       */
      type: 'text-delta';
      /**
       * 对应的请求 ID
       */
      requestId: string;
      /**
       * 增量文本片段
       */
      chunk: string;
    }
  | {
      /**
       * 导演产出的结构化场景更新补丁
       */
      type: 'scene-patch';
      /**
       * 对应的请求 ID
       */
      requestId: string;
      /**
       * 待合并到舞台的场景补丁
       */
      patch: ScenePatch;
    }
  | {
      /**
       * 当前请求流式输出结束
       */
      type: 'done';
      /**
       * 对应的请求 ID
       */
      requestId: string;
    }
  | {
      /**
       * 请求处理失败
       */
      type: 'error';
      /**
       * 可选的关联请求 ID
       */
      requestId?: string;
      /**
       * 可读错误描述
       */
      message: string;
    };
