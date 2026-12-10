import type { MusicCoverPlacementAdvice, MusicDirectorScenePatch, MusicVisualStoryboard } from '@prism-reel/shared';

/**
 * AI 视觉导演单次流式请求的回调集合
 */
export interface AgentMusicRequestHandlers {
  /**
   * 阶段进度提示（如连接模型、编写着色器、自愈修复中）
   */
  onStatus?: (message: string, modelName?: string) => void;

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
  onResult?: (payload: {
    replyText: string;
    patch: MusicDirectorScenePatch | null;
    modelName: string;
    suggestedImageQuery?: string;
  }) => void;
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
}

export interface ActiveRequestEntry {
  handlers: AgentMusicRequestHandlers;
  result: {
    replyText: string;
    patch: MusicDirectorScenePatch | null;
    modelName: string;
    suggestedImageQuery?: string;
  };
  resolve: (outcome: AgentMusicRequestOutcome) => void;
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
