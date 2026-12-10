import type { PORT_BRIDGE_TAG } from '../../constants/modules/ipc';
import type {
  DetectedAudioSection,
  MusicCoverPlacementAdvice,
  MusicDirectorScenePatch,
  MusicProjectImageAssetSummary,
  MusicVisualScene,
  MusicVisualStoryboard,
  StageCompositionMetrics,
} from './music-visual';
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
       * 单帧原始 RGBA 二进制像素数据（经 MessagePort 原生二进制通道投递，禁止 Base64/JSON 编码）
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
       * 全部原始帧已送入 FFmpeg，正在进行音视频封装与 faststart 索引写入
       */
      type: 'finalizing';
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
      /**
       * 输出 MP4 文件体积（字节）
       */
      fileSizeBytes: number;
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
 * 发往 AI 导演的精简历史消息上下文条目
 */
export interface AgentChatHistoryTurn {
  /**
   * 发言角色
   */
  role: 'user' | 'assistant';

  /**
   * 文本内容
   */
  content: string;
}

/**
 * 音乐视效 AI 导演请求的曲目氛围上下文（纯轻量化元数据，绝不包含音频二进制）
 */
export interface AgentMusicAudioContext {
  /**
   * 曲目主标题
   */
  trackTitle: string;

  /**
   * 歌手或创作者名
   */
  artist: string;

  /**
   * 音频时长（秒）
   */
  durationSec: number;

  /**
   * 估算曲目速度（BPM）
   */
  bpm: number;

  /**
   * 当前项目是否已真实导入本地音轨（未导入时导演不得虚构 8D 或音轨处理）
   */
  hasRealAudio?: boolean;

  /**
   * 是否开启 8D 环绕
   */
  enable8D: boolean;

  /**
   * 可选精选 3~4 句代表性歌词摘要，帮助 AI 理解歌曲意境
   */
  lyricSnippet?: string;
}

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
       * 通用场景编排指令（保留向后兼容）
       */
      type: 'direct';
      requestId: string;
      prompt: string;
      currentScene: SceneSpec;
    }
  | {
      /**
       * 向音乐视效 AI 导演下发自然语言场景与自定义 WebGL2 着色器指令
       */
      type: 'music-direct';
      requestId: string;
      /**
       * 用户选用的本地模型配置 ID；为空时由主进程自动解析默认模型
       */
      modelId: string | null;
      /**
       * 本轮用户输入指令
       */
      prompt: string;
      /**
       * 最近若干轮对话历史上下文
       */
      history: AgentChatHistoryTurn[];
      /**
       * 当前舞台完整场景快照
       */
      currentScene: MusicVisualScene;
      /**
       * 当前曲目与声场精简上下文
       */
      audioContext: AgentMusicAudioContext;
      /**
       * 当前项目已导入且磁盘可用的本地图片素材清单（供导演按 assetId 绑定或复用）
       */
      projectAssets?: MusicProjectImageAssetSummary[];
      /**
       * 本轮随用户消息新附加并刚导入完成的图片资产 ID 列表
       */
      attachedImageAssetIds?: string[];
    }
  | {
      /**
       * 自定义 GLSL 编译报错后的静默自动修复请求
       */
      type: 'music-repair';
      requestId: string;
      modelId: string | null;
      /**
       * 触发该着色器生成的用户原始指令
       */
      originalPrompt: string;
      /**
       * 上一次编译失败的完整 GLSL 300 es 片段着色器源码
       */
      failedShader: string;
      /**
       * WebGL2 编译器返回的具体错误日志
       */
      compileError: string;
      /**
       * 当前第几次自愈尝试（从 1 开始）
       */
      attempt: number;
      /**
       * 当前舞台完整场景快照
       */
      currentScene: MusicVisualScene;
    }
  | {
      /**
       * 请求 AI 导演结合当前 Canvas/WebGL2 实际渲染画面分布与曲目氛围决策封面最佳落位、形态与意境检索词
       */
      type: 'music-cover-advise';
      requestId: string;
      modelId: string | null;
      currentScene: MusicVisualScene;
      audioContext: AgentMusicAudioContext;
      hasLyrics: boolean;
      compositionMetrics?: StageCompositionMetrics;
    }
  | {
      /**
       * 请求 AI 导演结合离线切分的歌曲能量段落、歌词意境与 BPM 编排整曲多段视觉分镜剧本
       */
      type: 'music-storyboard-plan';
      requestId: string;
      modelId: string | null;
      currentScene: MusicVisualScene;
      audioContext: AgentMusicAudioContext;
      detectedSections: DetectedAudioSection[];
    }
  | {
      /**
       * 主动中止正在进行中的流式生成请求
       */
      type: 'cancel';
      requestId: string;
    };

/**
 * AI 导演进程经直连 MessagePort 推送给渲染进程的流式消息协议
 */
export type AgentServerMessage =
  | {
      type: 'pong';
      timestamp: number;
      agentVersion: string;
    }
  | {
      /**
       * 阶段进度状态提示（如连接模型、编译自检中）
       */
      type: 'status';
      requestId: string;
      message: string;
      modelName?: string;
    }
  | {
      /**
       * 思考链增量文本（适配 DeepSeek Reasoner 等推理模型）
       */
      type: 'reasoning-delta';
      requestId: string;
      chunk: string;
    }
  | {
      /**
       * 自然语言流式回复分片
       */
      type: 'text-delta';
      requestId: string;
      chunk: string;
    }
  | {
      /**
       * 通用导演产出的结构化场景更新补丁（保留向后兼容）
       */
      type: 'scene-patch';
      requestId: string;
      patch: ScenePatch;
    }
  | {
      /**
       * 音乐视效 AI 导演最终产出的结构化场景与自定义 GLSL 补丁
       */
      type: 'music-result';
      requestId: string;
      /**
       * 清洗后的纯中文创意说明文本（不含原始 JSON/GLSL 代码块）
       */
      replyText: string;
      /**
       * 解析并校验后的结构化场景补丁；纯问答时可为 null
       */
      patch: MusicDirectorScenePatch | null;
      /**
       * 当用户要求帮歌曲搜索配图时，导演提炼的免 Key 意境摄影检索词（独立于场景补丁，不直接建版本卡）
       */
      suggestedImageQuery?: string;
      /**
       * 实际执行的模型展示名
       */
      modelName: string;
    }
  | {
      /**
       * AI 导演产出的智能封面构图择位与意境检索词建议
       */
      type: 'music-cover-advice';
      requestId: string;
      advice: MusicCoverPlacementAdvice;
      modelName: string;
    }
  | {
      /**
       * AI 导演产出的整曲情绪分镜剧本
       */
      type: 'music-storyboard-result';
      requestId: string;
      storyboard: MusicVisualStoryboard;
      modelName: string;
    }
  | {
      /**
       * 当前请求流式输出结束
       */
      type: 'done';
      requestId: string;
      aborted?: boolean;
    }
  | {
      /**
       * 请求处理失败
       */
      type: 'error';
      requestId?: string;
      code?: 'NO_MODEL' | 'AUTH_ERROR' | 'NETWORK_ERROR' | 'ABORTED' | 'UNKNOWN';
      message: string;
    };
