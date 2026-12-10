import type { ExportQualityPreset, ExportResolutionPreset } from '@prism-reel/shared';

import type { LucideIconName } from '@/components/base/lucide-icon/icons';

/**
 * 分段切换器中的可选项。
 */
export interface SegmentedOption<Value extends string | number> {
  value: Value;
  label: string;
  description?: string;
  icon?: LucideIconName;
  disabled?: boolean;
}

/**
 * 音乐视效导出弹窗提交的参数载荷
 */
export interface ExportDialogStartPayload {
  /**
   * 导出分辨率档位（720p / 1080p）
   */
  resolution: ExportResolutionPreset;

  /**
   * 导出帧率（30 / 60）
   */
  fps: 30 | 60;

  /**
   * 导出画质编码档位
   */
  quality: ExportQualityPreset;

  /**
   * 无音轨纯视觉导出时长（秒）
   */
  noAudioDurationSec: number;

  /**
   * 是否优先启用本机 GPU 硬件 H.264 编码器
   */
  preferHardwareEncoder: boolean;

  /**
   * 用户经系统保存对话框确认的自定义输出路径（留空则使用默认导出目录）
   */
  outputPath?: string;
}

/**
 * Escape 键盘关闭栈节点
 */
export interface EscapeStackEntry {
  /**
   * 节点唯一标识，用于卸载或失活时精确移除
   */
  id: symbol;

  /**
   * 位于栈顶时响应 Escape 按键的关闭回调
   */
  handler: () => void;
}

/**
 * 外部点击监听的可排除目标元素类型
 */
export type ClickOutsideTarget = HTMLElement | null | undefined;

/**
 * 基础滚动条触达边缘的方向标识
 *
 * - `top`：顶部边缘
 * - `bottom`：底部边缘
 * - `left`：左侧边缘
 * - `right`：右侧边缘
 */
export type ScrollbarDirection = 'top' | 'bottom' | 'left' | 'right';

/**
 * 基础滚动条滚动事件载荷
 */
export interface ScrollbarScrollPayload {
  /**
   * 当前垂直滚动距离（px）
   */
  scrollTop: number;

  /**
   * 当前水平滚动距离（px）
   */
  scrollLeft: number;
}

/**
 * 下拉选择器支持的原始值类型
 */
export type SelectValue = string | number | null;

/**
 * 下拉选择器单条选项定义
 */
export interface SelectOption {
  /**
   * 选项唯一值
   */
  value: string | number;

  /**
   * 主展示文案
   */
  label: string;

  /**
   * 可选辅助说明（如厂商标识或模型 ID）
   */
  description?: string;

  /**
   * 可选分组标签，供自定义插槽或搜索匹配使用
   */
  group?: string;

  /**
   * 是否禁用该选项
   */
  disabled?: boolean;
}

/**
 * 通用创作输入框附加的本地文件项
 */
export interface ComposerAttachment {
  /**
   * 附件在当前草稿内的唯一标识
   */
  id: string;

  /**
   * 原始文件名
   */
  name: string;

  /**
   * 文件字节大小
   */
  size: number;

  /**
   * 浏览器识别的 MIME 类型
   */
  mimeType: string;

  /**
   * Electron 桌面端通过 webUtils 解析出的本地磁盘绝对路径（Web 预览态为空）
   */
  localPath: string | null;

  /**
   * 原始浏览器 File 对象，供上层按需解码或预览
   */
  file: File;
}

/**
 * 通用创作输入框提交事件载荷
 */
export interface ComposerSubmitPayload {
  /**
   * 去除首尾空白后的自然语言指令文本
   */
  prompt: string;

  /**
   * 当前选中的模型配置 ID，未选择时为 null
   */
  modelId: string | null;

  /**
   * 本次一并提交的附件列表快照
   */
  attachments: ComposerAttachment[];
}

/**
 * 工作台设置弹窗左侧导航分区标识
 *
 * - `appearance`：外观与深浅主题设置
 * - `models`：本地 AI 模型与 BYOK 密钥配置
 * - `export`：视频默认导出目录与本地存储设置
 * - `about`：版本信息、本地受控应用更新与离线包校验
 */
export type SettingsSectionId = 'appearance' | 'models' | 'export' | 'about';
