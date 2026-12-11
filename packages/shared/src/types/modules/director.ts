/**
 * 宿主工具结果。running 等待外部结果，applied 已生效，skipped 跳过，rejected 表示校验拒绝，failed 表示执行失败。
 */
export type DirectorActionStatus = 'running' | 'applied' | 'skipped' | 'rejected' | 'failed';

/**
 * 回合中实际进入的素材导入、视觉分析、思考、正文、动作规划、着色器生成、校验、修复、提交、搜图与整曲分镜阶段。
 */
export type DirectorProgressStage =
  | 'ingesting-assets'
  | 'analyzing-vision'
  | 'thinking'
  | 'streaming-prose'
  | 'planning-actions'
  | 'authoring-shader'
  | 'authoring-3d'
  | 'validating'
  | 'reflecting'
  | 'committing'
  | 'searching-images'
  | 'planning-storyboard';

/**
 * 当前回合的临时阶段记录，供界面展示实际进展。
 */
export interface DirectorProgressStepItem {
  /**
   * 与宿主或 Worker 事件对应的阶段。
   */
  stage: DirectorProgressStage;
  /**
   * 提供给创作者的阶段名称。
   */
  label: string;
  /**
   * 活跃、已完成、警告或失败状态。
   */
  status: 'active' | 'done' | 'warning' | 'error';
  /**
   * 需要展开的诊断或进度说明。
   */
  detail?: string;
}

/**
 * 模型提出的单次工具请求，执行权限由宿主逐项核对。
 */
export interface DirectorToolCall {
  /**
   * 当前工坊支持的工具名称。
   */
  tool: string;
  /**
   * 由领域校验器解释的参数。
   */
  args: Record<string, unknown>;
  /**
   * 仅反思回合使用，对应宿主本轮拒绝清单中从 1 开始的序号。
   */
  repairIndex?: number;
}

/**
 * 宿主产生的动作执行记录，随导演消息持久化。
 */
export interface DirectorActionTraceItem {
  /**
   * 关联的工具名称。
   */
  tool: string;
  /**
   * 宿主确认的执行状态。
   */
  status: DirectorActionStatus;
  /**
   * 面向创作者的简短动作说明。
   */
  label: string;
  /**
   * 跳过、拒绝或失败时的具体原因。
   */
  detail?: string;
}

/**
 * 协议解析失败的临时诊断。关联序号只供反思结算，不写入作品历史。
 */
export interface DirectorActionDiagnostic extends DirectorActionTraceItem {
  /**
   * 反思输出中被拒绝动作所针对的原诊断序号。
   */
  repairIndex?: number;
}

/**
 * 不依赖模型供应商的回合输出。正文与控制指令分别传输。
 */
export interface DirectorModelOutput {
  /**
   * 可以直接展示的 Markdown 正文。
   */
  replyText: string;
  /**
   * 本轮有真实变更时可使用的版本标题。
   */
  versionSummary?: string;
  /**
   * 按模型输出顺序排列的动作请求。
   */
  actions: DirectorToolCall[];
  /**
   * 与动作关联的独立源码产物。
   */
  codeArtifacts?: Record<string, string>;
  /**
   * 不能执行的协议项，由宿主合入最终轨迹。
   */
  rejectedActions?: DirectorActionDiagnostic[];
  /**
   * 被拒绝的 3D 场景原文片段，只用于当前回合的自动修正。
   */
  scene3dRepairSource?: string;
}
/**
 * 渲染端根据受控图片在目标画幅内的实际采样生成的文本模型上下文。
 */
export interface DirectorImageObservation {
  /**
   * 被观测图片的受控项目资产编号。
   */
  assetId: string;

  /**
   * 取样使用的舞台宽高比。
   */
  aspectRatio: '16:9' | '9:16' | '1:1';

  /**
   * 按像素占比递减的主要颜色。
   */
  dominantColors: string[];

  /**
   * 裁切区域的色温判断。
   */
  tone: 'warm' | 'cool' | 'neutral';

  /**
   * 歌词区压暗前的估计亮度，范围为 0~1。
   */
  lyricZoneLuma: number;

  /**
   * 根据亮度给出的最小压暗建议，范围为 0~0.85。
   */
  recommendedMinDim: number;

  /**
   * 原图归一化坐标下的显著边缘重心。
   */
  salientFocus: [x: number, y: number];
}
