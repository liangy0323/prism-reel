import type { MaybeRefOrGetter, Ref } from 'vue';
import type { ExportQualityPreset, ExportResolutionPreset } from '@prism-reel/shared';

import type { BAR_MAP } from '@/components/base/base-scrollbar/scrollbar-context';
import type { lucideIcons } from '@/components/base/lucide-icon/icons';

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

export type BaseDrawerDirection = 'rtl' | 'ltr' | 'ttb' | 'btt';

/**
 * 通用空态插画语义变体
 */
export type BaseEmptyVariant = 'default' | 'music' | 'template';

/**
 * 通用空态尺寸档位
 */
export type BaseEmptySize = 'sm' | 'md' | 'lg';

export type LucideIconName = keyof typeof lucideIcons;

/**
 * 单轴滚动条映射定义类型
 */
export type ScrollbarBarConfig = (typeof BAR_MAP)[keyof typeof BAR_MAP];

/**
 * 滚动容器注入给滑块子组件的上下文契约
 */
export interface ScrollbarContext {
  /**
   * 滚动条最外层容器元素引用，用于监听鼠标进出显隐滑块
   */
  scrollbarElement: Ref<HTMLDivElement | null>;

  /**
   * 实际发生滚动的包裹容器引用
   */
  wrapElement: Ref<HTMLDivElement | null>;
}

/**
 * 附件管理配置项
 */
export interface UseComposerFilesOptions {
  /**
   * 是否允许拖拽添加文件
   */
  allowDrop: MaybeRefOrGetter<boolean>;

  /**
   * 允许的文件后缀或 MIME 前缀列表，为空时接受任意文件
   */
  accept: MaybeRefOrGetter<string[]>;

  /**
   * 允许附带的最大文件数量
   */
  maxFiles: MaybeRefOrGetter<number>;

  /**
   * 单个文件允许的最大体积（MB）
   */
  maxFileSizeMb: MaybeRefOrGetter<number>;
}

/**
 * 侧边栏单条导航项配置
 */
export interface SidebarNavItem {
  /**
   * 导航项唯一键
   */
  id: string;

  /**
   * 显示文案
   */
  label: string;

  /**
   * 对应 Lucide 图标名
   */
  icon: LucideIconName;

  /**
   * 已上线路由地址；为空时表示规划中入口
   */
  to?: string;

  /**
   * 可选右侧状态角标（如「规划中」）
   */
  badge?: string;

  /**
   * 悬停提示文案
   */
  tooltip?: string;
}

/**
 * 侧边栏导航分组配置
 */
export interface SidebarNavGroup {
  /**
   * 分组唯一键
   */
  id: string;

  /**
   * 分组小标题文案
   */
  title: string;

  /**
   * 分组下属导航项列表
   */
  items: readonly SidebarNavItem[];
}

/**
 * 确认弹框语义级别
 */
export type ConfirmDialogTone = 'info' | 'warning' | 'danger';

/**
 * 全局确认弹框配置项（对标 ElMessageBox.confirm）
 */
export interface ConfirmDialogOptions {
  /**
   * 弹框主标题
   */
  title: string;

  /**
   * 正文说明文案
   */
  message: string;

  /**
   * 语义级别，决定图标与主确认按钮视觉强调色
   */
  type?: ConfirmDialogTone;

  /**
   * 确认按钮文案
   */
  confirmText?: string;

  /**
   * 取消按钮文案
   */
  cancelText?: string;

  /**
   * 是否允许点击遮罩关闭（危险操作默认关闭，防止误点）
   */
  closeOnClickModal?: boolean;

  /**
   * 点击确认后执行的异步前置钩子；执行期间按钮保持加载态，抛错时保留弹框并展示错误反馈
   */
  beforeConfirm?: () => void | Promise<void>;
}
