/**
 * 舞台预览与导出的画幅。16:9 为横屏，9:16 为竖屏，1:1 为方形。
 */
export type AspectRatio = '16:9' | '9:16' | '1:1';

/**
 * 场景主题配色色板
 */
export interface ThemePalette {
  /**
   * 主弥散光颜色（HEX）
   */
  c1: string;

  /**
   * 次弥散光颜色（HEX）
   */
  c2: string;

  /**
   * 辅弥散光颜色（HEX）
   */
  c3: string;

  /**
   * 画布底层背景色（HEX）
   */
  bg: string;

  /**
   * 文本或强调元素高亮色（HEX）
   */
  accent: string;
}

/**
 * 渲染舞台核心场景描述（确定性 renderAt 的唯一输入契约）
 */
export interface SceneSpec {
  /**
   * 场景唯一标识
   */
  id: string;

  /**
   * 主标题文案
   */
  title: string;

  /**
   * 副标题文案
   */
  subtitle: string;

  /**
   * 画幅比例
   */
  aspectRatio: AspectRatio;

  /**
   * 目标渲染与导出帧率
   */
  fps: number;

  /**
   * 场景总时长（秒）
   */
  durationSec: number;

  /**
   * 当前激活的背景 Shader 注册表 ID
   */
  shaderId: string;

  /**
   * 当前激活的主题色板
   */
  palette: ThemePalette;
}

/**
 * 场景局部增量更新补丁（用于表单修改与 AI 导演热更新）
 */
export interface ScenePatch {
  /**
   * 更新后的主标题
   */
  title?: string;

  /**
   * 更新后的副标题
   */
  subtitle?: string;

  /**
   * 更新后的画幅比例
   */
  aspectRatio?: AspectRatio;

  /**
   * 更新后的目标帧率
   */
  fps?: number;

  /**
   * 更新后的总时长（秒）
   */
  durationSec?: number;

  /**
   * 切换后的背景 Shader ID
   */
  shaderId?: string;

  /**
   * 局部覆写的主题色板字段
   */
  palette?: Partial<ThemePalette>;
}
