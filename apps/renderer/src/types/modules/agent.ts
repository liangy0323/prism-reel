import type {
  DirectorActionDiagnostic,
  DirectorToolCall,
  DirectorProgressStage,
  MusicCoverPlacementAdvice,
  MusicDirectorScenePatch,
  MusicVisualStoryboard,
} from '@prism-reel/shared';

/**
 * AI 视觉导演单次流式请求的回调集合
 */
export interface AgentMusicRequestHandlers {
  /**
   * 从等待端口到回合结束均响应取消，Worker 未回包时也可释放调用方。
   */
  signal?: AbortSignal;
  /**
   * 阶段进度提示（如连接模型、编写着色器、自愈修复中）
   */
  onStatus?: (message: string, modelName?: string, stage?: DirectorProgressStage) => void;

  /**
   * 思考链增量文本（DeepSeek Reasoner 等推理模型）
   */
  onReasoningDelta?: (chunk: string) => void;

  /**
   * 正文增量文本
   */
  onTextDelta?: (chunk: string) => void;

  /**
   * 解析完成的结构化回复与场景补丁
   */
  onResult?: (payload: Omit<AgentMusicRequestOutcome, 'aborted'>) => void;
}

/**
 * AI 视觉导演单次请求最终结果
 */
export interface AgentMusicRequestOutcome {
  /**
   * 是否被用户主动中止
   */
  aborted: boolean;

  /**
   * 清洗后的创意说明文案
   */
  replyText: string;

  /**
   * 模型为本回合建议的版本标题。
   */
  versionSummary?: string;

  /**
   * 解析出的结构化场景补丁；纯对话时为 null
   */
  patch: MusicDirectorScenePatch | null;

  /**
   * 实际执行生成的模型展示名
   */
  modelName: string;

  /**
   * 可选意境配图检索关键词（仅在用户请求搜图推荐时返回）
   */
  suggestedImageQuery?: string;
  /**
   * 按协议校验后的有序动作。
   */
  actions?: DirectorToolCall[];
  /**
   * 协议层拒绝执行的动作和原因。
   */
  rejectedActions?: DirectorActionDiagnostic[];
  /**
   * 只在当前请求与自动修正之间传递的被拒绝场景原文。
   */
  scene3dRepairSource?: string;
}

/**
 * 以请求编号关联 Worker 回包、临时输出和等待该回合的调用方。
 */
export interface ActiveRequestEntry {
  /**
   * 流式界面与取消信号。
   */
  handlers: AgentMusicRequestHandlers;
  /**
   * 最后一条结构化响应，接到结束事件后交付。
   */
  result: Omit<AgentMusicRequestOutcome, 'aborted'>;
  /**
   * 将终态返回工作台。
   */
  resolve: (outcome: AgentMusicRequestOutcome) => void;
  /**
   * 将 Worker 或端口错误交给工作台处理。
   */
  reject: (error: Error) => void;
}

export interface ActiveCoverAdviceEntry {
  advice: MusicCoverPlacementAdvice | null;
  resolve: (advice: MusicCoverPlacementAdvice | null) => void;
  timer: ReturnType<typeof setTimeout>;
}

export interface ActiveStoryboardPlanEntry {
  storyboard: MusicVisualStoryboard | null;
  resolve: (storyboard: MusicVisualStoryboard | null) => void;
  timer: ReturnType<typeof setTimeout>;
}
